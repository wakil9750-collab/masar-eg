// Pure trip-profitability computation shared by the admin analysis feature.
// Costs are ESTIMATES derived from the admin-managed cost model (accrual +
// estimate basis, 350 km/day default) — never presented as exact accounting.

export interface TripInput {
  id: string;
  reference: string;
  service: string;
  quotedPrice: number | null;
  invoiceTotal: number | null;
  distanceKm: number | null;
  hours: number | null;
  startAt: string | null;
  endAt: string | null;
  pickupAt: string;
  fareMode: string;
  kmRate: number | null;
}

export interface CostBasis {
  cashMonth: number;
  kmMonth: number;
  shiftHours: number;
  daysMonth: number;
}

export type TripStatus = "profitable" | "break_even" | "losing" | "unpriced" | "no_data";

export interface TripAnalysis {
  id: string;
  reference: string;
  service: string;
  revenue: number | null;
  estimatedCost: number | null;
  margin: number | null;
  distanceKm: number | null;
  hours: number | null;
  status: TripStatus;
}

export interface AnalysisSummary {
  trips: TripAnalysis[];
  windowDays: number;
  perKmCost: number;
  perHourCost: number;
  totals: { revenue: number; cost: number; margin: number; losing: number; profitable: number; breakEven: number };
}

const MS_DAY = 86_400_000;
const MS_HOUR = 3_600_000;
// ±5% of revenue counts as break-even.
const BREAK_EVEN_RATIO = 0.05;

export function tripHours(t: Pick<TripInput, "service" | "hours" | "startAt" | "endAt">): number | null {
  if (t.service === "hourly" && t.hours != null && t.hours > 0) return t.hours;
  if (t.startAt && t.endAt) {
    const h = (new Date(t.endAt).getTime() - new Date(t.startAt).getTime()) / MS_HOUR;
    return h > 0 ? Math.round(h * 100) / 100 : null;
  }
  return null;
}

export function analyzeTrips(trips: TripInput[], basis: CostBasis): AnalysisSummary {
  const perKmCost = basis.cashMonth / basis.kmMonth;
  const perHourCost = basis.cashMonth / (basis.shiftHours * basis.daysMonth);

  const times = trips.map((t) => new Date(t.pickupAt).getTime()).filter((n) => Number.isFinite(n));
  const windowDays = times.length
    ? Math.max(1, Math.ceil((Math.max(...times) - Math.min(...times)) / MS_DAY) + 1)
    : 0;

  const analyzed: TripAnalysis[] = trips.map((t) => {
    const revenue = t.invoiceTotal ?? t.quotedPrice;
    const hours = tripHours(t);
    const distanceKm = t.distanceKm;

    if (revenue == null) {
      return { id: t.id, reference: t.reference, service: t.service, revenue: null, estimatedCost: null, margin: null, distanceKm, hours, status: "unpriced" };
    }
    if (distanceKm == null && hours == null) {
      return { id: t.id, reference: t.reference, service: t.service, revenue, estimatedCost: null, margin: null, distanceKm, hours, status: "no_data" };
    }

    const estimatedCost = Math.round(((distanceKm ?? 0) * perKmCost + (hours ?? 0) * perHourCost) * 100) / 100;
    const margin = Math.round((revenue - estimatedCost) * 100) / 100;
    const band = revenue * BREAK_EVEN_RATIO;
    const status: TripStatus = margin > band ? "profitable" : margin < -band ? "losing" : "break_even";
    return { id: t.id, reference: t.reference, service: t.service, revenue, estimatedCost, margin, distanceKm, hours, status };
  });

  const priced = analyzed.filter((t) => t.revenue != null && t.estimatedCost != null);
  return {
    trips: analyzed,
    windowDays,
    perKmCost: Math.round(perKmCost * 100) / 100,
    perHourCost: Math.round(perHourCost * 100) / 100,
    totals: {
      revenue: Math.round(priced.reduce((s, t) => s + (t.revenue ?? 0), 0) * 100) / 100,
      cost: Math.round(priced.reduce((s, t) => s + (t.estimatedCost ?? 0), 0) * 100) / 100,
      margin: Math.round(priced.reduce((s, t) => s + (t.margin ?? 0), 0) * 100) / 100,
      losing: analyzed.filter((t) => t.status === "losing").length,
      profitable: analyzed.filter((t) => t.status === "profitable").length,
      breakEven: analyzed.filter((t) => t.status === "break_even").length,
    },
  };
}
