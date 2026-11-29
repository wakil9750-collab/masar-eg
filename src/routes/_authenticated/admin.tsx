import { createFileRoute, Link, type ErrorComponentProps } from "@tanstack/react-router";
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { useI18n, type DictKey } from "@/lib/i18n";
import { fareModeAllowed } from "@/lib/booking-rules";
import { BOOKABLE_SERVICES, formatCairo } from "@/lib/booking-rules";
import {
  adminData,
  adminSaveVehicleCategory,
  adminSaveBookingPolicies,
  adminUpdateBooking,
  adminCancelBooking,
  adminUpsertPricing,
  type AdminData,
} from "@/lib/admin.functions";
import type { Database } from "@/integrations/supabase/types";
import { OperatingPanel, operatingQuery, type OperatingTab } from "@/components/operating-panel";
import { NotificationsPanel } from "@/components/notifications-panel";
import { WebsiteBuilder } from "@/components/website-builder";
import { CostModelPanel } from "@/components/cost-model-panel";
import { FinancePanel } from "@/components/finance-panel";
import { TripAnalysisPanel } from "@/components/trip-analysis-panel";
import { ZonesPanel } from "@/components/zones-panel";
import { BookingPolicyPanel } from "@/components/booking-policy-panel";
import { DEFAULT_KM_FARE_TIERS, parseKmFareTiers, type KmFareTier } from "@/lib/gps-rules";

export const adminQuery = queryOptions({
  queryKey: ["admin"],
  queryFn: () => adminData(),
});

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "لوحة الإدارة | MASAR" },
      { name: "description", content: "لوحة إدارة مسار: الحجوزات والأسعار وفئات السيارات." },
      { property: "og:title", content: "Admin | MASAR" },
      { property: "og:description", content: "Manage MASAR bookings, pricing and vehicle classes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // Load only the data required by the default dashboard. Loading every
  // protected admin panel here made one unrelated table/configuration failure
  // block access to the whole admin area.
  loader: ({ context }) => Promise.all([
    context.queryClient.ensureQueryData(adminQuery),
    context.queryClient.ensureQueryData(operatingQuery),
  ]),
  component: AdminPage,
  errorComponent: AdminError,
});

type B = AdminData["bookings"][number];
type V = AdminData["vehicles"][number];
type P = AdminData["pricing"][number];
type BookingStatus = Database["public"]["Tables"]["bookings"]["Row"]["status"];
type ServiceType = Database["public"]["Tables"]["bookings"]["Row"]["service"];

