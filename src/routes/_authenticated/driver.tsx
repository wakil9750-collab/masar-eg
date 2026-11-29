import { createFileRoute, Link, type ErrorComponentProps } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ArrowRight, CarFront, Clock, MapPin, Navigation, Phone, Power, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n, type DictKey } from "@/lib/i18n";
import { formatCairo } from "@/lib/booking-rules";
import { driverData, driverAction, driverShift, captureGps } from "@/lib/operations.functions";
import { CollectionForm, financeQuery } from "@/components/finance-panel";
import { financeAction, type FinanceAction } from "@/lib/finance.functions";
import { GpsTracker } from "@/components/gps-tracker";
import { getCurrentLocation, gpsCapturePoint, locationErrorKey } from "@/lib/geolocation";

const driverQuery = queryOptions({ queryKey: ["driver-data"], queryFn: () => driverData() });
export const Route = createFileRoute("/_authenticated/driver")({
  head: () => ({ meta: [{ title: "رحلات السائق | MASAR" }, { name: "description", content: "رحلات سائق مسار المسندة والسيارة وقراءات العداد." }, { property: "og:title", content: "MASAR Driver" }, { property: "og:description", content: "Assigned MASAR driver trips and vehicle." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(driverQuery), context.queryClient.ensureQueryData(financeQuery)]),
  component: DriverPage,
  errorComponent: DriverError,
});
function DriverError({ error }: ErrorComponentProps) {
  const { t } = useI18n();
  return <main className="flex min-h-screen items-center justify-center bg-navy px-5 text-navy-foreground"><div className="max-w-sm text-center"><h1 className="text-2xl font-bold">{t("driver_app")}</h1><p className="mt-4 opacity-70">{t(error instanceof Error && error.message === "FORBIDDEN" ? "admin_forbidden" : "action_error")}</p><Link to="/" className="mt-6 inline-flex items-center gap-2 text-gold"><ArrowRight className="h-4 w-4" />{t("nav_home")}</Link></div></main>;
}

type Trip = Awaited<ReturnType<typeof driverData>>["trips"][number];

const STAGES = ["assigned", "en_route", "arrived", "riding"] as const;

function DriverPage() {
  const { t } = useI18n();
  const { data } = useSuspenseQuery(driverQuery);
  const { data: finance } = useSuspenseQuery(financeQuery);
  const qc = useQueryClient();
  const shift = useServerFn(driverShift);
  const record = useServerFn(financeAction);
  const collection = useMutation({ mutationFn: (v: FinanceAction) => record({ data: v }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["finance"] }); toast.success(t("saved")); }, onError: () => toast.error(t("action_error")) });
  const m = useMutation({ mutationFn: (active: boolean) => shift({ data: { active } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["driver-data"] }), onError: () => toast.error(t("action_error")) });
  const online = data.driver.shift_active;
  const trips = data.trips.filter((b) => b.status !== "cancelled");
  const activeTrip = trips.find((b) => b.status === "in_progress") ?? trips.find((b) => b.status !== "completed");
  const upcoming = trips.filter((b) => b !== activeTrip && b.status !== "completed");

  return (
    <div className="min-h-screen bg-navy pb-10 text-navy-foreground">
      <header className="sticky top-0 z-40 border-b border-navy-foreground/10 bg-navy/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-lg items-center justify-between px-5 py-4">
          <Link to="/" className="flex items-center gap-2 text-sm opacity-70 transition hover:opacity-100">
            <ArrowRight className="h-4 w-4" />
            <span className="font-display text-lg font-bold tracking-wide">MASAR</span>
          </Link>
          <span className="text-xs opacity-60">{data.driver.employee_number}</span>
        </div>
      </header>

      <main className="mx-auto max-w-lg px-5">
        <section className="mt-6 flex items-center justify-between rounded-2xl border border-navy-foreground/10 bg-navy-foreground/5 p-5">
          <div>
            <h1 className="text-xl font-bold">{data.driver.full_name}</h1>
            <p className={`mt-1 flex items-center gap-1.5 text-sm ${online ? "text-emerald-400" : "opacity-60"}`}>
              <span className={`h-2 w-2 rounded-full ${online ? "bg-emerald-400" : "bg-navy-foreground/40"}`} />
              {t(online ? "driver_online_hint" : "driver_offline_hint")}
            </p>
          </div>
          <button
            onClick={() => m.mutate(!online)}
            disabled={m.isPending}
            className={`flex h-16 w-16 flex-col items-center justify-center rounded-full border-2 transition ${online ? "border-emerald-400 bg-emerald-400/15 text-emerald-400" : "border-gold bg-gold/15 text-gold"}`}
            aria-label={t(online ? "driver_go_offline" : "driver_go_online")}
          >
            <Power className="h-6 w-6" />
            <span className="mt-0.5 text-[10px] font-semibold">{t(online ? "driver_online" : "driver_offline")}</span>
          </button>
        </section>

        {data.fleet.length > 0 && (
          <section className="mt-4 flex items-center gap-3 rounded-2xl border border-navy-foreground/10 bg-navy-foreground/5 px-5 py-4">
            <CarFront className="h-6 w-6 shrink-0 text-gold" />
            {data.fleet.map((v) => (
              <div key={v.id} className="min-w-0 text-sm">
                <p className="truncate font-semibold">{v.make} {v.model} · <span dir="ltr">{v.plate}</span></p>
                <p className="mt-0.5 text-xs opacity-60">{v.color} · {t("odometer")}: {v.odometer_km} {t("km")}</p>
              </div>
            ))}
          </section>
        )}

        {activeTrip ? (
          <section className="mt-6">
            <h2 className="text-sm font-semibold text-gold">{t(activeTrip.status === "in_progress" ? "active_trip" : "upcoming_trips")}</h2>
            <div className="mt-3"><DriverTripCard trip={activeTrip} hero /></div>
          </section>
        ) : (
          <p className="mt-10 rounded-2xl border border-dashed border-navy-foreground/15 py-10 text-center text-sm opacity-60">{t("no_trips")}</p>
        )}

        {upcoming.length > 0 && (
          <section className="mt-6">
            <h2 className="text-sm font-semibold text-gold">{t("upcoming_trips")}</h2>
            <div className="mt-3 space-y-3">{upcoming.map((trip) => <DriverTripCard key={trip.id} trip={trip} />)}</div>
          </section>
        )}

        {finance.invoices.length > 0 && (
          <section className="mt-6">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-gold"><Wallet className="h-4 w-4" />{t("collections")}</h2>
            <div className="mt-3 space-y-3">
              {finance.invoices.map((i) => (
                <div key={i.id} className="rounded-2xl border border-navy-foreground/10 bg-navy-foreground/5 p-4 text-navy-foreground [&_input]:bg-navy-foreground/10 [&_label]:text-navy-foreground">
                  <p className="text-sm font-semibold">{i.number} · {i.total} EGP</p>
                  <div className="mt-3"><CollectionForm invoiceId={i.id} pending={collection.isPending} submit={(v) => collection.mutate(v)} /></div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function DriverTripCard({ trip, hero = false }: { trip: Trip; hero?: boolean }) {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const action = useServerFn(driverAction);
  const capture = useServerFn(captureGps);
  const [odometer, setOdometer] = useState("");
  const [gpsBusy, setGpsBusy] = useState(false);
  const m = useMutation({ mutationFn: async (next: "en_route" | "arrived" | "start" | "complete") => {
    if (next === "complete" && trip.fare_mode === "per_km") {
      try {
        const p = await getCurrentLocation();
        await capture({ data: gpsCapturePoint(trip.id, p) });
      } catch (e) { throw new Error(`LOCATION:${locationErrorKey(e)}`); }
    }
    return action({ data: { bookingId: trip.id, action: next, odometer: odometer.trim() ? Number(odometer) : undefined } });
  }, onSuccess: () => { qc.invalidateQueries({ queryKey: ["driver-data"] }); toast.success(t("saved")); }, onError: (e: Error) => toast.error(t(e.message.startsWith("LOCATION:") ? e.message.slice(9) as DictKey : e.message.includes("GPS_REVIEW_REQUIRED") ? "gps_review" : "action_error") + (e.message.startsWith("LOCATION:") || e.message.includes("GPS_REVIEW_REQUIRED") ? "" : ` (${e.message.replace(/^.*?([A-Z][A-Z_]{4,}).*$/s, "$1").slice(0, 80)})`)) });
  const next = trip.status === "cancelled" || trip.status === "completed" ? null : trip.execution_stage === "assigned" ? "en_route" : trip.execution_stage === "en_route" ? "arrived" : trip.execution_stage === "arrived" ? "start" : trip.execution_stage === "riding" ? "complete" : null;
  const needsOdometer = next === "start" || next === "complete";
  const validOdometer = odometer.trim() !== "" && Number.isFinite(Number(odometer)) && Number(odometer) >= (next === "complete" ? trip.odometer_start_km ?? 0 : 0);
  const stageIndex = STAGES.indexOf(trip.execution_stage as (typeof STAGES)[number]);
  async function gps() {
    setGpsBusy(true);
    try {
      const position = await getCurrentLocation();
      await capture({ data: gpsCapturePoint(trip.id, position) });
      toast.success(t("gps_saved"));
    } catch (e) { toast.error(t(locationErrorKey(e))); } finally { setGpsBusy(false); }
  }

  const card = hero
    ? "rounded-3xl border border-gold/30 bg-navy-foreground/[0.07] p-5 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.6)]"
    : "rounded-2xl border border-navy-foreground/10 bg-navy-foreground/5 p-4";

  return (
    <article className={card}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs opacity-60">{trip.reference}</span>
        <span className="rounded-full bg-gold/15 px-3 py-1 text-xs font-semibold text-gold">{t(`stage_${trip.execution_stage}` as DictKey)}</span>
      </div>

      {hero && stageIndex >= 0 && (
        <div className="mt-4 flex items-center gap-1.5" aria-hidden>
          {STAGES.map((s, i) => (
            <span key={s} className={`h-1.5 flex-1 rounded-full ${i <= stageIndex ? "bg-gold" : "bg-navy-foreground/15"}`} />
          ))}
        </div>
      )}

      <p className="mt-4 flex items-center gap-2 text-sm opacity-80"><Clock className="h-4 w-4 text-gold" />{formatCairo(trip.pickup_at, lang)}</p>

      <div className="mt-4 space-y-0">
        <div className="flex gap-3">
          <div className="flex flex-col items-center pt-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-gold" />
            {trip.dropoff_address && <span className="w-px flex-1 bg-navy-foreground/20" />}
          </div>
          <p className={`${hero ? "text-base" : "text-sm"} pb-4 font-semibold leading-snug`}>{trip.pickup_address}</p>
        </div>
        {trip.dropoff_address && (
          <div className="flex gap-3">
            <div className="flex flex-col items-center pt-1.5"><MapPin className="h-3.5 w-3.5 text-gold" /></div>
            <p className={`${hero ? "text-base" : "text-sm"} leading-snug opacity-80`}>{trip.dropoff_address}</p>
          </div>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between rounded-xl bg-navy-foreground/5 px-4 py-3 text-sm">
        <span className="font-semibold">{trip.passenger_name} · {trip.passengers} {t("passengers")}</span>
        <a href={`tel:${trip.passenger_phone}`} className="flex h-10 w-10 items-center justify-center rounded-full bg-gold text-navy" aria-label={t("call_passenger")}>
          <Phone className="h-4 w-4" />
        </a>
      </div>
      {(trip.flight_number || trip.notes) && (
        <p className="mt-3 text-xs opacity-60">{trip.flight_number && `${t("flight_number")}: ${trip.flight_number}`}{trip.flight_number && trip.notes && " · "}{trip.notes}</p>
      )}

      <div className="mt-3 text-navy-foreground [&_button]:border-navy-foreground/20"><GpsTracker bookingId={trip.id} active={trip.status === "in_progress"} /></div>
      {trip.gps_distance_km != null && <p className="mt-2 text-sm">{t("actual_gps")}: {trip.gps_distance_km} {t("km")}</p>}
      {trip.actual_start_at && <p className="mt-1 text-sm opacity-80">{t("total_time")}: {trip.actual_end_at ? ((new Date(trip.actual_end_at).getTime() - new Date(trip.actual_start_at).getTime()) / 60000).toFixed(1) + " " + t("m") : formatCairo(trip.actual_start_at, lang)}</p>}

      <div className="mt-4 flex gap-2">
        <Button variant="outline" size="sm" asChild className="flex-1 border-navy-foreground/20 bg-transparent text-navy-foreground hover:bg-navy-foreground/10 hover:text-navy-foreground">
          <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(trip.status === "in_progress" ? trip.dropoff_address ?? trip.pickup_address : trip.pickup_address)}`} target="_blank" rel="noreferrer">
            <Navigation className="h-4 w-4" />{t("directions")}
          </a>
        </Button>
        {trip.status === "in_progress" && (
          <Button variant="outline" size="sm" className="flex-1 border-navy-foreground/20 bg-transparent text-navy-foreground hover:bg-navy-foreground/10 hover:text-navy-foreground" disabled={gpsBusy} onClick={gps}>
            <MapPin className="h-4 w-4" />{t("gps_capture")}
          </Button>
        )}
      </div>

      {next && (
        <div className="mt-4 space-y-3">
          {needsOdometer && (
            <Input
              aria-label={t("odometer")}
              placeholder={t("odometer")}
              type="number"
              min={next === "complete" ? trip.odometer_start_km ?? 0 : 0}
              step="any"
              value={odometer}
              onChange={(e) => setOdometer(e.target.value)}
              className="border-navy-foreground/20 bg-navy-foreground/10 text-navy-foreground placeholder:text-navy-foreground/40"
            />
          )}
          <Button
            variant="gold"
            size="lg"
            className={`w-full ${hero ? "h-14 text-lg" : ""}`}
            disabled={m.isPending || (needsOdometer && !validOdometer)}
            onClick={() => m.mutate(next)}
          >
            {t(next === "start" ? "act_in_progress" : next === "complete" ? "act_completed" : `stage_${next}`)}
          </Button>
        </div>
      )}
    </article>
  );
}
