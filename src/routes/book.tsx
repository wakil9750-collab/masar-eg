import { TripTimeline } from "@/components/trip-timeline";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { SERVICE_ICON } from "@/components/service-icons";
import { useI18n, type DictKey } from "@/lib/i18n";
import sedanImg from "@/assets/business-sedan.webp";
import { useUser } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { createBooking } from "@/lib/bookings.functions";
import { quoteTrip } from "@/lib/zones.functions";
import { mapsLookup } from "@/lib/maps.functions";
import { useServerFn } from "@tanstack/react-start";
import { metricsQuery } from "@/lib/customer-metrics";
import { discountedFare } from "@/lib/loyalty-rules";
import { DEFAULT_BOOKING_POLICIES, normalizeBookingPolicies, policyFare } from "@/lib/booking-policy";
import { AddressSearch, RouteMap } from "@/components/address-search";
import { approximateRoadDistanceMeters, estimateRouteFare } from "@/lib/fare-estimate";
import { parseKmFareTiers } from "@/lib/gps-rules";
import {
  BOOKABLE_SERVICES, HOURLY_PACKAGES, cairoLocalToUtc, checkPickupTime, earliestPickup, formatCairo, toCairoParts,
  type ServiceType,
  checkRouteLimits,
} from "@/lib/booking-rules";

const search = z.object({
  service: z.enum(["point_to_point", "airport", "hotel", "hourly", "intercity", "tourism", "scheduled_daily"]).catch("point_to_point"),
  pickup: z.string().optional(),
  dropoff: z.string().optional(),
  date: z.string().optional(),
  time: z.string().optional(),
  pax: z.coerce.number().optional(),
});