function AdminError({ error }: ErrorComponentProps) {
  const { t } = useI18n();
  const forbidden = (error as Error)?.message === "FORBIDDEN";
  return (
    <div>
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-5 py-24 text-center">
        <h1 className="text-2xl font-bold">{t("admin_title")}</h1>
        <p className="mt-4 text-muted-foreground">{forbidden ? t("admin_forbidden") : t("action_error")}</p>
        <p className="mt-6 text-sm">
          <Link to="/" className="text-muted-foreground underline">{t("back")}</Link>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}

const TABS = ["dashboard", "bookings", "fleet", "pricing", "policies", "zones", "loyalty", "vehicles", "finance", "costs", "analysis", "roles", "website", "notifications", "audit"] as const;

const STATUS_ACTIONS: Partial<Record<BookingStatus, BookingStatus[]>> = {
  requested: ["confirmed"],
};
const CANCELLABLE: BookingStatus[] = ["requested", "confirmed", "driver_assigned", "in_progress"];

function statusLabel(t: (k: DictKey) => string, status: BookingStatus) {
  return t(`st_${status}` as DictKey);
}

function AdminPage() {
  const { t } = useI18n();
  const { data } = useSuspenseQuery(adminQuery);
  const { data: operating } = useSuspenseQuery(operatingQuery);
  const [tab, setTab] = useState<(typeof TABS)[number]>("dashboard");
  const qc = useQueryClient();

  const updateBooking = useServerFn(adminUpdateBooking);
  const cancelBooking = useServerFn(adminCancelBooking);
  const upsertPricing = useServerFn(adminUpsertPricing);
  const saveVehicle = useServerFn(adminSaveVehicleCategory);
  const savePolicies = useServerFn(adminSaveBookingPolicies);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["admin"] });
  const onSaved = () => {
    invalidate();
    toast.success(t("saved"));
  };
  const onError = () => toast.error(t("action_error"));

  const updB = useMutation({
    mutationFn: (v: { bookingId: string; status?: BookingStatus; quotedPrice?: number | null }) =>
      updateBooking({ data: v }),
    onSuccess: onSaved,
    onError,
  });
  const cancelB = useMutation({
    mutationFn: (v: { bookingId: string; reason: string }) => cancelBooking({ data: v }),
    onSuccess: onSaved,
    onError: (e: Error) => toast.error(`${t("action_error")} (${e.message.slice(0, 120)})`),
  });
  const updP = useMutation({
    mutationFn: (v: {
      service: ServiceType;
      vehicleCategoryId: string | null;
      basePrice: number;
      hourlyRate?: number | null;
      fareMode?: "fixed" | "per_km"; kmRate?: number | null;
      kmTiers?: KmFareTier[] | null;
      active?: boolean;
    }) => upsertPricing({ data: v }),
    onSuccess: onSaved,
    onError,
  });
  const updV = useMutation({
    mutationFn: (v: { id?: string; code?: string; nameAr: string; nameEn: string; maxPassengers: number; active?: boolean }) =>
      saveVehicle({ data: v }),
    onSuccess: onSaved,
    onError,
  });
  const updPolicies = useMutation({ mutationFn: (value: AdminData["policies"]) => savePolicies({ data: value }), onSuccess: onSaved, onError });

  const filters: ("all" | BookingStatus)[] = [
    "all", "requested", "confirmed", "driver_assigned", "in_progress", "completed", "cancelled",
  ];

  return (
    <div>
      <SiteHeader />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <h1 className="text-3xl font-bold">{t("admin_title")}</h1>

        <div className="mt-8 flex gap-1 overflow-x-auto border-b">
          {TABS.map((k) => (
            <Button
              key={k}
              variant="ghost"
              onClick={() => setTab(k)}
              className={`h-12 shrink-0 rounded-none whitespace-nowrap border-b-2 px-4 text-sm ${tab === k ? "border-gold font-semibold" : "border-transparent text-muted-foreground"}`}
            >
              {t((k === "notifications" ? "admin_tab_notifications" : k === "bookings" || k === "pricing" || k === "vehicles" || k === "policies" ? `admin_tab_${k}` : `ops_${k}`) as DictKey)}
            </Button>
          ))}
        </div>

        {tab === "bookings" && (
          <BookingsTab data={data} filters={filters} pending={updB.isPending} onAction={(v) => updB.mutate(v)} onCancel={(v) => cancelB.mutate(v)} />
        )}
        {tab === "pricing" && <PricingTab data={data} pending={updP.isPending} onSave={(v) => updP.mutate(v)} />}
        {tab === "policies" && <BookingPolicyPanel policies={data.policies} pending={updPolicies.isPending} onSave={(v) => updPolicies.mutate(v)} />}
        {tab === "zones" && <ZonesPanel />}
        {tab === "vehicles" && <VehiclesTab data={data} pending={updV.isPending} onSave={(v) => updV.mutate(v)} />}
        {(["dashboard", "fleet", "loyalty", "roles", "audit"] as string[]).includes(tab) && <OperatingPanel tab={tab as OperatingTab} base={data} />}
        {tab === "website" && <WebsiteBuilder />}
        {tab === "costs" && <CostModelPanel operating={operating} />}
        {tab === "finance" && <FinancePanel operating={operating} />}
        {tab === "notifications" && <NotificationsPanel />}
        {tab === "analysis" && <TripAnalysisPanel />}
      </main>
      <SiteFooter />
    </div>
  );
}

