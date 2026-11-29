import { useNavigate } from "@tanstack/react-router";
import { ArrowUpDown, Calendar, Clock, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { cairoLocalToUtc, checkPickupTime, earliestPickup, formatCairo, toCairoParts } from "@/lib/booking-rules";
import { AddressSearch } from "@/components/address-search";
import { useUser } from "@/lib/auth";

const SEARCH_TABS = ["point_to_point", "airport", "hourly"] as const;

export function SearchForm() {
  const { t, lang } = useI18n();
  const { user } = useUser();
  const navigate = useNavigate();
  const [service, setService] = useState<(typeof SEARCH_TABS)[number]>("point_to_point");
  const [pickup, setPickup] = useState("");
  const [dropoff, setDropoff] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [pax, setPax] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [earliest, setEarliest] = useState<Date | null>(null);

  useEffect(() => {
    const e = earliestPickup(service, new Date());
    setEarliest(e);
    const p = toCairoParts(new Date(Math.ceil(e.getTime() / 900_000) * 900_000));
    setDate(p.date);
    setTime(p.time);
  }, [service]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!pickup.trim() || (service !== "hourly" && !dropoff.trim()) || !date || !time) return setError(t("err_required"));
    const at = cairoLocalToUtc(date, time);
    if (!at) return setError(t("err_required"));
    const c = checkPickupTime(service, at, new Date());
    if (!c.ok) return setError(t("err_lead"));
    setError(null);
    navigate({ to: "/book", search: { service, pickup, dropoff, date, time, pax } });
  }

  const field = "flex items-center gap-3 rounded-md border bg-card px-3 h-12 focus-within:ring-2 focus-within:ring-ring";
  const input = "w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground";

  return (
    <form onSubmit={submit} className="rounded-2xl bg-card p-4 text-foreground shadow-panel sm:p-6">
      <div className="mx-auto mb-5 flex w-fit rounded-full border bg-secondary p-1" role="tablist" aria-label={t("nav_services")}>
        {SEARCH_TABS.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={service === s}
            onClick={() => setService(s)}
            className={`rounded-full px-5 py-2 text-sm font-semibold transition-colors ${service === s ? "bg-navy text-navy-foreground shadow" : "text-muted-foreground hover:text-foreground"}`}
          >
            {t(`svc_${s}`)}
          </button>
        ))}
      </div>
      <div className={`grid gap-3 ${service === "hourly" ? "" : "lg:grid-cols-[1fr_auto_1fr]"}`}>
        <div><p className="mb-1 text-xs">{t("pickup")}</p><AddressSearch value={pickup} onChange={setPickup} enabled={!!user} label={t("pickup")} /></div>
        {service !== "hourly" && (
          <>
            <button
              type="button"
              onClick={() => { setPickup(dropoff); setDropoff(pickup); }}
              className="mx-auto flex h-10 w-10 items-center justify-center self-center rounded-full border bg-secondary hover:bg-accent lg:rotate-90"
              aria-label={t("swap")}
              title={t("swap")}
            >
              <ArrowUpDown className="h-4 w-4" />
            </button>
            <div><p className="mb-1 text-xs">{t("dropoff")}</p><AddressSearch value={dropoff} onChange={setDropoff} enabled={!!user} label={t("dropoff")} /></div>
          </>
        )}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-[1fr_1fr_1fr_auto]">
        <label className={field}>
          <Calendar className="h-4 w-4 shrink-0 text-gold" />
          <input type="date" className={input} value={date} min={earliest ? toCairoParts(earliest).date : undefined} onChange={(e) => setDate(e.target.value)} aria-label={t("date")} />
        </label>
        <label className={field}>
          <Clock className="h-4 w-4 shrink-0 text-gold" />
          <input type="time" step={900} className={input} value={time} onChange={(e) => setTime(e.target.value)} aria-label={t("time")} />
        </label>
        <label className={field}>
          <Users className="h-4 w-4 shrink-0 text-gold" />
          <select className={input} value={pax} onChange={(e) => setPax(+e.target.value)} aria-label={t("passengers")}>
            {Array.from({ length: 7 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>{n} {t("pax")}</option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="gold" size="xl" className="sm:col-span-3 lg:col-span-1">{t("search")}</Button>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{t("lead_note")}</span>
        {earliest && <span className="text-muted-foreground">{t("earliest")} <b className="text-foreground">{formatCairo(earliest, lang)}</b></span>}
      </div>
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
    </form>
  );
}