export const Route = createFileRoute("/book")({
  validateSearch: search,
  head: () => ({
    meta: [
      { title: "احجز رحلتك | MASAR Booking" },
      { name: "description", content: "أكمل بيانات حجز رحلتك مع مسار." },
      { property: "og:title", content: "Book your ride | MASAR" },
      { property: "og:description", content: "Complete your MASAR chauffeur booking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BookPage,
});

const ERR: Record<string, DictKey> = { LEAD_TIME: "err_lead", PAST: "err_past", EMERGENCY_DISABLED: "err_emergency_disabled", EMERGENCY_LEAD: "err_emergency_lead", OUT_OF_EGYPT: "err_out_of_egypt", TOO_FAR: "err_too_far" };

function BookPage() {
  const s = Route.useSearch();
  const { t, lang } = useI18n();
  const { user } = useUser();
  const create = useServerFn(createBooking);
  const lookupAddress = useServerFn(mapsLookup);
  const urlService = (BOOKABLE_SERVICES.includes(s.service) ? s.service : "point_to_point") as ServiceType;
  const [autoService, setAutoService] = useState<ServiceType | null>(null);
  const service = autoService ?? urlService;
  const Icon = SERVICE_ICON[service];

  const [pickup, setPickup] = useState(s.pickup ?? "");
  const [dropoff, setDropoff] = useState(s.dropoff ?? "");
  const parseCoords = (v: string): [number, number] | null => {
    const m = v.trim().match(/^(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)$/);
    if (!m) return null;
    const lat = Number(m[1]!), lon = Number(m[2]!);
    return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
  };
  const [pickupCoords, setPickupCoords] = useState<[number, number] | null>(() => parseCoords(s.pickup ?? ""));
  const [dropoffCoords, setDropoffCoords] = useState<[number, number] | null>(() => parseCoords(s.dropoff ?? ""));
  const [gate, setGate] = useState("");
  const [date, setDate] = useState(s.date ?? "");
  const [time, setTime] = useState(s.time ?? "");
  const [pax, setPax] = useState(s.pax ?? 1);
  const [hours, setHours] = useState<number>(4);
  const [emergencyRequest, setEmergencyRequest] = useState(false);
  const [flight, setFlight] = useState("");
  const [vehicle, setVehicle] = useState<string>("");
  const [other, setOther] = useState(false);
  const [pName, setPName] = useState("");
  const [pPhone, setPPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const requestId = useMemo(() => crypto.randomUUID(), []);

  useEffect(() => {
    if (!s.date) {
      const p = toCairoParts(new Date(Math.ceil(earliestPickup(service, new Date(Date.now() + 3600_000)).getTime() / 900_000) * 900_000));
      setDate(p.date);
      setTime(p.time);
    }
  }, [service, s.date]);

  useEffect(() => {
    if (!user || other) return;
    supabase.from("profiles").select("full_name, phone").eq("id", user.id).maybeSingle().then(({ data }) => {
      const name = data?.full_name;
      const phone = data?.phone;
      if (name) setPName((v) => v || name);
      if (phone) setPPhone((v) => v || phone);
    });
  }, [user, other]);

  const cats = useQuery({
    queryKey: ["vehicle_categories"],
    queryFn: async () => (await supabase.from("vehicle_categories").select("*").eq("active", true).order("sort_order")).data ?? [],
  });

  const policyQuery = useQuery({ queryKey: ["booking-policy-public"], queryFn: async () => {
    const { data, error } = await supabase.from("booking_policy_settings").select("settings").eq("id", "main").maybeSingle();
    if (error) throw error;
    return data ? normalizeBookingPolicies(data.settings) : DEFAULT_BOOKING_POLICIES;
  } });
  const policies = policyQuery.data ?? DEFAULT_BOOKING_POLICIES;

  const pricing = useQuery({ queryKey: ["booking-pricing", service, vehicle], queryFn: async () => {
    const { data, error } = await supabase.from("service_pricing").select("*").eq("service", service).eq("active", true).order("updated_at", { ascending: false });
    if (error) throw error;
    return data.find((p) => p.vehicle_category_id === (vehicle || null)) ?? data.find((p) => p.vehicle_category_id === null) ?? null;
  } });
  const metrics = useQuery({ ...metricsQuery, enabled: !!user });
  const rule = pricing.data;
  const kmTiers = parseKmFareTiers(rule?.km_tiers);

  // Zone/airport quote: resolved server-side from the selected coordinates.
  const quote = useQuery({
    queryKey: ["trip-quote", pickupCoords?.[0], pickupCoords?.[1], dropoffCoords?.[0], dropoffCoords?.[1], urlService, vehicle],
    enabled: !!user && !!pickupCoords && !!dropoffCoords && urlService !== "hourly",
    staleTime: 60_000,
    queryFn: () => quoteTrip({ data: { pickupLat: pickupCoords![0], pickupLng: pickupCoords![1], dropoffLat: dropoffCoords![0], dropoffLng: dropoffCoords![1], service: urlService, vehicleCategoryId: vehicle || null } }),
  });
  const quoteData = quote.data;
  useEffect(() => {
    if (quoteData?.airport && urlService !== "airport") setAutoService("airport");
    else if (!quoteData?.airport && autoService === "airport" && urlService !== "airport") setAutoService(null);
  }, [quoteData?.airport, urlService, autoService]);

  const discountPct = metrics.data?.currentTier?.discount_percent ?? 0;
  const zoneFare = quoteData?.priced && quoteData.price != null ? discountedFare(quoteData.price, discountPct) : null;
  const calculatedRouteFare = quoteData?.estimatedDistanceKm != null && quoteData.estimatedKmRate != null
    ? estimateRouteFare(quoteData.estimatedBase ?? 0, quoteData.estimatedKmRate, quoteData.estimatedDistanceKm * 1000, discountPct, quoteData.estimatedKmTiers)
    : null;
  const directEstimateDistance = pickupCoords && dropoffCoords ? approximateRoadDistanceMeters(pickupCoords, dropoffCoords) : null;
  const directRouteFare = !calculatedRouteFare && rule?.fare_mode === "per_km" && rule.km_rate != null && directEstimateDistance != null
    ? estimateRouteFare(rule.base_price, rule.km_rate, directEstimateDistance, discountPct, kmTiers)
    : null;
  const routeFare = calculatedRouteFare ?? directRouteFare;
  const routeEstimateApproximate = !!routeFare && (quoteData?.estimateApproximate === true || !!directRouteFare);
  const fare = zoneFare ?? routeFare ?? (rule?.fare_mode === "per_km"
    ? estimateRouteFare(0, rule.km_rate, null, discountPct, kmTiers)
    : rule && (service !== "hourly" || rule.hourly_rate != null)
    ? discountedFare(rule.base_price + (service === "hourly" ? (rule.hourly_rate ?? 0) * hours : 0), discountPct)
    : null);
  const at = cairoLocalToUtc(date, time);
  const customerFare = fare && at
    ? policyFare(fare.gross, discountPct, policies, at, emergencyRequest)
    : fare ? { ...fare, fixed: 0, percent: 0, rules: [] as ReturnType<typeof policyFare>["rules"] } : null;

  const m = useMutation({
    mutationFn: (booking: { pickupAtIso: string; pickupAddress: string; dropoffAddress: string; pickupCoords: [number, number] | null; dropoffCoords: [number, number] | null }) =>
      create({
        data: {
          clientRequestId: requestId, service, isEmergency: emergencyRequest, pickupAddress: booking.pickupAddress, dropoffAddress: booking.dropoffAddress || null, pickupAtIso: booking.pickupAtIso,
          hours: service === "hourly" ? hours : null, flightNumber: flight || null, passengers: pax,
          vehicleCategoryId: vehicle || null, forSomeoneElse: other, passengerName: pName, passengerPhone: pPhone, notes: notes || null,
          pickupLat: booking.pickupCoords?.[0] ?? null, pickupLng: booking.pickupCoords?.[1] ?? null,
          dropoffLat: booking.dropoffCoords?.[0] ?? null, dropoffLng: booking.dropoffCoords?.[1] ?? null,
          airportGateId: gate || null,
        },
      }),
    onError: (e: Error) => {
      const k = ERR[e.message];
      setError(k ? t(k) : e.message === "SAVE_FAILED" ? t("booking_save_failed") : t("action_error"));
    },
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const at = cairoLocalToUtc(date, time);
    if (!at || !pickup.trim() || (service !== "hourly" && !dropoff.trim()) || !pName.trim() || !pPhone.trim()) return setError(t("err_required"));
    if (emergencyRequest && (!policies.emergency.enabled || policies.emergency.feeValue == null)) return setError(t("err_emergency_disabled"));
    let resolvedPickup = pickupCoords;
    let resolvedDropoff = dropoffCoords;
    let resolvedPickupAddress = pickup;
    let resolvedDropoffAddress = dropoff;
    if (rule?.fare_mode === "per_km" && (!resolvedPickup || !resolvedDropoff)) {
      setError(null);
      try {
        const missing: Array<"pickup" | "dropoff"> = [];
        if (!resolvedPickup) missing.push("pickup");
        if (!resolvedDropoff) missing.push("dropoff");
        for (const field of missing) {
          const text = field === "pickup" ? pickup : dropoff;
          const proximity = field === "pickup" ? resolvedDropoff : resolvedPickup;
          const result = await lookupAddress({ data: { text, language: lang, ...(proximity ? { proximity } : {}) } });
          const candidates = result.suggestions;
          // Auto-select only when the provider's actual result clearly names the
          // requested venue. Short or ambiguous terms must remain user-selected.
          const normalized = (v: string) => v.toLocaleLowerCase().replace(/[،,.-]/g, " ").replace(/\s+/g, " ").trim();
          const query = normalized(text);
          const exact = candidates.find((candidate) => {
            const name = normalized(candidate.text);
            return name === query || (query.length >= 12 && (name.includes(query) || query.includes(name)));
          });
          if (!exact) {
            setError(candidates.length ? t("select_places_for_estimate") : t("fare_estimate_unavailable"));
            return;
          }
          const coords: [number, number] = [exact.latitude, exact.longitude];
          if (field === "pickup") { resolvedPickup = coords; resolvedPickupAddress = exact.text; setPickup(exact.text); setPickupCoords(coords); }
          else { resolvedDropoff = coords; resolvedDropoffAddress = exact.text; setDropoff(exact.text); setDropoffCoords(coords); }
        }
      } catch {
        setError(t("fare_estimate_unavailable"));
        return;
      }
    }
    if (rule?.fare_mode === "per_km" && (!resolvedPickup || !resolvedDropoff)) return setError(t("select_places_for_estimate"));
    let submitFare = fare;
    if (rule?.fare_mode === "per_km" && resolvedPickup && resolvedDropoff && (!pickupCoords || !dropoffCoords)) {
      const distance = approximateRoadDistanceMeters(resolvedPickup, resolvedDropoff);
      submitFare = estimateRouteFare(rule.base_price, rule.km_rate, distance, discountPct, kmTiers);
    }
    if (rule?.fare_mode === "per_km" && !submitFare) return setError(t("fare_estimate_unavailable"));
    const routeCheck = checkRouteLimits(resolvedPickup, resolvedDropoff);
    if (!routeCheck.ok) return setError(t(routeCheck.reason === "OUT_OF_EGYPT" ? "err_out_of_egypt" : "err_too_far"));
    const c = checkPickupTime(service, at, new Date(), emergencyRequest, policies.emergency.minimumLeadHours);
    if (!c.ok) return setError(t(c.reason === "lead_time" ? "err_lead" : "err_past"));
    setError(null);
    m.mutate({ pickupAtIso: at.toISOString(), pickupAddress: resolvedPickupAddress, dropoffAddress: resolvedDropoffAddress, pickupCoords: resolvedPickup, dropoffCoords: resolvedDropoff });
  }

  if (m.data) {
    return (
      <div><SiteHeader />
        <main className="mx-auto max-w-xl px-5 py-20 text-center">
          <CheckCircle2 className="mx-auto h-14 w-14 text-gold" />
          <h1 className="mt-6 text-3xl font-bold">{t("request_received")}</h1>
          <p className="mt-3 text-muted-foreground">{t("request_received_sub")}</p>
          {m.data.quoted_price != null ? <dl className="mt-6 space-y-2 text-sm"><Row k={t("gross_price")} v={`${m.data.price_before_discount ?? m.data.quoted_price} EGP`} /><Row k={t("discount")} v={`${m.data.discount_amount ?? 0} EGP`} /><Row k={t("price")} v={`${m.data.quoted_price} EGP`} /></dl> : routeFare && <div className="mt-6 rounded-lg border border-gold bg-accent p-4 text-start text-sm"><p className="font-semibold">{t("estimated_price")}: {(customerFare ?? routeFare).final} EGP</p>{routeEstimateApproximate && <p className="mt-2 text-xs text-muted-foreground">{t("approximate_distance_note")}</p>}<p className="mt-2 text-xs text-muted-foreground">{t("estimated_final_note")}</p></div>}
          <div className="mt-8 rounded-xl border bg-card p-6">
            <p className="text-sm text-muted-foreground">{t("ref")}</p>
            <p className="mt-1 font-mono text-2xl font-bold tracking-wider" dir="ltr">{m.data.reference}</p>
            <span className="mt-3 inline-block rounded-full bg-accent px-3 py-1 text-xs font-semibold">{t(`st_${m.data.status}` as DictKey)}</span>
            <div className="mx-auto mt-4 max-w-md text-start"><TripTimeline status={m.data.status} /></div>
          </div>
          <Button asChild variant="gold" size="xl" className="mt-8"><Link to="/bookings">{t("view_bookings")}</Link></Button>
        </main>
      </div>
    );
  }

  const label = "mb-1.5 block";
  const h = "h-11";

  return (
    <div>
      <SiteHeader />
      <main className="mx-auto grid max-w-6xl gap-10 px-5 py-12 lg:grid-cols-[1fr_360px]">
        <form id="booking-form" onSubmit={submit} className="space-y-10">
          <div className="flex items-center gap-3">
            <Icon className="h-7 w-7 text-gold" />
            <h1 className="text-3xl font-bold">{t(`svc_${service}` as DictKey)}</h1>
          </div>

          <section className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Label className={label}>{service === "hotel" ? `${t("pickup")} / ${t("hotel_name")}` : t("pickup")}</Label><AddressSearch value={pickup} onChange={(v) => { setPickup(v); setPickupCoords(parseCoords(v)); }} onCoords={(la, lo) => setPickupCoords([la, lo])} enabled={!!user} label={t("pickup")} resolveExact coordsSelected={!!pickupCoords} /></div>
            {service !== "hourly" && (
              <div className="sm:col-span-2"><Label className={label}>{t("dropoff")}</Label><AddressSearch value={dropoff} onChange={(v) => { setDropoff(v); setDropoffCoords(parseCoords(v)); }} onCoords={(la, lo) => setDropoffCoords([la, lo])} proximity={pickupCoords} enabled={!!user} label={t("dropoff")} resolveExact coordsSelected={!!dropoffCoords} /></div>
            )}
            {quoteData?.airport && (
              <div className="rounded-lg border border-gold bg-accent px-4 py-3 text-sm sm:col-span-2">
                {t("airport_detected")}: {lang === "ar" ? quoteData.airport.nameAr : quoteData.airport.nameEn}
              </div>
            )}
            {quoteData?.airport && quoteData.gates.length > 0 && (
              <div className="sm:col-span-2"><Label className={label}>{t("airport_gate")}</Label>
                <select className="h-11 w-full rounded-md border bg-background px-3" value={gate} onChange={(e) => setGate(e.target.value)} aria-label={t("airport_gate")}>
                  <option value="">{t("select_gate")}</option>
                  {quoteData.gates.map((g) => <option key={g.id} value={g.id}>{lang === "ar" ? g.nameAr : g.nameEn}</option>)}
                </select>
              </div>
            )}
            {service !== "hourly" && <div className="sm:col-span-2"><RouteMap pickupCoords={pickupCoords} dropoffCoords={dropoffCoords} enabled={!!user} /></div>}
            <div><Label className={label}>{t("date")}</Label><Input type="date" className={h} value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div><Label className={label}>{t("time")}</Label><Input type="time" step={900} className={h} value={time} onChange={(e) => setTime(e.target.value)} /></div>
            {service === "airport" && (
              <div><Label className={label}>{t("flight_number")}</Label><Input dir="ltr" className={h} value={flight} onChange={(e) => setFlight(e.target.value)} /></div>
            )}
            {service === "hourly" && (
              <div><Label className={label}>{t("hours")}</Label>
                <div className="flex gap-2">{HOURLY_PACKAGES.map((n) => (
                  <Button key={n} type="button" variant={hours === n ? "default" : "outline"} className={h} onClick={() => setHours(n)}>{n} {t("h")}</Button>
                ))}</div>
              </div>
            )}
            <div><Label className={label}>{t("passengers")}</Label>
              <Input type="number" min={1} max={20} className={h} value={pax} onChange={(e) => setPax(+e.target.value)} />
            </div>
            {service === "point_to_point" && <div className="sm:col-span-2">
              {!emergencyRequest && <p className="text-xs text-muted-foreground">{t("lead_note")}</p>}
              {policies.emergency.enabled && <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border-2 border-amber-500 bg-amber-50 p-4 text-amber-950 shadow-sm dark:bg-amber-950/30 dark:text-amber-100"><Checkbox checked={emergencyRequest} onCheckedChange={(v) => setEmergencyRequest(!!v)} /><span><strong className="block">{t("emergency_request")}</strong><span className="mt-1 block text-sm">{t("emergency_notice")}</span></span></label>}
            </div>}
          </section>

          <section>
            <h2 className="mb-1 text-xl font-bold">{t("vehicle")}</h2>
            <p className="mb-4 text-xs text-muted-foreground">{t("vehicle_note")}</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {(cats.data ?? []).map((c) => {
                const tooSmall = pax > c.max_passengers;
                return (
                  <button type="button" key={c.id} disabled={tooSmall} onClick={() => setVehicle(c.id)}
                    className={`rounded-lg border p-4 text-start transition disabled:opacity-40 ${vehicle === c.id ? "border-gold bg-accent" : "bg-card hover:border-gold"}`}>
                    {c.code === "business_sedan" && <img src={sedanImg} alt="" width={960} height={640} style={{ width: "100%", height: "auto", marginBottom: "0.75rem", borderRadius: "0.375rem" }} />}
                    <p className="font-semibold">{lang === "ar" ? c.name_ar : c.name_en}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{t("up_to")} {c.max_passengers} {t("pax")}</p>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold">{t("passenger_details")}</h2>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={other} onCheckedChange={(v) => { setOther(!!v); if (v) { setPName(""); setPPhone(""); } }} />
              {t("for_someone_else")}
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><Label className={label}>{t("passenger_name")}</Label><Input className={h} value={pName} onChange={(e) => setPName(e.target.value)} /></div>
              <div><Label className={label}>{t("passenger_phone")}</Label><Input dir="ltr" type="tel" className={h} value={pPhone} onChange={(e) => setPPhone(e.target.value)} /></div>
            </div>
            <div><Label className={label}>{t("notes")}</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          </section>
        </form>

        <aside className="h-fit rounded-xl border bg-card p-6 lg:sticky lg:top-6">
          <h2 className="text-xl font-bold">{t("review")}</h2>
          <dl className="mt-5 space-y-3 text-sm">
            <Row k={t("service")} v={t(`svc_${service}` as DictKey)} />
            <Row k={t("pickup")} v={pickup || "—"} />
            {service !== "hourly" && <Row k={t("dropoff")} v={dropoff || "—"} />}
            <Row k={t("date")} v={at ? formatCairo(at, lang) : "—"} />
            <Row k={t("passengers")} v={String(pax)} />
          </dl>
          <div className="mt-5 border-t pt-5">
            <p className="text-sm font-semibold">{t(zoneFare ? "zone_price" : rule?.fare_mode === "per_km" ? "estimated_price" : "price")}</p>
            {!zoneFare && rule?.fare_mode === "per_km" && <p className="mt-2 text-sm">{t("fare_per_km")}</p>}
            {zoneFare && quoteData && <p className="mt-2 text-xs text-muted-foreground">{[quoteData.airport ? (lang === "ar" ? quoteData.airport.nameAr : quoteData.airport.nameEn) : (quoteData.pickupZone ? (lang === "ar" ? quoteData.pickupZone.nameAr : quoteData.pickupZone.nameEn) : null), quoteData.dropoffZone ? (lang === "ar" ? quoteData.dropoffZone.nameAr : quoteData.dropoffZone.nameEn) : null].filter(Boolean).join(" ← ")}</p>}
            {fare ? <dl className="mt-3 space-y-2 text-sm"><Row k={t("gross_price")} v={`${customerFare?.gross ?? fare.gross} EGP`} />{emergencyRequest && policies.emergency.feeValue != null && <Row k={t("emergency_fee_label")} v={policies.emergency.feeType === "fixed" ? `${policies.emergency.feeValue} EGP` : `${policies.emergency.feeValue}%`} />}{customerFare?.rules.map((r) => <Row key={r.id} k={r.name || t("traffic_fee_label")} v={r.feeType === "fixed" ? `${r.feeValue} EGP` : `${r.feeValue}%`} />)}<Row k={t("discount")} v={`${customerFare?.discount ?? fare.discount} EGP`} /><Row k={t(zoneFare ? "price" : rule?.fare_mode === "per_km" ? "estimated_price" : "price")} v={`${customerFare?.final ?? fare.final} EGP`} /></dl> : quote.isFetching && pickupCoords && dropoffCoords && rule?.fare_mode === "per_km" ? <p className="mt-1 text-xs text-muted-foreground">{t("route_loading")}</p> : rule?.fare_mode === "per_km" && (!pickupCoords || !dropoffCoords) ? <p className="mt-1 text-xs text-muted-foreground">{t("select_places_for_estimate")}</p> : <p className="mt-1 text-xs text-muted-foreground">{t("fare_estimate_unavailable")}</p>}
            {!zoneFare && rule?.fare_mode === "per_km" && <>{routeEstimateApproximate && <p className="mt-3 text-xs text-muted-foreground">{t("approximate_distance_note")}</p>}<p className="mt-3 text-xs text-muted-foreground">{t("estimated_final_note")}</p></>}
            <p className="mt-4 text-sm font-semibold">{t("policies")}</p>
            <p className="mt-1 text-xs text-muted-foreground">{(lang === "ar" ? policies.cancellation.ar : policies.cancellation.en) || t("policies_pending")}</p>
          </div>
          {error && <p className="mt-4 text-sm text-destructive">{error}</p>}
          {user ? (
            <Button type="submit" form="booking-form" variant="gold" size="xl" className="mt-6 w-full" disabled={m.isPending}>
              {m.isPending ? t("sending") : t("submit_request")}
            </Button>
          ) : (
            <Button asChild variant="gold" size="xl" className="mt-6 w-full">
              <Link to="/auth" search={{ redirect: "/book?service=" + service }}>{t("sign_in_to_book")}</Link>
            </Button>
          )}
        </aside>
      </main>
      <SiteFooter />
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-end font-medium">{v}</dd>
    </div>
  );
}
