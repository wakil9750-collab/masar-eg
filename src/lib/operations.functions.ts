import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { eligibleKilometres } from "./loyalty-rules";
import { totalTripMinutes } from "./booking-rules";

const tierSchema = z.object({ id: z.string(), name_ar: z.string(), name_en: z.string(), min_km: z.number(), discount_percent: z.number(), benefits_ar: z.string(), benefits_en: z.string() });
const metricsSchema = z.object({ kilometres: z.number(), completedTrips: z.number(), minutes: z.number(), currentTier: tierSchema.nullable(), nextTier: tierSchema.nullable() });
export const customerMetrics = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data, error } = await context.supabase.rpc("customer_metrics");
  if (error) throw new Error("LOAD_FAILED");
  return metricsSchema.parse(data);
});
export const operatingData = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const role = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (role.error || !role.data) throw new Error("FORBIDDEN");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [drivers, fleet, tiers, profiles, roles, audits, bookings] = await Promise.all([
    supabaseAdmin.from("drivers").select("*").order("full_name"),
    supabaseAdmin.from("fleet_vehicles").select("*").order("plate"),
    supabaseAdmin.from("loyalty_tiers").select("*").order("min_km"),
    supabaseAdmin.from("profiles").select("id,full_name,phone,created_at"),
    supabaseAdmin.from("user_roles").select("*"),
    supabaseAdmin.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(100),
    supabaseAdmin.from("bookings").select("id,user_id,reference,status,service,pickup_at,actual_start_at,actual_end_at,driver_id,fleet_vehicle_id,odometer_start_km,odometer_end_km,approved_distance_km,distance_approved_at,loyalty_eligible,quoted_price,fare_mode,km_rate_snapshot,meter_base_snapshot,gps_distance_km,gps_point_count,gps_review_required"),
  ]);
  if ([drivers, fleet, tiers, profiles, roles, audits, bookings].some((r) => r.error)) throw new Error("LOAD_FAILED");
  return { drivers: drivers.data ?? [], fleet: fleet.data ?? [], tiers: tiers.data ?? [], roles: roles.data ?? [], audits: audits.data ?? [], bookings: bookings.data ?? [], customers: (profiles.data ?? []).map((p) => {
    const trips = (bookings.data ?? []).filter((b) => b.user_id === p.id);
    return { ...p, kilometres: eligibleKilometres(trips), completedTrips: trips.filter((b) => b.status === "completed").length, minutes: totalTripMinutes(trips) };
  }) };
});
export type OperatingData = Awaited<ReturnType<typeof operatingData>>;
const operatingInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("tier"), id: z.string().uuid().optional(), code: z.string().min(2).max(40), nameAr: z.string().min(1).max(80), nameEn: z.string().min(1).max(80), minKm: z.number().min(0), discountPercent: z.number().min(0).max(100), benefitsAr: z.string().max(1000), benefitsEn: z.string().max(1000), active: z.boolean(), effectiveAt: z.string().datetime() }),
  z.object({ kind: z.literal("driver"), id: z.string().uuid().optional(), userId: z.string().uuid(), employeeNumber: z.string().min(1).max(50), fullName: z.string().min(2).max(120), phone: z.string().max(30), active: z.boolean() }),
  z.object({ kind: z.literal("vehicle"), id: z.string().uuid().optional(), plate: z.string().min(2).max(30), make: z.string().min(1).max(60), model: z.string().min(1).max(60), color: z.string().max(40), categoryId: z.string().uuid(), driverId: z.string().uuid().nullable(), odometerKm: z.number().min(0), active: z.boolean(), notes: z.string().max(1000) }),
  z.object({ kind: z.literal("distance"), bookingId: z.string().uuid(), kilometres: z.number().min(0), reason: z.string().trim().min(3).max(500) }),
  z.object({ kind: z.literal("role"), userId: z.string().uuid(), role: z.enum(["admin", "operations", "finance", "marketing", "fleet_manager", "support", "driver"]), active: z.boolean() }),
]);
export type OperatingInput = z.infer<typeof operatingInput>;
export const saveOperating = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => operatingInput.parse(v)).handler(async ({ context, data }) => {
  const { kind, ...values } = data;
  const { error } = await context.supabase.rpc("admin_operating_save", { p_kind: kind, p_data: values });
  if (error) throw new Error(error.message);
  return { ok: true };
});
export const assignTrip = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ bookingId: z.string().uuid(), driverId: z.string().uuid(), vehicleId: z.string().uuid() }).parse(v)).handler(async ({ context, data }) => {
  const { error } = await context.supabase.rpc("assign_booking", { p_booking: data.bookingId, p_driver: data.driverId, p_vehicle: data.vehicleId });
  if (error) throw new Error(error.message);
  await notifyBookingEvent(data.bookingId, "driver_assigned");
  return { ok: true };
});

