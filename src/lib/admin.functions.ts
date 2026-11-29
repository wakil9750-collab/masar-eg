import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SERVICES, fareModeAllowed } from "./booking-rules";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { DEFAULT_BOOKING_POLICIES, normalizeBookingPolicies, type BookingPolicies } from "./booking-policy";
import { DEFAULT_KM_FARE_TIERS, parseKmFareTiers } from "./gps-rules";

type AdminCtx = { supabase: SupabaseClient<Database>; userId: string };

// Server-side role check: roles live only in public.user_roles, read via the
// security-definer has_role() function. Never trust client-side role data.
async function assertAdmin(context: AdminCtx) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error || !data) throw new Error("FORBIDDEN");
}

export const adminData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [{ data: bookings, error: e1 }, { data: pricing, error: e2 }, { data: vehicles, error: e3 }, { data: policyRow, error: e4 }] =
      await Promise.all([
        supabaseAdmin
          .from("bookings")
          .select("id, reference, service, status, pickup_address, dropoff_address, pickup_at, hours, flight_number, passengers, for_someone_else, passenger_name, passenger_phone, notes, quoted_price, price_before_discount, discount_amount, pricing_snapshot, fare_mode, km_rate_snapshot, meter_base_snapshot, gps_distance_km, approved_distance_km, odometer_start_km, odometer_end_km, user_id, created_at, vehicle_categories(id, code, name_ar, name_en, max_passengers)")
          .order("created_at", { ascending: false }),
        supabaseAdmin
          .from("service_pricing")
          .select("id, service, vehicle_category_id, base_price, hourly_rate, currency, active, fare_mode, km_rate, km_tiers")
          .order("service"),
        supabaseAdmin
          .from("vehicle_categories")
          .select("id, code, name_ar, name_en, max_passengers, active, sort_order")
          .order("sort_order"),
        supabaseAdmin.from("booking_policy_settings").select("settings").eq("id", "main").maybeSingle(),
      ]);
    if (e1 || e2 || e3 || e4 || !bookings || !pricing || !vehicles) throw new Error("LOAD_FAILED");

    const userIds = [...new Set(bookings.map((b) => b.user_id))];
    const { data: profiles } = userIds.length
      ? await supabaseAdmin.from("profiles").select("id, full_name, phone").in("id", userIds)
      : { data: [] as { id: string; full_name: string | null; phone: string | null }[] };
    const profileMap = new Map((profiles ?? []).map((p) => [p.id, p]));

    return {
      bookings: bookings.map((b) => ({
        ...b,
        customer_name: profileMap.get(b.user_id)?.full_name ?? null,
        customer_phone: profileMap.get(b.user_id)?.phone ?? null,
      })),
      pricing,
      vehicles,
      policies: policyRow ? normalizeBookingPolicies(policyRow.settings) : DEFAULT_BOOKING_POLICIES,
    };
  });

export type AdminData = Awaited<ReturnType<typeof adminData>>;

const policyInput = z.object({
  emergency: z.object({ enabled: z.boolean(), minimumLeadHours: z.number().int().min(3).max(72), feeType: z.enum(["fixed", "percent"]), feeValue: z.number().min(0).max(1_000_000).nullable() }),
  doorOpeningFee: z.number().min(0).max(1_000_000).nullable(),
  trafficRules: z.array(z.object({ id: z.string().min(1).max(60), name: z.string().max(60), enabled: z.boolean(), days: z.array(z.number().int().min(0).max(6)).min(1).max(7), start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/), feeType: z.enum(["fixed", "percent"]), feeValue: z.number().min(0).max(1_000_000).nullable() }).refine((rule) => !rule.enabled || rule.feeValue != null).refine((rule) => rule.feeType !== "percent" || rule.feeValue == null || rule.feeValue <= 100)).max(20),
  cancellation: z.object({ ar: z.string().max(2000), en: z.string().max(2000) }),
}).refine((value) => !value.emergency.enabled || value.emergency.feeValue != null)
  .refine((value) => value.emergency.feeType !== "percent" || value.emergency.feeValue == null || value.emergency.feeValue <= 100);

export const adminSaveBookingPolicies = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => policyInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const settings: BookingPolicies = data;
    const { error } = await context.supabase.from("booking_policy_settings").upsert({
      id: "main", settings: settings as unknown as Database["public"]["Tables"]["booking_policy_settings"]["Insert"]["settings"], updated_by: context.userId, updated_at: new Date().toISOString(),
    });
    if (error) throw new Error("SAVE_FAILED");
    return { ok: true };
  });

const updateInput = z.object({
  bookingId: z.string().uuid(),
  status: z.enum(["requested", "confirmed", "driver_assigned", "in_progress", "completed", "cancelled"]).optional(),
  quotedPrice: z.number().min(0).max(1_000_000).nullable().optional(),
});

