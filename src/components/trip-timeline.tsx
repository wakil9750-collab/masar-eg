import { useI18n, type DictKey } from "@/lib/i18n";
import { TRIP_STEPS, tripStep } from "@/lib/trip-status";

export function TripTimeline({ status, stage }: { status: string; stage?: string | null }) {
  const { t } = useI18n();
  const step = tripStep(status, stage);
  if (!step) return null;
  const idx = TRIP_STEPS.indexOf(step);
  return (
    <div style={{ marginTop: 16 }} role="group" aria-label={t("trip_status")}>
      <div style={{ display: "flex", gap: 4 }} aria-hidden>
        {TRIP_STEPS.map((s, i) => (
          <span key={s} style={{ height: 4, flex: 1, borderRadius: 4, background: i <= idx ? "#c9a44c" : "rgba(128,128,128,0.25)" }} />
        ))}
      </div>
      <ol style={{ display: "flex", justifyContent: "space-between", gap: 2, margin: "8px 0 0", padding: 0, listStyle: "none", fontSize: 10 }}>
        {TRIP_STEPS.map((s, i) => (
          <li key={s} aria-current={i === idx ? "step" : undefined} style={{ flex: 1, textAlign: "center", fontWeight: i === idx ? 700 : 400, opacity: i <= idx ? 1 : 0.5 }}>
            {t(`ts_${s}` as DictKey)}
          </li>
        ))}
      </ol>
    </div>
  );
}
