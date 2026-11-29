import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import sedanImg from "@/assets/business-sedan.webp";
import { useI18n } from "@/lib/i18n";
import { normalizeBookingPolicies } from "@/lib/booking-policy";

// Public price list so visitors see prices before registering.
// Reads the same anon-readable tables the booking page already uses.
export function PublicPrices() {
  const { lang } = useI18n();
  const ar = lang === "ar";
  const q = useQuery({
    queryKey: ["public-price-list"],
    queryFn: async () => {
      const [cats, prices] = await Promise.all([
        supabase.from("vehicle_categories").select("id,code,name_ar,name_en,max_passengers").eq("active", true).order("sort_order"),
        supabase.from("service_pricing").select("service,vehicle_category_id,fare_mode,base_price,km_rate").eq("active", true),
      ]);
      if (cats.error || prices.error) throw cats.error ?? prices.error;
      const pol = await supabase.from("booking_policy_settings").select("settings").eq("id", "main").maybeSingle();
      const door = pol.data ? normalizeBookingPolicies(pol.data.settings).doorOpeningFee : null;
      return { cats: cats.data ?? [], prices: prices.data ?? [], door };
    },
  });
  if (!q.data || q.data.cats.length === 0) return null;
  const { cats, prices, door } = q.data;
  const find = (service: string, catId: string) =>
    prices.find((p) => p.service === service && p.vehicle_category_id === catId) ??
    prices.find((p) => p.service === service && p.vehicle_category_id === null);
  const rows = cats.map((c) => {
    const airport = find("airport", c.id);
    const p2p = find("point_to_point", c.id);
    return {
      id: c.id,
      code: c.code,
      name: ar ? c.name_ar : c.name_en,
      pax: c.max_passengers,
      airport: airport?.fare_mode === "fixed" ? Number(airport.base_price) : null,
      km: p2p?.fare_mode === "per_km" && p2p.km_rate != null ? Number(p2p.km_rate) : null,
    };
  });
  if (!rows.some((r) => r.airport != null || r.km != null)) return null;
  const cur = ar ? "ج.م" : "EGP";
  return (
    <section className="mx-auto max-w-7xl px-5" style={{ paddingTop: "3.5rem" }}>
      <p className="eyebrow">{ar ? "الأسعار" : "Prices"}</p>
      <h2 className="mb-2 mt-2 text-3xl font-bold">{ar ? "أسعارنا بوضوح" : "Clear prices"}</h2>
      <p className="mb-8 text-sm text-muted-foreground">
        {ar ? "الأسعار الظاهرة تقريبية وتتأكد وقت الحجز." : "Prices shown are a guide and are confirmed when you book."}{door ? (ar ? ` يُضاف +${door} ج.م رسوم فتح الباب لكل رحلة.` : ` A ${door} EGP door-opening fee is added to each trip.`) : null}
      </p>
      <div style={{ display: "grid", gap: "1rem", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
        {rows.map((r) => (
          <div key={r.id} className="rounded-xl border bg-card p-6">
            {r.code === "business_sedan" && <img src={sedanImg} alt={r.name} width={960} height={640} style={{ width: "100%", height: "auto", marginBottom: "1rem", borderRadius: "0.5rem" }} />}
            <h3 className="font-display text-xl text-foreground">{r.name}</h3>
            <p className="mt-1 text-xs text-muted-foreground">{ar ? `حتى ${r.pax} ركاب` : `Up to ${r.pax} passengers`}</p>
            <dl className="mt-5 space-y-3 text-sm">
              {r.airport != null && (
                <div className="flex items-baseline justify-between gap-3">
                  <dt>{ar ? "المطار، سعر ثابت يبدأ من" : "Airport transfer, fixed from"}</dt>
                  <dd className="font-semibold text-gold">{r.airport} {cur}</dd>
                </div>
              )}
              {r.km != null && (
                <div className="flex items-baseline justify-between gap-3">
                  <dt>{ar ? "من نقطة إلى نقطة، ابتداءً من" : "Point to point, from"}</dt>
                  <dd className="font-semibold text-gold">{r.km} {cur}{ar ? "/كم" : "/km"}</dd>
                </div>
              )}
            </dl>
          </div>
        ))}
      </div>
      <div className="mt-6">
        <Link to="/book" search={{ service: "airport" }} className="text-sm font-semibold underline">
          {ar ? "احجز الآن" : "Book now"}
        </Link>
      </div>
    </section>
  );
}