export const adminUpdateBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => updateInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { data: row, error } = await context.supabase.rpc("admin_booking_update", {
      p_id: data.bookingId,
      ...(data.status === undefined ? {} : { p_status: data.status }),
      ...(data.quotedPrice == null ? {} : { p_price: data.quotedPrice }),
      p_set_price: data.quotedPrice !== undefined,
    });
    if (error || !row) throw new Error("UPDATE_FAILED");
    if (data.status === "confirmed") {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: b } = await supabaseAdmin.from("bookings").select("user_id, reference").eq("id", data.bookingId).maybeSingle();
        if (b) {
          const { sendBookingNotification } = await import("./notifications.functions");
          await sendBookingNotification({ userId: b.user_id, bookingId: data.bookingId, reference: b.reference, eventKey: "booking_confirmed" });
        }
      } catch (e) {
        console.error("booking_confirmed notification failed", e);
      }
    }
    return row;
  });

export const adminCancelBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ bookingId: z.string().uuid(), reason: z.string().trim().min(3).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { data: row, error } = await (context.supabase as unknown as SupabaseClient).rpc("admin_cancel_booking", { p_id: data.bookingId, p_reason: data.reason });
    if (error || !row) throw new Error(error?.message?.replace(/^.*?(FORBIDDEN|REASON_REQUIRED|NOT_CANCELLABLE).*$/s, "$1") || "UPDATE_FAILED");
    return row;
  });

const pricingInput = z.object({
  service: z.enum(SERVICES),
  vehicleCategoryId: z.string().uuid().nullable(),
  basePrice: z.number().min(0).max(1_000_000),
  hourlyRate: z.number().min(0).max(100_000).nullable().optional(),
  active: z.boolean().optional(),
  fareMode: z.enum(["fixed", "per_km"]).default("fixed"), kmRate: z.number().min(0).max(100000).nullable().optional(),
  kmTiers: z.array(z.object({ upToKm: z.number().positive().max(100000).nullable(), rate: z.number().positive().max(100000) })).min(1).max(8).nullable().optional(),
}).refine((v) => v.fareMode !== "per_km" || v.kmRate != null)
  .refine((v) => v.fareMode !== "per_km" || !!parseKmFareTiers(v.kmTiers ?? DEFAULT_KM_FARE_TIERS))
  .refine((v) => fareModeAllowed(v.service, v.fareMode));

export const adminUpsertPricing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => pricingInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const q = context.supabase.from("service_pricing").select("id").eq("service", data.service);
    const { data: existing, error: readError } = await (data.vehicleCategoryId ? q.eq("vehicle_category_id", data.vehicleCategoryId) : q.is("vehicle_category_id", null)).order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (readError) throw new Error("SAVE_FAILED");
    const values =
      {
        service: data.service,
        vehicle_category_id: data.vehicleCategoryId,
        base_price: data.basePrice, fare_mode: data.fareMode, km_rate: data.kmTiers?.[0]?.rate ?? data.kmRate ?? null,
        km_tiers: data.fareMode === "per_km" ? data.kmTiers ?? DEFAULT_KM_FARE_TIERS : null,
        hourly_rate: data.hourlyRate ?? null,
        active: data.active ?? true,
        updated_at: new Date().toISOString(),
      };
    const { error } = existing
      ? await context.supabase.from("service_pricing").update(values).eq("id", existing.id)
      : await context.supabase.from("service_pricing").insert(values);
    if (error) throw new Error("SAVE_FAILED");
    return { ok: true };
  });

const vehicleInput = z.object({
  id: z.string().uuid().optional(),
  code: z.string().trim().min(2).max(30).optional(),
  nameAr: z.string().trim().min(1).max(60),
  nameEn: z.string().trim().min(1).max(60),
  maxPassengers: z.number().int().min(1).max(20),
  active: z.boolean().optional(),
});

export const adminSaveVehicleCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => vehicleInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    if (data.id) {
      const { error } = await supabaseAdmin
        .from("vehicle_categories")
        .update({
          name_ar: data.nameAr,
          name_en: data.nameEn,
          max_passengers: data.maxPassengers,
          active: data.active ?? true,
        })
        .eq("id", data.id);
      if (error) throw new Error("SAVE_FAILED");
    } else {
      if (!data.code) throw new Error("CODE_REQUIRED");
      const { error } = await supabaseAdmin.from("vehicle_categories").insert({
        code: data.code,
        name_ar: data.nameAr,
        name_en: data.nameEn,
        max_passengers: data.maxPassengers,
        active: data.active ?? true,
      });
      if (error) throw new Error(error.code === "23505" ? "CODE_TAKEN" : "SAVE_FAILED");
    }
    return { ok: true };
  });
