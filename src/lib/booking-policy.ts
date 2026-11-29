export type FeeType = "fixed" | "percent";
export type TrafficRule = {
  id: string;
  name: string;
  enabled: boolean;
  days: number[];
  start: string;
  end: string;
  feeType: FeeType;
  feeValue: number | null;
};
export type BookingPolicies = {
  emergency: { enabled: boolean; minimumLeadHours: number; feeType: FeeType; feeValue: number | null };
  doorOpeningFee: number | null;
  trafficRules: TrafficRule[];
  cancellation: { ar: string; en: string };
};

export const DEFAULT_BOOKING_POLICIES: BookingPolicies = {
  emergency: { enabled: false, minimumLeadHours: 3, feeType: "fixed", feeValue: null },
  doorOpeningFee: null,
  trafficRules: [],
  cancellation: { ar: "", en: "" },
};

export function normalizeBookingPolicies(value: unknown): BookingPolicies {
  if (!value || typeof value !== "object") return DEFAULT_BOOKING_POLICIES;
  const raw = value as Partial<BookingPolicies>;
  const e = raw.emergency;
  const c = raw.cancellation;
  const minLead = e?.minimumLeadHours;
  return {
    emergency: {
      enabled: e?.enabled === true,
      minimumLeadHours: typeof minLead === "number" && Number.isInteger(minLead) && minLead >= 3 && minLead <= 72 ? minLead : 3,
      feeType: e?.feeType === "percent" ? "percent" : "fixed",
      feeValue: typeof e?.feeValue === "number" && Number.isFinite(e.feeValue) && e.feeValue >= 0 ? e.feeValue : null,
    },
    doorOpeningFee: typeof raw.doorOpeningFee === "number" && Number.isFinite(raw.doorOpeningFee) && raw.doorOpeningFee >= 0 ? raw.doorOpeningFee : null,
    trafficRules: Array.isArray(raw.trafficRules) ? raw.trafficRules.flatMap((r) => {
      if (!r || typeof r !== "object") return [];
      const rule = r as TrafficRule;
      if (!rule.id || !/^\d{2}:\d{2}$/.test(rule.start) || !/^\d{2}:\d{2}$/.test(rule.end)) return [];
      return [{
        id: rule.id, name: String(rule.name ?? "").slice(0, 60), enabled: rule.enabled === true,
        days: Array.isArray(rule.days) ? rule.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [],
        start: rule.start, end: rule.end, feeType: rule.feeType === "percent" ? "percent" : "fixed",
        feeValue: typeof rule.feeValue === "number" && Number.isFinite(rule.feeValue) && rule.feeValue >= 0 ? rule.feeValue : null,
      }];
    }) : [],
    cancellation: { ar: String(c?.ar ?? "").slice(0, 2000), en: String(c?.en ?? "").slice(0, 2000) },
  };
}

export function cairoTrafficRules(policies: BookingPolicies, pickupAt: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(pickupAt);
  const get = (key: string) => parts.find((p) => p.type === key)?.value ?? "";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  const now = `${get("hour")}:${get("minute")}`;
  return policies.trafficRules.filter((r) => {
    if (!r.enabled || r.feeValue == null || (r.days.length && !r.days.includes(weekday))) return false;
    return r.start <= r.end ? now >= r.start && now < r.end : now >= r.start || now < r.end;
  });
}

export function policyFare(baseFare: number, discountPercent: number, policies: BookingPolicies, pickupAt: Date, emergency: boolean) {
  const rules = cairoTrafficRules(policies, pickupAt);
  const fixed = (policies.doorOpeningFee ?? 0)
    + rules.filter((r) => r.feeType === "fixed").reduce((sum, r) => sum + (r.feeValue ?? 0), 0)
    + (emergency && policies.emergency.feeType === "fixed" ? policies.emergency.feeValue ?? 0 : 0);
  const percent = rules.filter((r) => r.feeType === "percent").reduce((sum, r) => sum + (r.feeValue ?? 0), 0)
    + (emergency && policies.emergency.feeType === "percent" ? policies.emergency.feeValue ?? 0 : 0);
  const gross = Math.round(((baseFare + fixed) * (1 + percent / 100)) * 100) / 100;
  const discount = Math.round(gross * discountPercent) / 100;
  return { gross, discount, final: Math.round((gross - discount) * 100) / 100, fixed, percent, rules };
}
