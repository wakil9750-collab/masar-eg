import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { websiteSchema } from "./website-schema";

export const publicWebsite = createServerFn({ method: "GET" }).handler(async () => {
  const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
  const url = process.env['SUPABASE_URL'];
  if (!key || !url) return websiteSchema.parse({});
  const client = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, init) => {
    const headers = new Headers(init?.headers);
    if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
    headers.set("apikey", key);
    return fetch(input, { ...init, headers });
  } } });
  const { data, error } = await client.rpc("get_public_website");
  if (error) throw new Error("LOAD_FAILED");
  const settings = websiteSchema.safeParse(data);
  return settings.success ? settings.data : websiteSchema.parse({});
});
export const websiteAdminData = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const role = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (role.error || !role.data) throw new Error("FORBIDDEN");
  const [settings, versions] = await Promise.all([context.supabase.from("website_settings").select("draft,published").eq("id", "main").maybeSingle(), context.supabase.from("website_versions").select("*").order("created_at", { ascending: false }).limit(30)]);
  if (settings.error || versions.error) throw new Error("LOAD_FAILED");
  return { draft: websiteSchema.parse(settings.data?.draft ?? {}), published: websiteSchema.parse(settings.data?.published ?? {}), versions: (versions.data ?? []).map((v) => ({ ...v, settings: websiteSchema.parse(v.settings) })) };
});
export const saveWebsite = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ settings: websiteSchema, publish: z.boolean() }).parse(v)).handler(async ({ context, data }) => {
  const { error } = await context.supabase.rpc("save_website", { p_settings: data.settings, p_publish: data.publish });
  if (error) throw new Error("SAVE_FAILED");
  return { ok: true };
});