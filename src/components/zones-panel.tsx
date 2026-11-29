import { useState } from "react";
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useI18n, type DictKey } from "@/lib/i18n";
import { zoneData, saveZoneEntity, type ZoneEntityInput } from "@/lib/zones.functions";
import { SERVICES } from "@/lib/booking-rules";

type ZoneDataResult = {
  airports: { id: string; code: string; name_ar: string; name_en: string; latitude: number; longitude: number; radius_m: number; active: boolean }[] | null;
  gates: { id: string; airport_id: string; name_ar: string; name_en: string; active: boolean }[] | null;
  zones: { id: string; name_ar: string; name_en: string; latitude: number; longitude: number; radius_km: number; sort_order: number; active: boolean }[] | null;
  pricing: { id: string; service: string; vehicle_category_id: string | null; airport_id: string | null; from_zone_id: string | null; to_zone_id: string | null; price: number; active: boolean }[] | null;
  categories: { id: string; name_ar: string; name_en: string }[] | null;
};

const zoneQuery = queryOptions({ queryKey: ["zone-data"], queryFn: () => zoneData() as unknown as Promise<ZoneDataResult> });

export function ZonesPanel() {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const raw = useSuspenseQuery(zoneQuery).data;
  const data = { airports: raw.airports ?? [], gates: raw.gates ?? [], zones: raw.zones ?? [], pricing: raw.pricing ?? [], categories: raw.categories ?? [] };
  const save = useServerFn(saveZoneEntity);
  const m = useMutation({
    mutationFn: (v: ZoneEntityInput) => save({ data: v }),
    onSuccess: () => { toast.success(t("saved")); qc.invalidateQueries({ queryKey: ["zone-data"] }); },
    onError: (e: Error) => toast.error(t(e.message === "ZONE_REQUIRED" ? "zone_required" : "action_error")),
  });

  const zoneName = (id: string | null) => { const z = data.zones.find((x) => x.id === id); return z ? (lang === "ar" ? z.name_ar : z.name_en) : "—"; };
  const airportName = (id: string | null) => { const a = data.airports.find((x) => x.id === id); return a ? (lang === "ar" ? a.name_ar : a.name_en) : "—"; };
  const catName = (id: string | null) => { const c = data.categories.find((x) => x.id === id); return c ? (lang === "ar" ? c.name_ar : c.name_en) : t("all_categories"); };

  return (
    <div className="space-y-10">
      <section>
        <h2 className="mb-4 text-xl font-semibold">{t("airports")}</h2>
        {data.airports.map((a) => (
          <form key={a.id} className="grid items-end gap-3 border-b py-3 sm:grid-cols-7" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); m.mutate({ kind: "airport", id: a.id, code: String(f.get("code")), nameAr: String(f.get("ar")), nameEn: String(f.get("en")), latitude: Number(f.get("lat")), longitude: Number(f.get("lng")), radiusM: Number(f.get("rad")), active: a.active }); }}>
            <Label className="grid gap-2">{t("airport_code")}<Input name="code" required defaultValue={a.code} dir="ltr" /></Label>
            <Label className="grid gap-2">{t("name_ar_label")}<Input name="ar" required defaultValue={a.name_ar} /></Label>
            <Label className="grid gap-2">{t("name_en_label")}<Input name="en" required defaultValue={a.name_en} dir="ltr" /></Label>
            <Label className="grid gap-2">{t("latitude")}<Input name="lat" type="number" step="any" required defaultValue={a.latitude} dir="ltr" /></Label>
            <Label className="grid gap-2">{t("longitude")}<Input name="lng" type="number" step="any" required defaultValue={a.longitude} dir="ltr" /></Label>
            <Label className="grid gap-2">{t("radius_m")}<Input name="rad" type="number" min={500} required defaultValue={a.radius_m} dir="ltr" /></Label>
            <div className="flex items-center gap-2"><Switch checked={a.active} aria-label={a.code} onCheckedChange={(active) => m.mutate({ kind: "airport", id: a.id, code: a.code, nameAr: a.name_ar, nameEn: a.name_en, latitude: a.latitude, longitude: a.longitude, radiusM: a.radius_m, active })} /><Button variant="outline" disabled={m.isPending}>{t("save")}</Button></div>
          </form>
        ))}
        <form className="mt-4 grid items-end gap-3 sm:grid-cols-7" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); m.mutate({ kind: "airport", code: String(f.get("code")), nameAr: String(f.get("ar")), nameEn: String(f.get("en")), latitude: Number(f.get("lat")), longitude: Number(f.get("lng")), radiusM: Number(f.get("rad") || 6000), active: true }); e.currentTarget.reset(); }}>
          <Input name="code" required placeholder={t("airport_code")} aria-label={t("airport_code")} dir="ltr" />
          <Input name="ar" required placeholder={t("name_ar_label")} aria-label={t("name_ar_label")} />
          <Input name="en" required placeholder={t("name_en_label")} aria-label={t("name_en_label")} dir="ltr" />
          <Input name="lat" type="number" step="any" required placeholder={t("latitude")} aria-label={t("latitude")} dir="ltr" />
          <Input name="lng" type="number" step="any" required placeholder={t("longitude")} aria-label={t("longitude")} dir="ltr" />
          <Input name="rad" type="number" min={500} placeholder={t("radius_m")} aria-label={t("radius_m")} dir="ltr" />
          <Button variant="gold" disabled={m.isPending}>{t("add_airport")}</Button>
        </form>
      </section>

      <section>
        <h2 className="mb-4 text-xl font-semibold">{t("airport_gates")}</h2>
        {data.gates.map((g) => (
          <form key={g.id} className="grid items-end gap-3 border-b py-3 sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); m.mutate({ kind: "gate", id: g.id, airportId: g.airport_id, nameAr: String(f.get("ar")), nameEn: String(f.get("en")), active: g.active }); }}>
            <p className="self-center text-sm text-muted-foreground">{airportName(g.airport_id)}</p>
            <Label className="grid gap-2">{t("name_ar_label")}<Input name="ar" required defaultValue={g.name_ar} /></Label>
            <Label className="grid gap-2">{t("name_en_label")}<Input name="en" required defaultValue={g.name_en} dir="ltr" /></Label>
            <Label className="flex items-center gap-2"><Switch checked={g.active} aria-label={g.name_en} onCheckedChange={(active) => m.mutate({ kind: "gate", id: g.id, airportId: g.airport_id, nameAr: g.name_ar, nameEn: g.name_en, active })} />{t("active")}</Label>
            <Button variant="outline" disabled={m.isPending}>{t("save")}</Button>
          </form>
        ))}
        <form className="mt-4 grid items-end gap-3 sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); m.mutate({ kind: "gate", airportId: String(f.get("ap")), nameAr: String(f.get("ar")), nameEn: String(f.get("en")), active: true }); e.currentTarget.reset(); }}>
          <select name="ap" required className="h-10 rounded-md border bg-background px-2" aria-label={t("airports")}>{data.airports.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{lang === "ar" ? a.name_ar : a.name_en}</option>)}</select>
          <Input name="ar" required placeholder={t("name_ar_label")} aria-label={t("name_ar_label")} />
          <Input name="en" required placeholder={t("name_en_label")} aria-label={t("name_en_label")} dir="ltr" />
          <span />
          <Button variant="gold" disabled={m.isPending}>{t("add_gate")}</Button>
        </form>
      </section>

      <section>
        <h2 className="mb-4 text-xl font-semibold">{t("zones")}</h2>
        {data.zones.map((z) => (
          <form key={z.id} className="grid items-end gap-3 border-b py-3 sm:grid-cols-7" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); m.mutate({ kind: "zone", id: z.id, nameAr: String(f.get("ar")), nameEn: String(f.get("en")), latitude: Number(f.get("lat")), longitude: Number(f.get("lng")), radiusKm: Number(f.get("rad")), sortOrder: Number(f.get("ord") || 0), active: z.active }); }}>
            <Label className="grid gap-2">{t("name_ar_label")}<Input name="ar" required defaultValue={z.name_ar} /></Label>
            <Label className="grid gap-2">{t("name_en_label")}<Input name="en" required defaultValue={z.name_en} dir="ltr" /></Label>
            <Label className="grid gap-2">{t("latitude")}<Input name="lat" type="number" step="any" required defaultValue={z.latitude} dir="ltr" /></Label>
            <Label className="grid gap-2">{t("longitude")}<Input name="lng" type="number" step="any" required defaultValue={z.longitude} dir="ltr" /></Label>
            <Label className="grid gap-2">{t("radius_km")}<Input name="rad" type="number" min={1} step="any" required defaultValue={z.radius_km} dir="ltr" /></Label>
            <Label className="grid gap-2">{t("sort_order")}<Input name="ord" type="number" min={0} defaultValue={z.sort_order} dir="ltr" /></Label>
            <div className="flex items-center gap-2"><Switch checked={z.active} aria-label={z.name_en} onCheckedChange={(active) => m.mutate({ kind: "zone", id: z.id, nameAr: z.name_ar, nameEn: z.name_en, latitude: z.latitude, longitude: z.longitude, radiusKm: z.radius_km, sortOrder: z.sort_order, active })} /><Button variant="outline" disabled={m.isPending}>{t("save")}</Button></div>
          </form>
        ))}
        <form className="mt-4 grid items-end gap-3 sm:grid-cols-7" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); m.mutate({ kind: "zone", nameAr: String(f.get("ar")), nameEn: String(f.get("en")), latitude: Number(f.get("lat")), longitude: Number(f.get("lng")), radiusKm: Number(f.get("rad") || 15), sortOrder: Number(f.get("ord") || 0), active: true }); e.currentTarget.reset(); }}>
          <Input name="ar" required placeholder={t("name_ar_label")} aria-label={t("name_ar_label")} />
          <Input name="en" required placeholder={t("name_en_label")} aria-label={t("name_en_label")} dir="ltr" />
          <Input name="lat" type="number" step="any" required placeholder={t("latitude")} aria-label={t("latitude")} dir="ltr" />
          <Input name="lng" type="number" step="any" required placeholder={t("longitude")} aria-label={t("longitude")} dir="ltr" />
          <Input name="rad" type="number" min={1} step="any" placeholder={t("radius_km")} aria-label={t("radius_km")} dir="ltr" />
          <Input name="ord" type="number" min={0} placeholder={t("sort_order")} aria-label={t("sort_order")} dir="ltr" />
          <Button variant="gold" disabled={m.isPending}>{t("add_zone")}</Button>
        </form>
      </section>

      <section>
        <h2 className="mb-4 text-xl font-semibold">{t("zone_pricing")}</h2>
        <p className="mb-4 text-xs text-muted-foreground">{t("zone_pricing_note")}</p>
        {data.pricing.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-3 text-sm">
            <p>{t(`svc_${p.service}` as DictKey)} · {p.airport_id ? airportName(p.airport_id) : `${zoneName(p.from_zone_id)} ← ${zoneName(p.to_zone_id)}`} · {catName(p.vehicle_category_id)}</p>
            <div className="flex items-center gap-3">
              <span dir="ltr" className="font-semibold">{p.price} EGP</span>
              <Switch checked={p.active} aria-label={`${p.price}`} onCheckedChange={(active) => m.mutate({ kind: "price", id: p.id, service: p.service as (typeof SERVICES)[number], vehicleCategoryId: p.vehicle_category_id, airportId: p.airport_id, fromZoneId: p.from_zone_id, toZoneId: p.to_zone_id, price: p.price, active })} />
            </div>
          </div>
        ))}
        <ZonePriceForm airports={data.airports ?? []} zones={data.zones ?? []} categories={data.categories ?? []} pending={m.isPending} onSave={(v) => m.mutate(v)} />
      </section>
    </div>
  );
}

