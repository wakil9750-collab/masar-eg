export const CAIRO_TZ = "Africa/Cairo";
export const P2P_MIN_LEAD_HOURS = 12;

export const SERVICES = [
  "point_to_point",
  "airport",
  "hotel",
  "hourly",
  "intercity",
  "tourism",
  "scheduled_daily",
] as const;
export type ServiceType = (typeof SERVICES)[number];

/** Services with an approved operational path that customers can book online now. */
export const BOOKABLE_SERVICES: ServiceType[] = ["point_to_point", "airport", "hotel", "hourly", "intercity"];

// Airport transfers are always fixed-price; per-km metering is never allowed for them.
export const FIXED_ONLY_SERVICES: ServiceType[] = ["airport"];
export type FareMode = "fixed" | "per_km";
export function fareModeAllowed(service: ServiceType, mode: FareMode): boolean {
  return mode === "fixed" || !FIXED_ONLY_SERVICES.includes(service);
}

export const HOURLY_PACKAGES = [4, 8] as const;

/** Offset (ms) of Cairo local time from UTC at the given instant. */
function cairoOffsetMs(at: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CAIRO_TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(at / 1000) * 1000;
}

/** Converts a Cairo wall-clock date ("YYYY-MM-DD") and time ("HH:mm") to a UTC Date. */
export function cairoLocalToUtc(date: string, time: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const guess = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  let utc = guess - cairoOffsetMs(guess);
  utc = guess - cairoOffsetMs(utc);
  return new Date(utc);
}

export function earliestPickup(service: ServiceType, now: Date): Date {
  const lead = service === "point_to_point" ? P2P_MIN_LEAD_HOURS * 3600_000 : 0;
  return new Date(now.getTime() + lead);
}

export type PickupCheck = { ok: true } | { ok: false; reason: "past" | "lead_time" };

/** Point-to-point needs >= 12h lead (exactly 12h is allowed). Other services only need a future time. */
export function checkPickupTime(service: ServiceType, pickupAt: Date, now: Date, emergency = false, emergencyLeadHours = 3): PickupCheck {
  if (service === "point_to_point") {
    if (emergency) return pickupAt.getTime() >= now.getTime() + Math.max(3, emergencyLeadHours) * 3600_000 ? { ok: true } : { ok: false, reason: "lead_time" };
    return pickupAt.getTime() >= earliestPickup(service, now).getTime() ? { ok: true } : { ok: false, reason: "lead_time" };
  }
  return pickupAt.getTime() > now.getTime() ? { ok: true } : { ok: false, reason: "past" };
}

export function formatCairo(d: Date | string, lang: "ar" | "en", opts?: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", {
    timeZone: CAIRO_TZ,
    dateStyle: "medium",
    timeStyle: "short",
    ...opts,
  }).format(typeof d === "string" ? new Date(d) : d);
}

/** Cairo-local "YYYY-MM-DD" and "HH:mm" for a UTC instant. */
export function toCairoParts(d: Date): { date: string; time: string } {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: CAIRO_TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return { date: `${g("year")}-${g("month")}-${g("day")}`, time: `${g("hour")}:${g("minute")}` };
}

/** Sum of actual durations (minutes) over completed trips with both actual timestamps. */
export function totalTripMinutes(
  trips: { id: string; status: string; actual_start_at: string | null; actual_end_at: string | null }[],
): number {
  const seen = new Set<string>();
  let total = 0;
  for (const t of trips) {
    if (t.status !== "completed" || !t.actual_start_at || !t.actual_end_at || seen.has(t.id)) continue;
    const ms = new Date(t.actual_end_at).getTime() - new Date(t.actual_start_at).getTime();
    if (ms > 0) {
      seen.add(t.id);
      total += ms;
    }
  }
  return Math.floor(total / 60000);
}

/** Service area guardrail. Egypt bounding box (same box the address search uses) and a road-distance cap. */
export const EGYPT_BOUNDS = { minLat: 22.0, maxLat: 31.8, minLng: 24.7, maxLng: 37.0 } as const;
/** Longest sensible single trip inside Egypt (road-distance estimate, km). Alexandria to Aswan is about 1,100 km by road. */
export const MAX_TRIP_KM = 1500;

export function inEgypt(point: [number, number] | null | undefined): boolean {
  if (!point) return true;
  const [lat, lng] = point;
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= EGYPT_BOUNDS.minLat && lat <= EGYPT_BOUNDS.maxLat && lng >= EGYPT_BOUNDS.minLng && lng <= EGYPT_BOUNDS.maxLng;
}

/** Straight-line distance times 1.35, the same road estimate the fare preview uses. */
export function estimatedRoadKm(a: [number, number], b: [number, number]): number {
  const rad = (n: number) => (n * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h))) * 1.35;
}

export type RouteCheck = { ok: true } | { ok: false; reason: "OUT_OF_EGYPT" | "TOO_FAR" | "SAME_PLACE" };
/** Pickup and destination closer than this are treated as the same place. */
export const MIN_TRIP_KM = 0.15;
export function checkRouteLimits(pickup: [number, number] | null | undefined, dropoff: [number, number] | null | undefined): RouteCheck {
  if (!inEgypt(pickup) || !inEgypt(dropoff)) return { ok: false, reason: "OUT_OF_EGYPT" };
  if (pickup && dropoff && estimatedRoadKm(pickup, dropoff) > MAX_TRIP_KM) return { ok: false, reason: "TOO_FAR" };
  if (pickup && dropoff && estimatedRoadKm(pickup, dropoff) < MIN_TRIP_KM) return { ok: false, reason: "SAME_PLACE" };
  return { ok: true };
}
