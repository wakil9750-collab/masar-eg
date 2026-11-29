import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n, type DictKey } from "@/lib/i18n";
import { tripAnalysisData, analyzeTripProfitability, type TripAnalysisData } from "@/lib/trip-analysis.functions";
import type { TripStatus } from "@/lib/trip-analysis";

const STATUS_STYLE: Record<TripStatus, string> = {
  profitable: "bg-emerald-100 text-emerald-800",
  break_even: "bg-amber-100 text-amber-800",
  losing: "bg-red-100 text-red-800",
  unpriced: "bg-muted text-muted-foreground",
  no_data: "bg-muted text-muted-foreground",
};

const fmt = (n: number | null) => (n == null ? "—" : n.toLocaleString("en-EG", { maximumFractionDigits: 2 }));

export function TripAnalysisPanel() {
  const { t } = useI18n();
  const [aiResult, setAiResult] = useState<{ analysis: string | null; error: string | null } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["trip-analysis"],
    queryFn: () => tripAnalysisData(),
  });
  const runAi = useServerFn(analyzeTripProfitability);

  const onAnalyze = async () => {
    setAiLoading(true);
    setAiResult(null);
    try {
      const res = await runAi({});
      setAiResult(res);
      if (res.error) toast.error(t(`ai_err_${res.error}` as DictKey));
    } catch {
      setAiResult({ analysis: null, error: "AI_FAILED" });
      toast.error(t("ai_err_AI_FAILED"));
    } finally {
      setAiLoading(false);
    }
  };

  if (isLoading) return <p className="py-12 text-center text-muted-foreground">{t("loading")}</p>;
  if (isError || !data)
    return (
      <div className="py-12 text-center">
        <p className="text-muted-foreground">{t("action_error")}</p>
        <Button variant="outline" className="mt-4" onClick={() => refetch()}>{t("retry")}</Button>
      </div>
    );

  const { totals } = data;

  return (
    <div className="mt-6 space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t("ta_revenue")} value={fmt(totals.revenue)} />
        <Stat label={t("ta_est_cost")} value={fmt(totals.cost)} />
        <Stat label={t("ta_margin")} value={fmt(totals.margin)} tone={totals.margin < 0 ? "text-red-700" : "text-emerald-700"} />
        <Stat label={t("ta_losing_count")} value={String(totals.losing)} tone={totals.losing > 0 ? "text-red-700" : undefined} />
      </div>

      <p className="text-xs text-muted-foreground">
        {t("ta_basis")}: {fmt(data.perKmCost)} {t("ta_per_km")} · {fmt(data.perHourCost)} {t("ta_per_hour")}
        {data.modelName ? ` · ${data.modelName}` : ` · ${t("ta_default_model")}`}
        {" · "}{t("ta_window")}: {data.windowDays} {t("ta_days")}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="gold" disabled={aiLoading || data.trips.length === 0} onClick={onAnalyze}>
          {aiLoading ? t("ta_analyzing") : t("ta_run_ai")}
        </Button>
        {data.trips.length === 0 && <p className="text-sm text-muted-foreground">{t("ta_no_trips")}</p>}
      </div>

      {aiResult?.analysis && (
        <div className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold">{t("ta_ai_title")}</h3>
          <div className="mt-3 whitespace-pre-wrap text-sm leading-7">{aiResult.analysis}</div>
        </div>
      )}
      {aiResult?.error && !aiResult.analysis && (
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{t(`ai_err_${aiResult.error}` as DictKey)}</p>
      )}

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b bg-muted/50 text-start">
              <Th>{t("reference")}</Th>
              <Th>{t("service")}</Th>
              <Th>{t("ta_distance")}</Th>
              <Th>{t("ta_hours")}</Th>
              <Th>{t("ta_revenue")}</Th>
              <Th>{t("ta_est_cost")}</Th>
              <Th>{t("ta_margin")}</Th>
              <Th>{t("ta_status")}</Th>
            </tr>
          </thead>
          <tbody>
            {data.trips.map((trip) => (
              <tr key={trip.id} className="border-b last:border-0">
                <Td><span dir="ltr" className="font-mono text-xs">{trip.reference}</span></Td>
                <Td>{t(`svc_${trip.service}` as DictKey)}</Td>
                <Td>{trip.distanceKm == null ? "—" : `${fmt(trip.distanceKm)} ${t("km")}`}</Td>
                <Td>{trip.hours == null ? "—" : fmt(trip.hours)}</Td>
                <Td>{fmt(trip.revenue)}</Td>
                <Td>{fmt(trip.estimatedCost)}</Td>
                <Td>
                  <span className={trip.margin != null && trip.margin < 0 ? "font-semibold text-red-700" : ""}>{fmt(trip.margin)}</span>
                </Td>
                <Td>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[trip.status]}`}>
                    {t(`ta_st_${trip.status}` as DictKey)}
                  </span>
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string | undefined }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${tone ?? ""}`} dir="ltr">{value}</p>
    </div>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return <th className="px-3 py-2 text-start text-xs font-semibold text-muted-foreground">{children}</th>;
}
function Td({ children }: { children: React.ReactNode }) {
  return <td className="px-3 py-2.5">{children}</td>;
}
