import { useI18n, type DictKey } from "@/lib/i18n";
import { TRIP_STEPS, tripStep } from "@/lib/trip-status";

const GOLD = "#c9a44c";

export function TripTimeline({ status, stage }: { status: string; stage?: string | null }) {
  const { t } = useI18n();
  const step = tripStep(status, stage);
  if (!step) return null;
  const idx = TRIP_STEPS.indexOf(step);
  return (
    <div style={{ marginTop: 16 }} role="group" aria-label={t("trip_status")}>
      <p style={{ margin: "0 0 10px", fontSize: 15, fontWeight: 700 }} aria-live="polite">{t(`tsh_${step}` as DictKey)}</p>
      <div style={{ display: "flex", gap: 4 }} aria-hidden>
        {TRIP_STEPS.map((s, i) => (
          <span key={s} style={{ height: 4, flex: 1, borderRadius: 4, background: i <= idx ? GOLD : "rgba(128,128,128,0.25)" }} />
        ))}
      </div>
      <ol style={{ display: "flex", gap: 4, margin: "6px 0 0", padding: 0, listStyle: "none", fontSize: 11, lineHeight: 1.3 }}>
        {TRIP_STEPS.map((s, i) => (
          <li key={s} aria-current={i === idx ? "step" : undefined} style={{ flex: 1, minWidth: 0, textAlign: "center", fontWeight: i === idx ? 700 : 400, opacity: i <= idx ? 1 : 0.5, whiteSpace: "nowrap" }}>
            <span style={{ display: "block", width: 8, height: 8, borderRadius: 8, margin: "0 auto 3px", background: i === idx ? GOLD : "transparent", boxShadow: i === idx ? "0 0 0 3px rgba(201,164,76,0.3)" : "none" }} />
            {t(`ts_${s}` as DictKey)}
          </li>
        ))}
      </ol>
    </div>
  );
}
