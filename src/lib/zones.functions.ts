import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SERVICES } from "./booking-rules";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { parseKmFareTiers, type KmFareTier } from "./gps-rules";

type AdminCtx = { supabase: SupabaseClient<Database>; userId: string };

async function assertAdmin(context: AdminCtx) {
  const { data } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (!data) throw new Error("FORBIDDEN");
}

const coord = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);

function straightLineKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const rad = (n: number) => n * Math.PI / 180;
  const dLat = rad(bLat - aLat); const dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export type TripQuote = {
  effectiveService: string;
  airport: { id: string; code: string; nameAr: string; nameEn: string; atPickup: boolean } | null;
  gates: { id: string; nameAr: string; nameEn: string }[];
  pickupZone: { id: string; nameAr: string; nameEn: string } | null;
  dropoffZone: { id: string; nameAr: string; nameEn: string } | null;
  price: number | null;
  priced: boolean;
  estimatedDistanceKm?: number | null;
  estimatedBase?: number | null;
  estimatedKmRate?: number | null;
  estimatedKmTiers?: KmFareTier[] | null;
  estimateApproximate?: boolean;
};

/** Resolves airport/zone matches and zone pricing for a trip. Server-side and
 * authoritative — the client never supplies prices. */
export const quoteTrip = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({
      pickupLat: coord, pickupLng: lng, dropoffLat: coord, dropoffLng: lng,
      service: z.enum(SERVICES), vehicleCategoryId: z.string().uuid().nullable().optional(),
    }).parse(d))
  .handler(async ({ data, context }) => {
    const args: Record<string, unknown> = {
      p_pickup_lat: data.pickupLat, p_pickup_lng: data.pickupLng,
      p_dropoff_lat: data.dropoffLat, p_dropoff_lng: data.dropoffLng,
      p_service: data.service,
    };
    if (data.vehicleCategoryId) args["p_category"] = data.vehicleCategoryId;
    const { data: quote, error } = await context.supabase.rpc("resolve_trip_quote", args as never);
    if (error) throw new Error("QUOTE_FAILED");
    const result = quote as unknown as TripQuote;
    if (result?.priced) return result;

    // Per-kilometre fares are finalized from accepted GPS after the ride. Show
    // customers a route-based estimate before they send the booking request.
    const candidateService = result?.effectiveService;
    const effectiveService = candidateService && SERVICES.includes(candidateService as (typeof SERVICES)[number])
      ? candidateService as (typeof SERVICES)[number]
      : data.service;
    const { data: rows } = await context.supabase.from("service_pricing").select("vehicle_category_id, fare_mode, base_price, km_rate, km_tiers").eq("service", effectiveService).eq("active", true);
    const pricing = rows?.find((row) => row.vehicle_category_id === (data.vehicleCategoryId ?? null))
      ?? rows?.find((row) => row.vehicle_category_id === null);
    if (pricing?.fare_mode !== "per_km" || pricing.km_rate == null) return result;
    const kmTiers = parseKmFareTiers(pricing.km_tiers);

    try {
      const routeUrl = new URL(`https://router.project-osrm.org/route/v1/driving/${data.pickupLng},${data.pickupLat};${data.dropoffLng},${data.dropoffLat}`);
      routeUrl.searchParams.set("overview", "false");
      routeUrl.searchParams.set("alternatives", "false");
      routeUrl.searchParams.set("steps", "false");
      const response = await fetch(routeUrl, { signal: AbortSignal.timeout(7000) });
      if (response.ok) {
        const route = z.object({ routes: z.array(z.object({ distance: z.number().positive() })).min(1) }).safeParse(await response.json());
        if (route.success) return { ...result, estimatedDistanceKm: route.data.routes[0]!.distance / 1000, estimatedBase: pricing.base_price, estimatedKmRate: pricing.km_rate, estimatedKmTiers: kmTiers, estimateApproximate: false };
      }
    } catch {
      // Fall back to a clearly-labelled straight-line estimate if routing is down.
    }
    const directKm = straightLineKm(data.pickupLat, data.pickupLng, data.dropoffLat, data.dropoffLng);
    if (directKm > 0) {
      // Road distance is usually longer than direct distance; keep this estimate
      // visibly approximate and never use it as the final collectible fare.
      return { ...result, estimatedDistanceKm: directKm * 1.35, estimatedBase: pricing.base_price, estimatedKmRate: pricing.km_rate, estimatedKmTiers: kmTiers, estimateApproximate: true };
    }
    return result;
  });

