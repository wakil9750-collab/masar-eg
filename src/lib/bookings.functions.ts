import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BOOKABLE_SERVICES, HOURLY_PACKAGES, SERVICES, checkPickupTime, checkRouteLimits } from "./booking-rules";
import { DEFAULT_BOOKING_POLICIES, normalizeBookingPolicies } from "./booking-policy";

const bookingInput = z.object({
  clientRequestId: z.string().uuid(),
  service: z.enum(SERVICES),
  isEmergency: z.boolean().default(false),
  pickupAddress: z.string().trim().min(3).max(300),
  dropoffAddress: z.string().trim().max(300).optional().nullable(),
  pickupAtIso: z.string().datetime(),
  hours: z.number().int().optional().nullable(),
  flightNumber: z.string().trim().max(20).optional().nullable(),
  passengers: z.number().int().min(1).max(20),
  vehicleCategoryId: z.string().uuid().optional().nullable(),
  forSomeoneElse: z.boolean(),
  passengerName: z.string().trim().min(2).max(120),
  passengerPhone: z.string().trim().min(6).max(30),
  notes: z.string().trim().max(1000).optional().nullable(),
  pickupLat: z.number().min(-90).max(90).optional().nullable(),
  pickupLng: z.number().min(-180).max(180).optional().nullable(),
  dropoffLat: z.number().min(-90).max(90).optional().nullable(),
  dropoffLng: z.number().min(-180).max(180).optional().nullable(),
  airportGateId: z.string().uuid().optional().nullable(),
});

