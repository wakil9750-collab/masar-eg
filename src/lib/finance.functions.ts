import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { expenseTotal } from "./expense-rules";
export const financeData = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const [invoices, collections, costs] = await Promise.all([context.supabase.from("invoices").select("*").order("issued_at", { ascending: false }), context.supabase.from("collections").select("*").order("recorded_at", { ascending: false }), context.supabase.from("vehicle_costs").select("*").order("occurred_at", { ascending: false })]);
  if (invoices.error || collections.error || costs.error) throw new Error("LOAD_FAILED");
  return {
    invoices: invoices.data ?? [], collections: collections.data ?? [], costs: costs.data ?? [],
    cardPaymentsConfigured: !!process.env["KASHIER_MERCHANT_ID"]?.trim() && !!process.env["KASHIER_SECRET_KEY"]?.trim() && !!process.env["KASHIER_PAYMENT_API_KEY"]?.trim(),
  };
});

export const createKashierCardSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ invoiceId: z.string().uuid() }).parse(v))
  .handler(async ({ context, data }) => {
    const merchantId = process.env["KASHIER_MERCHANT_ID"]?.trim();
    const secretKey = process.env["KASHIER_SECRET_KEY"]?.trim();
    const paymentApiKey = process.env["KASHIER_PAYMENT_API_KEY"]?.trim();
    const mode = process.env["KASHIER_MODE"] === "live" ? "live" : "test";
    if (!merchantId || !secretKey || !paymentApiKey) throw new Error("CARD_PAYMENTS_NOT_CONFIGURED");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: invoice }, { data: authUser }] = await Promise.all([
      supabaseAdmin.from("invoices").select("id, user_id, number, total").eq("id", data.invoiceId).eq("user_id", context.userId).maybeSingle(),
      supabaseAdmin.auth.admin.getUserById(context.userId),
    ]);
    if (!invoice) throw new Error("INVOICE_NOT_FOUND");
    const email = authUser?.user?.email;
    if (!email) throw new Error("PAYMENT_EMAIL_REQUIRED");
    const { data: collections, error: collectionError } = await supabaseAdmin.from("collections").select("amount").eq("invoice_id", invoice.id).eq("state", "verified");
    if (collectionError) throw new Error("PAYMENT_LOAD_FAILED");
    const received = (collections ?? []).reduce((sum, item) => sum + Number(item.amount), 0);
    const amount = Math.round((Number(invoice.total) - received) * 100) / 100;
    if (amount <= 0) throw new Error("NO_BALANCE");

    const now = new Date();
    const { data: activeSession } = await supabaseAdmin.from("card_payment_sessions").select("id, session_url, expires_at").eq("invoice_id", invoice.id).eq("state", "pending").maybeSingle();
    if (activeSession && new Date(activeSession.expires_at) > now) {
      if (activeSession.session_url) return { sessionUrl: activeSession.session_url };
      throw new Error("PAYMENT_SESSION_CREATING");
    }
    if (activeSession) await supabaseAdmin.from("card_payment_sessions").update({ state: "expired" }).eq("id", activeSession.id).eq("state", "pending");

    const orderCode = `M${crypto.randomUUID().replaceAll("-", "")}`;
    const expiresAt = new Date(now.getTime() + 30 * 60_000);
    const { data: pendingRow, error: reserveError } = await supabaseAdmin.from("card_payment_sessions").insert({
      invoice_id: invoice.id, user_id: context.userId, order_code: orderCode, amount,
      expires_at: expiresAt.toISOString(),
    }).select("id").single();
    if (reserveError || !pendingRow) throw new Error(reserveError?.code === "23505" ? "PAYMENT_SESSION_CREATING" : "PAYMENT_START_FAILED");

    const publicUrl = (process.env["MASAR_PUBLIC_URL"]?.trim() || "https://masar-eg.masar-eg.workers.dev").replace(/\/$/, "");
    const apiBase = mode === "live" ? "https://api.kashier.io" : "https://test-api.kashier.io";
    try {
      const response = await fetch(`${apiBase}/v3/payment/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: secretKey, "api-key": paymentApiKey },
        body: JSON.stringify({
          expireAt: expiresAt.toISOString(), amount: amount.toFixed(2), currency: "EGP", order: orderCode,
          merchantId, merchantRedirect: `${publicUrl}/account?card=returned`, serverWebhook: `${publicUrl}/api/kashier-webhook`,
          display: "ar", type: "one-time", paymentType: "credit", allowedMethods: "card", defaultMethod: "card",
          enable3DS: true, manualCapture: false, description: `MASAR invoice ${invoice.number}`,
          customer: { email, reference: context.userId },
        }),
        signal: AbortSignal.timeout(12000),
      });
      const payload = await response.json().catch(() => null);
      const session = z.object({ _id: z.string().min(1), sessionUrl: z.string().url() }).safeParse(payload);
      if (!response.ok || !session.success || new URL(session.data.sessionUrl).hostname !== "payments.kashier.io") {
        await supabaseAdmin.from("card_payment_sessions").update({ state: "failed" }).eq("id", pendingRow.id);
        console.error("Kashier session creation failed", response.status);
        throw new Error("PAYMENT_START_FAILED");
      }
      const { error: saveError } = await supabaseAdmin.from("card_payment_sessions").update({ session_id: session.data._id, session_url: session.data.sessionUrl }).eq("id", pendingRow.id);
      if (saveError) throw new Error("PAYMENT_START_FAILED");
      return { sessionUrl: session.data.sessionUrl };
    } catch (error) {
      await supabaseAdmin.from("card_payment_sessions").update({ state: "failed" }).eq("id", pendingRow.id).eq("state", "pending");
      if (error instanceof Error && error.message === "PAYMENT_START_FAILED") throw error;
      throw new Error("PAYMENT_START_FAILED");
    }
  });
const cost = z.object({ category: z.enum(["fuel", "maintenance", "insurance", "license", "washing", "parts", "payroll", "other"]), vehicleId: z.string().uuid().nullable(), driverId: z.string().uuid().nullable(), amount: z.number().positive(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), notes: z.string().trim().min(3).max(1000), litres: z.number().positive().nullable(), unitPrice: z.number().min(0).nullable(), odometer: z.number().min(0).nullable(), requestId: z.string().uuid(), customOptionId: z.string().uuid().nullable().optional(), quantity: z.number().positive().nullable().optional(), quantityUnit: z.string().max(30).optional() });
const action = z.discriminatedUnion("kind", [z.object({ kind: z.literal("invoice"), bookingId: z.string().uuid() }), z.object({ kind: z.literal("collection"), invoiceId: z.string().uuid(), amount: z.number().positive(), method: z.enum(["cash", "instapay"]), reference: z.string().max(100), requestId: z.string().uuid() }), z.object({ kind: z.literal("review"), id: z.string().uuid(), approve: z.boolean() }), z.object({ kind: z.literal("cost"), values: cost })]);
export type FinanceAction = z.infer<typeof action>;
export const financeAction = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => action.parse(v)).handler(async ({ context, data }) => {
  if (data.kind === "cost") data.values.amount = expenseTotal(data.values.amount, data.values.category === "fuel" ? data.values.litres : data.values.quantity ?? null, data.values.unitPrice);
  const result = data.kind === "invoice" ? await context.supabase.rpc("issue_invoice", { p_booking: data.bookingId }) : data.kind === "collection" ? await context.supabase.rpc("record_collection", { p_invoice: data.invoiceId, p_amount: data.amount, p_method: data.method, p_reference: data.reference, p_request: data.requestId }) : data.kind === "review" ? await context.supabase.rpc("review_collection", { p_id: data.id, p_approve: data.approve }) : await context.supabase.rpc("record_vehicle_cost", { p_data: data.values });
  if (result.error) throw new Error("SAVE_FAILED");
  return { ok: true };
});
