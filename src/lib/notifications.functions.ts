import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const NOTIFICATION_EVENTS = ["booking_confirmed", "driver_assigned", "trip_started", "trip_completed", "trip_reminder"] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

async function getFirebaseAccessToken() {
  const raw = process.env["GOOGLE_SERVICE_ACCOUNT_JSON"];
  if (!raw) return null;
  const account = JSON.parse(raw) as { client_email?: string; private_key?: string; project_id?: string };
  if (!account.client_email || !account.private_key || !account.project_id) return null;
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: GOOGLE_TOKEN_URL,
    iat: now,
    exp: now + 3600,
  })}`;
  const { createSign } = await import("node:crypto");
  const signature = createSign("RSA-SHA256").update(unsigned).sign(account.private_key, "base64url");
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
  });
  if (!response.ok) throw new Error(`GOOGLE_AUTH_${response.status}`);
  const token = (await response.json()) as { access_token?: string };
  if (!token.access_token) throw new Error("GOOGLE_AUTH_TOKEN_MISSING");
  return { accessToken: token.access_token, projectId: account.project_id };
}

async function assertAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (error || !data) throw new Error("FORBIDDEN");
}

/** Register / refresh the current device's push token. */
export const savePushToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ token: z.string().min(10).max(4096), platform: z.string().max(20).default("web") }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("push_tokens")
      .upsert({ user_id: context.userId, token: data.token, platform: data.platform, last_seen_at: new Date().toISOString() }, { onConflict: "token" });
    if (error) throw new Error("SAVE_FAILED");
    return { ok: true };
  });

/** Admin: list all notification templates. */
export const notificationTemplates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.from("notification_templates").select("*").order("key");
    if (error) throw new Error("LOAD_FAILED");
    return data;
  });

const templateInput = z.object({
  key: z.enum(NOTIFICATION_EVENTS),
  enabled: z.boolean(),
  titleAr: z.string().trim().min(1).max(120),
  titleEn: z.string().trim().min(1).max(120),
  bodyAr: z.string().trim().min(1).max(500),
  bodyEn: z.string().trim().min(1).max(500),
});

/** Admin: update one notification template (enable/disable + bilingual text). */
export const saveNotificationTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => templateInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("notification_templates")
      .update({
        enabled: data.enabled,
        title_ar: data.titleAr,
        title_en: data.titleEn,
        body_ar: data.bodyAr,
        body_en: data.bodyEn,
        updated_at: new Date().toISOString(),
        updated_by: context.userId,
      })
      .eq("key", data.key);
    if (error) throw new Error("SAVE_FAILED");
    return { ok: true };
  });

/**
 * Internal helper (not an endpoint): send a templated push notification to a user.
 * Never throws — failures are recorded in notification_log so booking flows stay intact.
 */
export async function sendBookingNotification(opts: {
  userId: string;
  bookingId: string;
  reference: string;
  eventKey: NotificationEvent;
  lang?: "ar" | "en";
}): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const lang = opts.lang ?? "ar";

  const { data: tpl } = await supabaseAdmin
    .from("notification_templates")
    .select("*")
    .eq("key", opts.eventKey)
    .maybeSingle();
  if (!tpl || !tpl.enabled) return;

  const title = (lang === "ar" ? tpl.title_ar : tpl.title_en).replaceAll("{ref}", opts.reference);
  const body = (lang === "ar" ? tpl.body_ar : tpl.body_en).replaceAll("{ref}", opts.reference);

  const log = (status: string, error?: string) =>
    supabaseAdmin.from("notification_log").insert({
      booking_id: opts.bookingId,
      user_id: opts.userId,
      event_key: opts.eventKey,
      title,
      body,
      status,
      error: error ?? null,
    });

  const { data: tokens } = await supabaseAdmin.from("push_tokens").select("id, token").eq("user_id", opts.userId);
  if (!tokens?.length) {
    await log("no_devices");
    return;
  }

  let firebase: Awaited<ReturnType<typeof getFirebaseAccessToken>>;
  try {
    firebase = await getFirebaseAccessToken();
  } catch (error) {
    await log("not_configured", error instanceof Error ? error.message : "Firebase authentication failed");
    return;
  }
  if (!firebase) {
    await log("not_configured", "Firebase service account is not configured");
    return;
  }

  let sent = 0;
  let lastError = "";
  for (const row of tokens) {
    try {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(firebase.projectId)}/messages:send`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${firebase.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            token: row.token,
            notification: { title, body },
            data: { path: "/bookings", bookingId: opts.bookingId, event: opts.eventKey },
          },
        }),
      });
      if (res.ok) {
        sent++;
      } else {
        const text = await res.text();
        lastError = `FCM [${res.status}]: ${text.slice(0, 300)}`;
        // Stale device token: remove it instead of retrying forever.
        if (res.status === 404 || (res.status === 400 && text.includes("INVALID_ARGUMENT"))) {
          await supabaseAdmin.from("push_tokens").delete().eq("id", row.id);
        }
      }
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  await log(sent > 0 ? "sent" : "failed", sent > 0 ? undefined : lastError || "send failed");
}