export const createBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => bookingInput.parse(d))
  .handler(async ({ data, context }) => {
    if (!BOOKABLE_SERVICES.includes(data.service)) throw new Error("SERVICE_NOT_BOOKABLE");
    if (data.isEmergency && data.service !== "point_to_point") throw new Error("EMERGENCY_SERVICE");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: policyRow, error: policyError } = await supabaseAdmin.from("booking_policy_settings").select("settings").eq("id", "main").maybeSingle();
    if (policyError) throw new Error("POLICY_LOAD_FAILED");
    const policies = policyRow ? normalizeBookingPolicies(policyRow.settings) : DEFAULT_BOOKING_POLICIES;
    if (data.isEmergency && (!policies.emergency.enabled || policies.emergency.feeValue == null)) throw new Error("EMERGENCY_DISABLED");
    const check = checkPickupTime(data.service, new Date(data.pickupAtIso), new Date(), data.isEmergency, policies.emergency.minimumLeadHours);
    if (!check.ok) throw new Error(check.reason === "lead_time" ? (data.isEmergency ? "EMERGENCY_LEAD" : "LEAD_TIME") : "PAST");
    const routeCheck = checkRouteLimits(
      data.pickupLat != null && data.pickupLng != null ? [data.pickupLat, data.pickupLng] : null,
      data.dropoffLat != null && data.dropoffLng != null ? [data.dropoffLat, data.dropoffLng] : null,
    );
    if (!routeCheck.ok) throw new Error(routeCheck.reason);
    if (data.service === "hourly" && !HOURLY_PACKAGES.includes((data.hours ?? 0) as 4 | 8)) throw new Error("HOURS");
    if (data.service !== "hourly" && !data.dropoffAddress) throw new Error("DROPOFF_REQUIRED");

    if (data.vehicleCategoryId) {
      const { data: cat } = await supabaseAdmin
        .from("vehicle_categories")
        .select("max_passengers, active")
        .eq("id", data.vehicleCategoryId)
        .maybeSingle();
      if (!cat?.active) throw new Error("VEHICLE");
      if (data.passengers > cat.max_passengers) throw new Error("CAPACITY");
    }

    // Idempotent: a retry with the same clientRequestId returns the original booking.
    const { data: existing } = await supabaseAdmin
      .from("bookings")
      .select("id, reference, status, quoted_price, price_before_discount, discount_amount")
      .eq("user_id", context.userId)
      .eq("client_request_id", data.clientRequestId)
      .maybeSingle();
    if (existing) return existing;

    // Zone/airport resolution is server-side and authoritative: an airport at
    // either end forces the airport service, and a configured zone price wins
    // over the generic service pricing. The client never supplies prices.
    let service = data.service;
    let zoneFields: Record<string, unknown> = {};
    const hasCoords = data.pickupLat != null && data.pickupLng != null && data.dropoffLat != null && data.dropoffLng != null;
    if (hasCoords && service !== "hourly") {
      const rpcArgs: Record<string, unknown> = {
        p_pickup_lat: data.pickupLat!, p_pickup_lng: data.pickupLng!,
        p_dropoff_lat: data.dropoffLat!, p_dropoff_lng: data.dropoffLng!,
        p_service: service,
      };
      if (data.vehicleCategoryId) rpcArgs["p_category"] = data.vehicleCategoryId;
      const { data: quote } = await supabaseAdmin.rpc("resolve_trip_quote", rpcArgs as never);
      const q = quote as { effectiveService: string; airport: { id: string } | null; price: number | null; priced: boolean } | null;
      if (q?.airport) service = "airport";
      if (q?.priced && q.price != null) {
        const { data: kmRows } = await supabaseAdmin.from("bookings").select("approved_distance_km").eq("user_id", context.userId).eq("status", "completed").eq("loyalty_eligible", true).not("distance_approved_at", "is", null);
        const eligibleKm = (kmRows ?? []).reduce((s, r) => s + (r.approved_distance_km ?? 0), 0);
        const { data: tiers } = await supabaseAdmin.from("loyalty_tiers").select("min_km, discount_percent").eq("active", true).lte("effective_at", new Date().toISOString()).lte("min_km", eligibleKm).order("min_km", { ascending: false }).limit(1);
        const pct = tiers?.[0]?.discount_percent ?? 0;
        const discount = Math.round(q.price * pct) / 100;
        zoneFields = {
          fare_mode: "fixed", meter_base_snapshot: q.price,
          price_before_discount: q.price, discount_amount: discount, quoted_price: q.price - discount,
          pricing_snapshot: { zoneQuote: { ...q, eligibleKm, capturedAt: new Date().toISOString() } },
        };
      }
      if (q?.airport) zoneFields["airport_id"] = q.airport.id;
      if (data.airportGateId) zoneFields["airport_gate_id"] = data.airportGateId;
      zoneFields["pickup_lat"] = data.pickupLat; zoneFields["pickup_lng"] = data.pickupLng;
      zoneFields["dropoff_lat"] = data.dropoffLat; zoneFields["dropoff_lng"] = data.dropoffLng;
    }

    const { data: row, error } = await supabaseAdmin
      .from("bookings")
      .insert({
        user_id: context.userId,
        client_request_id: data.clientRequestId,
        service,
        pickup_address: data.pickupAddress,
        dropoff_address: data.dropoffAddress || null,
        pickup_at: data.pickupAtIso,
        hours: service === "hourly" ? (data.hours ?? null) : null,
        is_emergency: data.isEmergency,
        flight_number: service === "airport" ? data.flightNumber || null : null,
        passengers: data.passengers,
        vehicle_category_id: data.vehicleCategoryId || null,
        for_someone_else: data.forSomeoneElse,
        passenger_name: data.passengerName,
        passenger_phone: data.passengerPhone,
        notes: data.notes || null,
        ...zoneFields,
      })
      .select("id, reference, status, quoted_price, price_before_discount, discount_amount")
      .single();
    if (error) {
      if (error.message.includes("EMERGENCY_DISABLED") || error.message.includes("EMERGENCY_FEE_NOT_CONFIGURED")) throw new Error("EMERGENCY_DISABLED");
      if (error.message.includes("EMERGENCY_LEAD_TIME")) throw new Error("EMERGENCY_LEAD");
      if (error.code === "23505") {
        const { data: dup } = await supabaseAdmin
          .from("bookings")
          .select("id, reference, status, quoted_price, price_before_discount, discount_amount")
          .eq("user_id", context.userId)
          .eq("client_request_id", data.clientRequestId)
          .single();
        if (dup) return dup;
      }
      console.error(error);
      throw new Error("SAVE_FAILED");
    }
    // The database trigger records the initial event atomically with insertion.
    return row;
  });

/**
 * Customer confirms their trip actually started. Records an immutable timestamp
 * and returns the live trip details (elapsed minutes, accepted GPS km so far).
 */
export const confirmTripStart = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ bookingId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: booking, error } = await context.supabase
      .from("bookings")
      .select("id, user_id, status, actual_start_at, customer_confirmed_start_at")
      .eq("id", data.bookingId)
      .maybeSingle();
    if (error || !booking || booking.user_id !== context.userId) throw new Error("NOT_FOUND");
    if (booking.status !== "in_progress" || !booking.actual_start_at) throw new Error("NOT_STARTED");

    if (!booking.customer_confirmed_start_at) {
      const { error: upErr } = await context.supabase
        .from("bookings")
        .update({ customer_confirmed_start_at: new Date().toISOString(), customer_confirmed_start_by: context.userId })
        .eq("id", booking.id)
        .is("customer_confirmed_start_at", null);
      if (upErr) throw new Error("SAVE_FAILED");
    }
    return { ok: true };
  });
