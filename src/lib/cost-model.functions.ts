import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { costInputsSchema } from "./cost-model";

export const costModelData = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const role = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (role.error || !role.data) throw new Error("FORBIDDEN");
  const [models, options, meter] = await Promise.all([context.supabase.from("vehicle_cost_models").select("*"), context.supabase.from("expense_options").select("*"), context.supabase.from("meter_settings").select("*").maybeSingle()]);
  if (models.error || options.error || meter.error) throw new Error("LOAD_FAILED");
  return { models: (models.data ?? []).map((m) => ({ ...m, inputs: costInputsSchema.parse(m.inputs) })), options: options.data ?? [], meter: meter.data };
});
const actions = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("model"), id: z.string().uuid().optional(), vehicleId: z.string().uuid().nullable(), name: z.string().trim().min(1).max(100), inputs: costInputsSchema }),
  z.object({ kind: z.literal("option"), id: z.string().uuid().optional(), nameAr: z.string().trim().min(1).max(80), nameEn: z.string().trim().min(1).max(80), active: z.boolean() }),
  z.object({ kind: z.literal("meter"), accuracy: z.number().positive(), speed: z.number().positive(), gap: z.number().positive() }),
  z.object({ kind: z.literal("tariff"), bookingId: z.string().uuid(), mode: z.enum(["fixed", "per_km"]), base: z.number().min(0).max(1000000), rate: z.number().min(0).max(100000).nullable() }),
]);
export type CostModelAction = z.infer<typeof actions>;
export const saveCostModel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => actions.parse(v)).handler(async ({ context, data }) => {
  const role = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (role.error || !role.data) throw new Error("FORBIDDEN");
  const result = data.kind === "model" ? await context.supabase.from("vehicle_cost_models").upsert({ ...(data.id ? { id: data.id } : {}), vehicle_id: data.vehicleId, name: data.name, inputs: data.inputs, updated_by: context.userId, updated_at: new Date().toISOString() })
    : data.kind === "option" ? await context.supabase.from("expense_options").upsert({ ...(data.id ? { id: data.id } : {}), name_ar: data.nameAr, name_en: data.nameEn, active: data.active, updated_by: context.userId })
    : data.kind === "meter" ? await context.supabase.from("meter_settings").upsert({ id: true, max_accuracy_m: data.accuracy, max_speed_kmh: data.speed, max_gap_seconds: data.gap, updated_by: context.userId })
    : await context.supabase.rpc("set_trip_tariff", { p_booking: data.bookingId, p_mode: data.mode, p_base: data.base, ...(data.rate == null ? {} : { p_rate: data.rate }) });
  if (result.error) throw new Error("SAVE_FAILED");
  return { ok: true };
});