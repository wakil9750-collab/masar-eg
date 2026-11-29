export type GpsPoint = { latitude: number; longitude: number; accuracy: number; capturedAt: string };
export type KmFareTier = { upToKm: number | null; rate: number };

export const DEFAULT_KM_FARE_TIERS: KmFareTier[] = [
  { upToKm: 40, rate: 13 },
  { upToKm: 80, rate: 11 },
  { upToKm: null, rate: 9 },
];

export function parseKmFareTiers(value: unknown): KmFareTier[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const tiers: KmFareTier[] = [];
  let previousLimit = 0;
  let previousRate = Number.POSITIVE_INFINITY;
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const row = item as { upToKm?: unknown; rate?: unknown };
    const upToKm = row.upToKm === null ? null : Number(row.upToKm);
    const rate = Number(row.rate);
    if (!Number.isFinite(rate) || rate <= 0 || (upToKm !== null && (!Number.isFinite(upToKm) || upToKm <= previousLimit)) || rate > previousRate) return null;
    tiers.push({ upToKm, rate });
    if (upToKm === null) {
      if (item !== value[value.length - 1]) return null;
    } else {
      previousLimit = upToKm;
    }
    previousRate = rate;
  }
  return tiers[tiers.length - 1]?.upToKm === null ? tiers : null;
}

export function kmFareTiersFromSnapshot(snapshot: unknown): KmFareTier[] | null {
  if (!snapshot || typeof snapshot !== "object") return null;
  const pricing = (snapshot as { pricing?: unknown }).pricing;
  if (!pricing || typeof pricing !== "object") return null;
  return parseKmFareTiers((pricing as { km_tiers?: unknown }).km_tiers);
}

export function progressiveKmFare(actualKm: number, tiers: KmFareTier[]) {
  if (!Number.isFinite(actualKm) || actualKm < 0 || !parseKmFareTiers(tiers)) throw new Error("INVALID_FARE");
  let previousLimit = 0;
  let amount = 0;
  for (const tier of tiers) {
    const end = tier.upToKm === null ? actualKm : Math.min(actualKm, tier.upToKm);
    amount += Math.max(0, end - previousLimit) * tier.rate;
    if (tier.upToKm === null || actualKm <= tier.upToKm) break;
    previousLimit = tier.upToKm;
  }
  return Math.round(amount * 100) / 100;
}
export function gpsDistance(a: GpsPoint, b: GpsPoint) {
  const rad = (n: number) => n * Math.PI / 180;
  const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function meteredFare(base: number, rate: number, actualKm: number, tiers?: KmFareTier[] | null) {
  if (![base, rate, actualKm].every((n) => Number.isFinite(n) && n >= 0)) throw new Error("INVALID_FARE");
  const distanceFare = tiers ? progressiveKmFare(actualKm, tiers) : rate * actualKm;
  return Math.round((base + distanceFare) * 100) / 100;
}