function ZonePriceForm({ airports, zones, categories, pending, onSave }: {
  airports: { id: string; name_ar: string; name_en: string; active: boolean }[];
  zones: { id: string; name_ar: string; name_en: string; active: boolean }[];
  categories: { id: string; name_ar: string; name_en: string }[];
  pending: boolean;
  onSave: (v: { kind: "price"; service: (typeof SERVICES)[number]; vehicleCategoryId: string | null; airportId: string | null; fromZoneId: string | null; toZoneId: string | null; price: number; active: boolean }) => void;
}) {
  const { t, lang } = useI18n();
  const [isAirport, setIsAirport] = useState(true);
  const activeZones = zones.filter((z) => z.active);
  return (
    <form className="mt-4 grid items-end gap-3 rounded-xl border bg-card p-4 sm:grid-cols-4" onSubmit={(e) => {
      e.preventDefault(); const f = new FormData(e.currentTarget);
      onSave({
        kind: "price",
        service: String(f.get("svc")) as (typeof SERVICES)[number],
        vehicleCategoryId: String(f.get("cat")) || null,
        airportId: isAirport ? String(f.get("ap")) || null : null,
        fromZoneId: isAirport ? null : String(f.get("from")) || null,
        toZoneId: String(f.get("to")) || null,
        price: Number(f.get("price")), active: true,
      });
      e.currentTarget.reset();
    }}>
      <Label className="grid gap-2">{t("service")}
        <select name="svc" className="h-10 rounded-md border bg-background px-2" aria-label={t("service")}>{SERVICES.map((s) => <option key={s} value={s}>{t(`svc_${s}` as DictKey)}</option>)}</select>
      </Label>
      <Label className="grid gap-2">{t("vehicle")}
        <select name="cat" className="h-10 rounded-md border bg-background px-2" aria-label={t("vehicle")}><option value="">{t("all_categories")}</option>{categories.map((c) => <option key={c.id} value={c.id}>{lang === "ar" ? c.name_ar : c.name_en}</option>)}</select>
      </Label>
      <Label className="flex items-center gap-2"><Switch checked={isAirport} onCheckedChange={setIsAirport} aria-label={t("airport_trip")} />{t("airport_trip")}</Label>
      {isAirport ? (
        <Label className="grid gap-2">{t("airports")}
          <select name="ap" required className="h-10 rounded-md border bg-background px-2" aria-label={t("airports")}>{airports.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{lang === "ar" ? a.name_ar : a.name_en}</option>)}</select>
        </Label>
      ) : (
        <Label className="grid gap-2">{t("from_zone")}
          <select name="from" required className="h-10 rounded-md border bg-background px-2" aria-label={t("from_zone")}>{activeZones.map((z) => <option key={z.id} value={z.id}>{lang === "ar" ? z.name_ar : z.name_en}</option>)}</select>
        </Label>
      )}
      <Label className="grid gap-2">{t("to_zone")}
        <select name="to" required className="h-10 rounded-md border bg-background px-2" aria-label={t("to_zone")}>{activeZones.map((z) => <option key={z.id} value={z.id}>{lang === "ar" ? z.name_ar : z.name_en}</option>)}</select>
      </Label>
      <Label className="grid gap-2">{t("price")}<Input name="price" type="number" min={0} step="any" required aria-label={t("price")} dir="ltr" /></Label>
      <Button variant="gold" disabled={pending}>{t("add_price")}</Button>
    </form>
  );
}