export const zoneData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const [airports, gates, zones, pricing, cats] = await Promise.all([
      context.supabase.from("airports").select("*").order("code"),
      context.supabase.from("airport_gates").select("*").order("name_en"),
      context.supabase.from("service_zones").select("*").order("sort_order"),
      context.supabase.from("zone_pricing").select("*").order("updated_at", { ascending: false }),
      context.supabase.from("vehicle_categories").select("id, code, name_ar, name_en").eq("active", true).order("sort_order"),
    ]);
    for (const r of [airports, gates, zones, pricing, cats]) if (r.error) throw new Error("LOAD_FAILED");
    return { airports: airports.data, gates: gates.data, zones: zones.data, pricing: pricing.data, categories: cats.data };
  });

export type ZoneEntityInput = z.infer<typeof saveInput>;
const saveInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("airport"), id: z.string().uuid().optional(), code: z.string().trim().min(2).max(10), nameAr: z.string().trim().min(2).max(120), nameEn: z.string().trim().min(2).max(120), latitude: coord, longitude: lng, radiusM: z.number().min(500).max(50000), active: z.boolean() }),
  z.object({ kind: z.literal("gate"), id: z.string().uuid().optional(), airportId: z.string().uuid(), nameAr: z.string().trim().min(1).max(120), nameEn: z.string().trim().min(1).max(120), active: z.boolean() }),
  z.object({ kind: z.literal("zone"), id: z.string().uuid().optional(), nameAr: z.string().trim().min(2).max(120), nameEn: z.string().trim().min(2).max(120), latitude: coord, longitude: lng, radiusKm: z.number().min(1).max(500), sortOrder: z.number().int().min(0).max(999), active: z.boolean() }),
  z.object({ kind: z.literal("price"), id: z.string().uuid().optional(), service: z.enum(SERVICES), vehicleCategoryId: z.string().uuid().nullable(), airportId: z.string().uuid().nullable(), fromZoneId: z.string().uuid().nullable(), toZoneId: z.string().uuid().nullable(), price: z.number().min(0).max(1_000_000), active: z.boolean() }),
]);

export const saveZoneEntity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => saveInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    if (data.kind === "airport") {
      const values = { code: data.code.toUpperCase(), name_ar: data.nameAr, name_en: data.nameEn, latitude: data.latitude, longitude: data.longitude, radius_m: data.radiusM, active: data.active };
      const { error } = data.id ? await db.from("airports").update(values).eq("id", data.id) : await db.from("airports").insert(values);
      if (error) throw new Error("SAVE_FAILED");
    } else if (data.kind === "gate") {
      const values = { airport_id: data.airportId, name_ar: data.nameAr, name_en: data.nameEn, active: data.active };
      const { error } = data.id ? await db.from("airport_gates").update(values).eq("id", data.id) : await db.from("airport_gates").insert(values);
      if (error) throw new Error("SAVE_FAILED");
    } else if (data.kind === "zone") {
      const values = { name_ar: data.nameAr, name_en: data.nameEn, latitude: data.latitude, longitude: data.longitude, radius_km: data.radiusKm, sort_order: data.sortOrder, active: data.active };
      const { error } = data.id ? await db.from("service_zones").update(values).eq("id", data.id) : await db.from("service_zones").insert(values);
      if (error) throw new Error("SAVE_FAILED");
    } else {
      if (data.airportId && !data.fromZoneId && !data.toZoneId) throw new Error("ZONE_REQUIRED");
      if (!data.airportId && (!data.fromZoneId || !data.toZoneId)) throw new Error("ZONE_REQUIRED");
      const values = { service: data.service, vehicle_category_id: data.vehicleCategoryId, airport_id: data.airportId, from_zone_id: data.fromZoneId, to_zone_id: data.toZoneId, price: data.price, active: data.active, updated_at: new Date().toISOString() };
      const { error } = data.id ? await db.from("zone_pricing").update(values).eq("id", data.id) : await db.from("zone_pricing").insert(values);
      if (error) throw new Error("SAVE_FAILED");
    }
    return { ok: true };
  });
