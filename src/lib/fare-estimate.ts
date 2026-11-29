import { meteredFare, type KmFareTier } from "./gps-rules";
import { discountedFare } from "./loyalty-rules";

export function approximateRoadDistanceMeters(start: [number, number], end: [number, number]) {
  const rad = (n: number) => n * Math.PI / 180;
  const dLat = rad(end[0] - start[0]); const dLng = rad(end[1] - start[1]);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(start[0])) * Math.cos(rad(end[0])) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a))) * 1350;
}

export function estimateRouteFare(base: number, rate: number | null, distanceMeters: number | null, discountPercent: number, tiers?: KmFareTier[] | null) {
  if (rate == null || distanceMeters == null) return null;
  return discountedFare(meteredFare(base, rate, distanceMeters / 1000, tiers), discountPercent);
}
