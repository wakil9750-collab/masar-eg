export type EligibleTrip = { id: string; status: string; approved_distance_km: number | null; distance_approved_at: string | null; loyalty_eligible: boolean };
export function eligibleKilometres(trips: EligibleTrip[]): number {
  const seen = new Set<string>();
  return trips.reduce((total, trip) => {
    if (seen.has(trip.id) || trip.status !== "completed" || !trip.loyalty_eligible || !trip.distance_approved_at || trip.approved_distance_km == null || !Number.isFinite(trip.approved_distance_km) || trip.approved_distance_km < 0) return total;
    seen.add(trip.id);
    return total + trip.approved_distance_km;
  }, 0);
}
export function tierProgress(km: number, nextMin: number | null) {
  return nextMin == null ? { percent: 100, remaining: 0 } : { percent: Math.min(100, Math.max(0, km / nextMin * 100)), remaining: Math.max(0, nextMin - km) };
}
export function discountedFare(gross: number, percentage: number) {
  if (!Number.isFinite(gross) || gross < 0 || !Number.isFinite(percentage) || percentage < 0 || percentage > 100) throw new Error("INVALID_PRICE");
  const discount = Math.round(gross * percentage) / 100;
  return { gross, discount, final: Math.round((gross - discount) * 100) / 100 };
}