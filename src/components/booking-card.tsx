import { useEffect, useState } from "react";
import { MapPin, Navigation, PlayCircle } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useI18n, type DictKey } from "@/lib/i18n";
import { formatCairo } from "@/lib/booking-rules";
import { confirmTripStart } from "@/lib/bookings.functions";
import { quoteTrip } from "@/lib/zones.functions";
import { metricsQuery } from "@/lib/customer-metrics";
import { approximateRoadDistanceMeters, estimateRouteFare } from "@/lib/fare-estimate";
import { kmFareTiersFromSnapshot } from "@/lib/gps-rules";
import { supabase } from "@/integrations/supabase/client";
import { TripTimeline } from "@/components/trip-timeline";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import type { MyBooking } from "@/lib/my-bookings";

const TONE: Record<string, string> = {
  requested: "bg-accent text-accent-foreground",
  confirmed: "bg-secondary text-secondary-foreground",
  driver_assigned: "bg-navy text-navy-foreground",
  in_progress: "bg-gold text-gold-foreground",
  completed: "bg-success/15 text-success",
  cancelled: "bg-destructive/10 text-destructive",
};

export function BookingCard({ b }: { b: MyBooking }) {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const quote = useServerFn(quoteTrip);
  const [now, setNow] = useState(() => Date.now());
  const needsEstimate = b.quoted_price == null && b.fare_mode === "per_km" && b.pickup_lat != null && b.pickup_lng != null && b.dropoff_lat != null && b.dropoff_lng != null;
  const routeQuote = useQuery({
    queryKey: ["booking-route-estimate", b.id],
    enabled: needsEstimate,
    staleTime: 5 * 60_000,
    queryFn: () => quote({ data: { pickupLat: b.pickup_lat!, pickupLng: b.pickup_lng!, dropoffLat: b.dropoff_lat!, dropoffLng: b.dropoff_lng!, service: b.service, vehicleCategoryId: b.vehicle_category_id } }),
  });
  const metrics = useQuery({ ...metricsQuery, enabled: needsEstimate });
  const snapshotTiers = kmFareTiersFromSnapshot(b.pricing_snapshot);
  const estimateRate = b.km_rate_snapshot ?? routeQuote.data?.estimatedKmRate ?? null;
  const estimateBase = b.meter_base_snapshot ?? routeQuote.data?.estimatedBase ?? 0;
  const routedEstimate = routeQuote.data?.estimatedDistanceKm != null && routeQuote.data.estimatedKmRate != null
    ? estimateRouteFare(estimateBase, estimateRate, routeQuote.data.estimatedDistanceKm * 1000, metrics.data?.currentTier?.discount_percent ?? 0, snapshotTiers)
    : null;
  const directDistance = b.pickup_lat != null && b.pickup_lng != null && b.dropoff_lat != null && b.dropoff_lng != null
    ? approximateRoadDistanceMeters([b.pickup_lat, b.pickup_lng], [b.dropoff_lat, b.dropoff_lng])
    : null;
  const estimate = routedEstimate ?? (directDistance != null && b.km_rate_snapshot != null
    ? estimateRouteFare(estimateBase, estimateRate, directDistance, metrics.data?.currentTier?.discount_percent ?? 0, snapshotTiers)
    : null);
  const estimateApproximate = !!estimate && (!!routeQuote.data?.estimateApproximate || !routedEstimate);

  // Live updates: refresh this booking when it changes (driver start/complete, GPS distance).
  useEffect(() => {
    const channel = supabase
      .channel(`booking-${b.id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "bookings", filter: `id=eq.${b.id}` }, () => {
        qc.invalidateQueries({ queryKey: ["my-bookings"] });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [b.id, qc]);

  // Tick every 30s while the trip is live so elapsed time stays fresh.
  useEffect(() => {
    if (b.status !== "in_progress") return;
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [b.status]);

  const confirm = useMutation({
    mutationFn: () => confirmTripStart({ data: { bookingId: b.id } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["my-bookings"] });
      toast.success(t("trip_started_confirmed"));
    },
    onError: () => toast.error(t("save_failed")),
  });

  const live = b.status === "in_progress" && b.actual_start_at;
  const elapsedMin = live ? Math.max(0, (now - new Date(b.actual_start_at!).getTime()) / 60000) : null;

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">{t(`svc_${b.service}` as DictKey)} · <span dir="ltr" className="font-mono">{b.reference}</span></p>
          <p className="mt-1 font-semibold">{formatCairo(b.pickup_at, lang)}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${TONE[b.status]}`}>{t(`st_${b.status}` as DictKey)}</span>
      </div>
      <TripTimeline status={b.status} stage={(b as { execution_stage?: string | null }).execution_stage} />
      <div className="mt-4 space-y-2 text-sm">
        {b.assignment && <p>{b.assignment.driverName} · {b.assignment.make} {b.assignment.model} · {b.assignment.plate}{b.assignment.driverPhone && <> · <a dir="ltr" href={`tel:${b.assignment.driverPhone}`}>{b.assignment.driverPhone}</a></>}</p>}
        <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-gold" />{b.pickup_address}</p>
        {b.dropoff_address && <p className="flex items-center gap-2"><Navigation className="h-4 w-4 text-gold" />{b.dropoff_address}</p>}
        {b.fare_mode === "per_km" && <p>{t("fare_per_km")}</p>}
        {b.gps_distance_km != null && <p>{t("actual_gps")}: {b.gps_distance_km} {t("km")}{b.gps_review_required && <> · {t("gps_review")}</>}</p>}
        {b.actual_start_at && b.actual_end_at && <p>{t("total_time")}: {Math.max(0, (new Date(b.actual_end_at).getTime() - new Date(b.actual_start_at).getTime()) / 60000).toFixed(1)} {t("m")}</p>}
      </div>

      {live && (
        <div className="mt-4 rounded-lg border border-gold/40 bg-accent/50 p-4">
          <p className="text-sm font-semibold">{t("trip_live_details")}</p>
          <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">{t("elapsed_time")}</dt>
              <dd className="font-semibold">{elapsedMin!.toFixed(0)} {t("m")}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t("distance_so_far")}</dt>
              <dd className="font-semibold">{b.gps_distance_km != null ? `${b.gps_distance_km} ${t("km")}` : "—"}</dd>
            </div>
          </dl>
          {!b.customer_confirmed_start_at && (
            <Button variant="gold" size="sm" className="mt-3" disabled={confirm.isPending} onClick={() => confirm.mutate()}>
              <PlayCircle className="h-4 w-4" />
              {t("confirm_trip_start")}
            </Button>
          )}
          {b.customer_confirmed_start_at && <p className="mt-3 text-xs text-success">{t("trip_started_confirmed")} · {formatCairo(b.customer_confirmed_start_at, lang)}</p>}
        </div>
      )}

      <div className="mt-4 flex flex-wrap justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
        <span>{b.quoted_price != null ? `${t("price")}: ${b.quoted_price} EGP` : estimate ? `${t("estimated_price")}: ${estimate.final} EGP` : t("price_pending")}</span>
        {(b.status === "requested" || b.status === "confirmed") && <span>{t("driver_pending")}</span>}
      </div>
      {estimate && <div className="mt-2 space-y-1 text-xs text-muted-foreground">{estimateApproximate && <p>{t("approximate_distance_note")}</p>}<p>{t("estimated_final_note")}</p></div>}
    </div>
  );
}