/** Fetch the booking owner + reference and fire the templated push (never throws). */
async function notifyBookingEvent(bookingId: string, eventKey: "booking_confirmed" | "driver_assigned" | "trip_started" | "trip_completed") {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: b } = await supabaseAdmin.from("bookings").select("user_id, reference").eq("id", bookingId).maybeSingle();
    if (!b) return;
    const { sendBookingNotification } = await import("./notifications.functions");
    await sendBookingNotification({ userId: b.user_id, bookingId, reference: b.reference, eventKey });
  } catch (e) {
    console.error("notifyBookingEvent failed", e);
  }
}
export const driverData = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const role = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "driver" });
  if (role.error || !role.data) throw new Error("FORBIDDEN");
  const driver = await context.supabase.from("drivers").select("*").eq("user_id", context.userId).eq("active", true).single();
  if (driver.error || !driver.data) throw new Error("FORBIDDEN");
  const [fleet, trips] = await Promise.all([
    context.supabase.from("fleet_vehicles").select("*").eq("driver_id", driver.data.id),
    context.supabase.from("bookings").select("id,reference,status,execution_stage,service,pickup_at,pickup_address,dropoff_address,passenger_name,passenger_phone,passengers,flight_number,notes,fleet_vehicle_id,odometer_start_km,odometer_end_km,actual_start_at,actual_end_at,fare_mode,km_rate_snapshot,meter_base_snapshot,gps_distance_km,quoted_price").eq("driver_id", driver.data.id).order("pickup_at"),
  ]);
  if (fleet.error || trips.error) throw new Error("LOAD_FAILED");
  return { driver: driver.data, fleet: fleet.data ?? [], trips: trips.data ?? [] };
});
export const driverAction = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ bookingId: z.string().uuid(), action: z.enum(["en_route", "arrived", "start", "complete"]), odometer: z.number().min(0).optional() }).parse(v)).handler(async ({ context, data }) => {
  const { error } = await context.supabase.rpc("driver_trip_action", { p_booking: data.bookingId, p_action: data.action, ...(data.odometer === undefined ? {} : { p_odometer: data.odometer }) });
  if (error) throw new Error(error.message);
  if (data.action === "start") await notifyBookingEvent(data.bookingId, "trip_started");
  if (data.action === "complete") await notifyBookingEvent(data.bookingId, "trip_completed");
  return { ok: true };
});
export const driverShift = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ active: z.boolean() }).parse(v)).handler(async ({ context, data }) => {
  const { error } = await context.supabase.rpc("set_driver_shift", { p_active: data.active });
  if (error) throw new Error(error.message);
  return { ok: true };
});
export const captureGps = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ bookingId: z.string().uuid(), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracy: z.number().min(0), capturedAt: z.string().datetime() }).parse(v)).handler(async ({ context, data }) => {
  const { error } = await context.supabase.rpc("capture_trip_gps", { p_booking: data.bookingId, p_lat: data.latitude, p_lng: data.longitude, p_accuracy: data.accuracy, p_captured: data.capturedAt });
  if (error) throw new Error(error.message);
  return { ok: true };
});