function BookingsTab({
  data,
  filters,
  pending,
  onAction,
  onCancel,
}: {
  data: AdminData;
  filters: ("all" | BookingStatus)[];
  pending: boolean;
  onAction: (v: { bookingId: string; status?: BookingStatus; quotedPrice?: number | null }) => void;
  onCancel: (v: { bookingId: string; reason: string }) => void;
}) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<(typeof filters)[number]>("all");
  const list = data.bookings.filter((b) => filter === "all" || b.status === filter);

  return (
    <div className="mt-6">
      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <Button
            key={f}
            variant="outline"
            size="sm"
            onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1.5 text-xs ${filter === f ? "border-gold bg-gold text-gold-foreground font-semibold" : "border-border text-muted-foreground"}`}
          >
            {f === "all" ? t("admin_all") : statusLabel(t, f)}
          </Button>
        ))}
      </div>
      <div className="mt-6 space-y-4">
        {list.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">{t("empty")}</p>
        ) : (
          list.map((b) => <AdminBookingCard key={b.id} b={b} pending={pending} onAction={onAction} onCancel={onCancel} />)
        )}
      </div>
    </div>
  );
}

function AdminBookingCard({
  b,
  pending,
  onAction,
  onCancel,
}: {
  b: B;
  pending: boolean;
  onAction: (v: { bookingId: string; status?: BookingStatus; quotedPrice?: number | null }) => void;
  onCancel: (v: { bookingId: string; reason: string }) => void;
}) {
  const { t, lang } = useI18n();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">
            {t(`svc_${b.service}` as DictKey)} · <span dir="ltr" className="font-mono">{b.reference}</span>
          </p>
          <p className="mt-1 font-semibold">{formatCairo(b.pickup_at, lang)}</p>
        </div>
        <span className="rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground">
          {statusLabel(t, b.status)}
        </span>
      </div>

      <div className="mt-4 grid gap-1 text-sm md:grid-cols-2">
        <p><span className="text-muted-foreground">{t("pickup")}:</span> {b.pickup_address}</p>
        {b.dropoff_address && <p><span className="text-muted-foreground">{t("dropoff")}:</span> {b.dropoff_address}</p>}
        <p>
          <span className="text-muted-foreground">{t("passenger_details")}:</span> {b.passenger_name} · <span dir="ltr">{b.passenger_phone}</span>
          {b.for_someone_else && <span className="text-gold"> ({t("for_someone_else")})</span>}
        </p>
        <p><span className="text-muted-foreground">{t("passengers")}:</span> {b.passengers}</p>
        {b.vehicle_categories && (
          <p><span className="text-muted-foreground">{t("vehicle")}:</span> {b.vehicle_categories.name_ar} ({b.vehicle_categories.code})</p>
        )}
        {b.hours && <p><span className="text-muted-foreground">{t("hours")}:</span> {b.hours}</p>}
        {b.flight_number && <p><span className="text-muted-foreground">{t("flight_number")}:</span> <span dir="ltr">{b.flight_number}</span></p>}
        {b.customer_name && <p><span className="text-muted-foreground">{t("admin_customer")}:</span> {b.customer_name}</p>}
        {b.notes && <p className="md:col-span-2"><span className="text-muted-foreground">{t("notes")}:</span> {b.notes}</p>}
      </div>

      <CostBreakdown b={b} />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <PriceSetter
          value={b.quoted_price}
          disabled={pending}
          onSave={(quotedPrice) => onAction({ bookingId: b.id, quotedPrice })}
        />
        <div className="flex flex-wrap gap-2">
          {(STATUS_ACTIONS[b.status] ?? []).map((next) => (
            <Button
              key={next}
              size="sm"
              variant={next === "cancelled" ? "outline" : "gold"}
              disabled={pending}
              onClick={() => onAction({ bookingId: b.id, status: next })}
            >
              {t(`act_${next}` as DictKey)}
            </Button>
          ))}
          {CANCELLABLE.includes(b.status) && !cancelling && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => setCancelling(true)}>{t("act_cancelled")}</Button>
          )}
        </div>
        {cancelling && (
          <div className="flex w-full flex-wrap items-center gap-2">
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              placeholder={t("cancel_reason")}
              aria-label={t("cancel_reason")}
              className="min-w-0 flex-1 rounded-md border bg-background px-3 py-1.5 text-sm"
            />
            <Button size="sm" variant="outline" disabled={pending || reason.trim().length < 3} onClick={() => onCancel({ bookingId: b.id, reason: reason.trim() })}>{t("cancel_confirm")}</Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => { setCancelling(false); setReason(""); }}>{t("cancel_back")}</Button>
          </div>
        )}
      </div>
    </div>
  );
}

type PricingSnapshot = {
  capturedAt?: string;
  pricing?: { fare_mode?: string; base_price?: number | null; km_rate?: number | null; hourly_rate?: number | null; currency?: string } | null;
  meterFinal?: { base?: number; rate?: number; km?: number; gross?: number } | null;
  policyAdjustments?: { type?: string; value?: number | null; feeType?: string }[] | null;
  tier?: { discount_percent?: number | null } | null;
};

// Expandable audit view: shows only what the system actually stored for the
// trip (pricing snapshot + stored price columns), never recomputes the fare.
function CostBreakdown({ b }: { b: B }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const snap = (b.pricing_snapshot ?? null) as unknown as PricingSnapshot | null;
  const egp = lang === "ar" ? "جنيه" : "EGP";
  const kmUnit = lang === "ar" ? "كم" : "km";
  const fmt = (v: number) => String(Math.round(v * 100) / 100);
  const num = (v: unknown): number | null => (v == null || Number.isNaN(Number(v)) ? null : Number(v));

  const rows: { label: string; value: string }[] = [];
  const fareMode = snap?.pricing?.fare_mode ?? b.fare_mode ?? null;
  const base = num(snap?.meterFinal?.base) ?? num(snap?.pricing?.base_price) ?? num(b.meter_base_snapshot);
  const kmRate = num(snap?.meterFinal?.rate) ?? num(snap?.pricing?.km_rate) ?? num(b.km_rate_snapshot);
  const kmUsed = num(snap?.meterFinal?.km) ?? num(b.approved_distance_km) ?? num(b.gps_distance_km);
  const hourlyRate = num(snap?.pricing?.hourly_rate);

  if (fareMode) rows.push({ label: t("cd_mode"), value: fareMode === "per_km" ? t("cd_mode_per_km") : fareMode === "hourly" ? t("cd_mode_hourly") : String(fareMode) });
  if (base != null) rows.push({ label: t("cd_base"), value: `${fmt(base)} ${egp}` });
  if (fareMode !== "hourly" && kmRate != null) rows.push({ label: t("cd_km_rate"), value: `${fmt(kmRate)} ${egp}/${kmUnit}` });
  if (fareMode !== "hourly" && kmUsed != null) rows.push({ label: t("cd_distance"), value: `${fmt(kmUsed)} ${kmUnit}` });
  if (fareMode === "hourly" && hourlyRate != null) rows.push({ label: t("cd_hourly_rate"), value: `${fmt(hourlyRate)} ${egp}` });
  if (fareMode === "hourly" && b.hours != null) rows.push({ label: t("cd_hours"), value: String(b.hours) });
  for (const adj of snap?.policyAdjustments ?? []) {
    if (!adj || adj.value == null) continue;
    const key = adj.type === "doorOpening" ? "cd_fee_door" : adj.type === "emergency" ? "cd_fee_emergency" : adj.type === "airport" ? "cd_fee_airport" : "cd_fee_other";
    const amount = adj.feeType === "percent" ? `${fmt(Number(adj.value))}%` : `${fmt(Number(adj.value))} ${egp}`;
    rows.push({ label: t(key), value: adj.type === "doorOpening" ? `${amount} (${t("cd_fee_door_note")})` : amount });
  }
  const beforeDiscount = num(b.price_before_discount);
  const quoted = num(b.quoted_price);
  const discount = num(b.discount_amount);
  if (beforeDiscount != null && discount != null && discount > 0) {
    rows.push({ label: t("cd_before_discount"), value: `${fmt(beforeDiscount)} ${egp}` });
    const pct = snap?.tier?.discount_percent != null ? ` (${snap.tier.discount_percent}%)` : "";
    rows.push({ label: t("cd_discount"), value: `-${fmt(discount)} ${egp}${pct}` });
  }
  if (quoted != null) rows.push({ label: t("cd_total"), value: `${fmt(quoted)} ${egp}` });
  if (snap?.capturedAt) rows.push({ label: t("cd_captured"), value: formatCairo(snap.capturedAt, lang) });

  return (
    <div className="mt-3">
      <Button size="sm" variant="ghost" onClick={() => setOpen((v) => !v)}>{t("cost_details")}</Button>
      {open && (rows.length > 0 ? (
        <div className="mt-2 rounded-lg border bg-background p-3 text-sm">
          {rows.map((r, i) => (
            <div key={i} className="flex items-center justify-between gap-4 py-0.5">
              <span className="text-muted-foreground">{r.label}</span>
              <span className="font-medium">{r.value}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">{t("cd_no_data")}</p>
      ))}
    </div>
  );
}

function PriceSetter({
  value,
  disabled,
  onSave,
}: {
  value: number | null;
  disabled: boolean;
  onSave: (v: number | null) => void;
}) {
  const { t } = useI18n();
  const [price, setPrice] = useState<string>(value != null ? String(value) : "");
  const parsed = price.trim() === "" ? null : Number(price);
  const valid = parsed === null || (Number.isFinite(parsed) && parsed >= 0);

  return (
    <div className="flex items-center gap-2">
      <input
        dir="ltr"
        inputMode="decimal"
        value={price}
        onChange={(e) => setPrice(e.target.value)}
        placeholder={t("set_price_label")}
        aria-label={t("set_price_label")}
        className={`w-40 rounded-md border bg-background px-3 py-1.5 text-sm ${valid ? "" : "border-destructive"}`}
      />
      <Button size="sm" variant="outline" disabled={disabled || !valid} onClick={() => onSave(parsed)}>
        {t("save_price")}
      </Button>
    </div>
  );
}

function PricingTab({
  data,
  pending,
  onSave,
}: {
  data: AdminData;
  pending: boolean;
  onSave: (v: {
    service: ServiceType;
    vehicleCategoryId: string | null;
    basePrice: number;
    hourlyRate?: number | null;
      fareMode?: "fixed" | "per_km"; kmRate?: number | null;
      kmTiers?: KmFareTier[] | null;
    active?: boolean;
  }) => void;
}) {
  const { t } = useI18n();
  const rows: { service: ServiceType; catId: string | null; catLabel: string }[] = [];
  for (const s of BOOKABLE_SERVICES) {
    for (const c of [{ id: null, label: t("any_vehicle") }, ...data.vehicles.map((v) => ({ id: v.id, label: `${v.name_ar} (${v.code})` }))]) {
      rows.push({ service: s, catId: c.id, catLabel: c.label });
    }
  }
  return (
    <div className="mt-6 space-y-2">
      <p className="mb-4 text-sm text-muted-foreground">{t("pricing_note")}</p>
      {rows.map((r) => {
        const existing = data.pricing.find(
          (p) => p.service === r.service && (p.vehicle_category_id ?? null) === r.catId,
        );
        return (
          <PricingRow
            key={`${r.service}:${r.catId ?? "any"}`}
            service={r.service}
            catId={r.catId}
            serviceLabel={t(`svc_${r.service}` as DictKey)}
            catLabel={r.catLabel}
            existing={existing}
            pending={pending}
            onSave={onSave}
          />
        );
      })}
    </div>
  );
}

function PricingRow({
  service,
  catId,
  serviceLabel,
  catLabel,
  existing,
  pending,
  onSave,
}: {
  service: ServiceType;
  catId: string | null;
  serviceLabel: string;
  catLabel: string;
  existing: P | undefined;
  pending: boolean;
  onSave: (v: {
    service: ServiceType;
    vehicleCategoryId: string | null;
    basePrice: number;
    hourlyRate?: number | null;
      fareMode?: "fixed" | "per_km"; kmRate?: number | null;
      kmTiers?: KmFareTier[] | null;
    active?: boolean;
  }) => void;
}) {
  const { t } = useI18n();
  const [base, setBase] = useState(existing ? String(existing.base_price) : "");
  const [fareMode, setFareMode] = useState<"fixed" | "per_km">(existing?.fare_mode === "per_km" ? "per_km" : "fixed");
  const initialTiers = parseKmFareTiers(existing?.km_tiers) ?? DEFAULT_KM_FARE_TIERS;
  const [firstLimit, setFirstLimit] = useState(String(initialTiers[0]?.upToKm ?? 40));
  const [secondLimit, setSecondLimit] = useState(String(initialTiers[1]?.upToKm ?? 80));
  const [firstRate, setFirstRate] = useState(String(initialTiers[0]?.rate ?? 13));
  const [secondRate, setSecondRate] = useState(String(initialTiers[1]?.rate ?? 11));
  const [lastRate, setLastRate] = useState(String(initialTiers[2]?.rate ?? 9));
  const [rate, setRate] = useState(existing?.hourly_rate != null ? String(existing.hourly_rate) : "");

  const baseNum = fareMode === "per_km" ? 0 : Number(base);
  const kmTiers: KmFareTier[] = [
    { upToKm: Number(firstLimit), rate: Number(firstRate) },
    { upToKm: Number(secondLimit), rate: Number(secondRate) },
    { upToKm: null, rate: Number(lastRate) },
  ];
  const kmNum = Number(firstRate);
  const valid = fareMode === "per_km"
    ? firstLimit.trim() !== "" && secondLimit.trim() !== "" && firstRate.trim() !== "" && secondRate.trim() !== "" && lastRate.trim() !== "" && !!parseKmFareTiers(kmTiers)
    : base.trim() !== "" && Number.isFinite(baseNum) && baseNum >= 0;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
      <div className="min-w-48">
        <p className="text-sm font-semibold">{serviceLabel}</p>
        <p className="text-xs text-muted-foreground">{catLabel}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {fareModeAllowed(service, "per_km")
          ? <select aria-label={t("trip_tariffs")} className="h-10 rounded-md border bg-background px-2" value={fareMode} onChange={(e) => setFareMode(e.target.value === "per_km" ? "per_km" : "fixed")}><option value="fixed">{t("fare_fixed")}</option><option value="per_km">{t("fare_per_km")}</option></select>
          : <span className="rounded-md border bg-muted px-3 py-2 text-sm">{t("fare_fixed")}</span>}
        {fareMode === "per_km" && <div className="grid w-full gap-2 sm:grid-cols-3">
          <input type="number" min="0.01" step="any" className="min-w-36 rounded-md border bg-background px-3 py-1.5 text-sm" aria-label={t("km_tier_first_limit")} placeholder={t("km_tier_first_limit")} value={firstLimit} onChange={(e) => setFirstLimit(e.target.value)} />
          <input type="number" min="0.01" step="any" className="min-w-36 rounded-md border bg-background px-3 py-1.5 text-sm" aria-label={t("km_tier_first_rate")} placeholder={t("km_tier_first_rate")} value={firstRate} onChange={(e) => setFirstRate(e.target.value)} />
          <input type="number" min="0.01" step="any" className="min-w-36 rounded-md border bg-background px-3 py-1.5 text-sm" aria-label={t("km_tier_second_limit")} placeholder={t("km_tier_second_limit")} value={secondLimit} onChange={(e) => setSecondLimit(e.target.value)} />
          <input type="number" min="0.01" step="any" className="min-w-36 rounded-md border bg-background px-3 py-1.5 text-sm" aria-label={t("km_tier_second_rate")} placeholder={t("km_tier_second_rate")} value={secondRate} onChange={(e) => setSecondRate(e.target.value)} />
          <input type="number" min="0.01" step="any" className="min-w-36 rounded-md border bg-background px-3 py-1.5 text-sm" aria-label={t("km_tier_last_rate")} placeholder={t("km_tier_last_rate")} value={lastRate} onChange={(e) => setLastRate(e.target.value)} />
          <p className="self-center text-xs text-muted-foreground">{t("km_tier_help")}</p>
        </div>}
        {fareMode === "fixed" && <input
          dir="ltr"
          inputMode="decimal"
          value={base}
          onChange={(e) => setBase(e.target.value)}
          placeholder={t("base_price")}
          aria-label={`${serviceLabel} — ${t("base_price")}`}
          className="w-32 rounded-md border bg-background px-3 py-1.5 text-sm"
        />}
        <input
          dir="ltr"
          inputMode="decimal"
          value={rate}
          onChange={(e) => setRate(e.target.value)}
          placeholder={t("hourly_rate")}
          aria-label={`${serviceLabel} — ${t("hourly_rate")}`}
          className="w-32 rounded-md border bg-background px-3 py-1.5 text-sm"
        />
        <span className="text-xs text-muted-foreground" dir="ltr">EGP</span>
        <Button
          size="sm"
          variant="gold"
          disabled={pending || !valid}
          onClick={() =>
            onSave({
              service,
              vehicleCategoryId: catId,
              basePrice: baseNum, fareMode, kmRate: fareMode === "per_km" ? kmNum : null, kmTiers: fareMode === "per_km" ? kmTiers : null,
              hourlyRate: rate.trim() === "" ? null : Number(rate),
              active: true,
            })
          }
        >
          {t("save_price")}
        </Button>
      </div>
    </div>
  );
}

function VehiclesTab({
  data,
  pending,
  onSave,
}: {
  data: AdminData;
  pending: boolean;
  onSave: (v: { id?: string; code?: string; nameAr: string; nameEn: string; maxPassengers: number; active?: boolean }) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="mt-6 space-y-4">
      {data.vehicles.map((v) => <VehicleRow key={v.id} v={v} pending={pending} onSave={onSave} />)}
      <NewVehicleForm pending={pending} onSave={onSave} />
    </div>
  );
}

function VehicleRow({
  v,
  pending,
  onSave,
}: {
  v: V;
  pending: boolean;
  onSave: (v: { id?: string; code?: string; nameAr: string; nameEn: string; maxPassengers: number; active?: boolean }) => void;
}) {
  const { t } = useI18n();
  const [nameAr, setNameAr] = useState(v.name_ar);
  const [nameEn, setNameEn] = useState(v.name_en);
  const [max, setMax] = useState(String(v.max_passengers));
  const [active, setActive] = useState(v.active);

  const valid = nameAr.trim().length > 0 && nameEn.trim().length > 0 && Number.isInteger(Number(max)) && Number(max) >= 1 && Number(max) <= 20;
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-40">
          <label className="text-xs text-muted-foreground" htmlFor={`ar-${v.id}`}>{t("name_ar_label")}</label>
          <input id={`ar-${v.id}`} value={nameAr} onChange={(e) => setNameAr(e.target.value)} className="mt-1 w-full rounded-md border bg-background px-3 py-1.5 text-sm" />
        </div>
        <div className="min-w-40">
          <label className="text-xs text-muted-foreground" htmlFor={`en-${v.id}`}>{t("name_en_label")}</label>
          <input id={`en-${v.id}`} dir="ltr" value={nameEn} onChange={(e) => setNameEn(e.target.value)} className="mt-1 w-full rounded-md border bg-background px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label className="text-xs text-muted-foreground" htmlFor={`mx-${v.id}`}>{t("max_passengers")}</label>
          <input id={`mx-${v.id}`} dir="ltr" inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} className="mt-1 w-20 rounded-md border bg-background px-3 py-1.5 text-sm" />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-gold" />
          {active ? t("active") : t("inactive")}
        </label>
        <Button size="sm" variant="gold" disabled={pending || !valid} onClick={() => onSave({ id: v.id, nameAr: nameAr.trim(), nameEn: nameEn.trim(), maxPassengers: Number(max), active })}>
          {t("save")}
        </Button>
        <span className="text-xs text-muted-foreground" dir="ltr">{v.code}</span>
      </div>
    </div>
  );
}

function NewVehicleForm({
  pending,
  onSave,
}: {
  pending: boolean;
  onSave: (v: { id?: string; code?: string; nameAr: string; nameEn: string; maxPassengers: number; active?: boolean }) => void;
}) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [nameEn, setNameEn] = useState("");
  const [max, setMax] = useState("3");

  const valid = code.trim().length >= 2 && nameAr.trim().length > 0 && nameEn.trim().length > 0 && Number.isInteger(Number(max)) && Number(max) >= 1 && Number(max) <= 20;
  return (
    <div className="rounded-xl border border-dashed bg-card p-4">
      <p className="mb-3 text-sm font-semibold">{t("add_vehicle")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="text-xs text-muted-foreground" htmlFor="new-code">{t("vehicle_code")}</label>
          <input id="new-code" dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} className="mt-1 w-32 rounded-md border bg-background px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label className="text-xs text-muted-foreground" htmlFor="new-ar">{t("name_ar_label")}</label>
          <input id="new-ar" value={nameAr} onChange={(e) => setNameAr(e.target.value)} className="mt-1 w-40 rounded-md border bg-background px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label className="text-xs text-muted-foreground" htmlFor="new-en">{t("name_en_label")}</label>
          <input id="new-en" dir="ltr" value={nameEn} onChange={(e) => setNameEn(e.target.value)} className="mt-1 w-40 rounded-md border bg-background px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label className="text-xs text-muted-foreground" htmlFor="new-mx">{t("max_passengers")}</label>
          <input id="new-mx" dir="ltr" inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} className="mt-1 w-20 rounded-md border bg-background px-3 py-1.5 text-sm" />
        </div>
        <Button size="sm" variant="gold" disabled={pending || !valid} onClick={() => onSave({ code: code.trim(), nameAr: nameAr.trim(), nameEn: nameEn.trim(), maxPassengers: Number(max), active: true })}>
          {t("add_vehicle")}
        </Button>
      </div>
    </div>
  );
}
