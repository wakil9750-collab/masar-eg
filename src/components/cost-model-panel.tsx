import { useState } from "react";
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { fareModeAllowed } from "@/lib/booking-rules";
import { useI18n, type DictKey } from "@/lib/i18n";
import { calculateCostModel, costDefaults, costKeys, costInputsSchema, type CostInputs } from "@/lib/cost-model";
import { costModelData, saveCostModel, type CostModelAction } from "@/lib/cost-model.functions";
import type { OperatingData } from "@/lib/operations.functions";
export const costModelQuery = queryOptions({ queryKey: ["cost-models"], queryFn: () => costModelData() });
export function CostModelPanel({ operating }: { operating: OperatingData }) {
  const { data } = useSuspenseQuery(costModelQuery); const { t, lang } = useI18n();
  const [selected, setSelected] = useState(""); const [name, setName] = useState(""); const [vehicleId, setVehicleId] = useState("");
  const [inputs, setInputs] = useState<CostInputs>({ ...costDefaults });
  const [copyFilter, setCopyFilter] = useState("");
  const save = useServerFn(saveCostModel); const qc = useQueryClient();
  const m = useMutation({ mutationFn: (v: CostModelAction) => save({ data: v }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["cost-models"] }); qc.invalidateQueries({ queryKey: ["admin"] }); toast.success(t("saved")); }, onError: () => toast.error(t("action_error")) });
  const parsed = costInputsSchema.safeParse(inputs); const result = parsed.success ? calculateCostModel(parsed.data) : null;
  const money = (n: number) => new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-GB", { maximumFractionDigits: 2 }).format(n);
  return <div className="mt-6 space-y-8">
    <section className="space-y-5 border-b pb-8"><h2 className="text-xl font-semibold">{t("cost_estimate")}</h2>
      <div className="grid gap-4 sm:grid-cols-3"><Label className="grid gap-2">{t("cost_model_saved")}<select className="h-11 rounded-md border bg-background px-3" value={selected} onChange={(e) => { const model = data.models.find((v) => v.id === e.target.value); setSelected(e.target.value); setInputs(model?.inputs ?? { ...costDefaults }); setName(model?.name ?? ""); setVehicleId(model?.vehicle_id ?? ""); }}><option value="">{t("workbook_template")}</option>{data.models.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Label><Label className="grid gap-2">{t("cost_model_name")}<Input value={name} onChange={(e) => setName(e.target.value)} /></Label><Label className="grid gap-2">{t("plate")}<select className="h-11 rounded-md border bg-background px-3" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}><option value="">{t("estimate_only")}</option>{operating.fleet.map((v) => <option key={v.id} value={v.id}>{v.plate}</option>)}</select></Label></div>
      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">{costKeys.map((key) => <Label key={key} className="grid gap-2">{t(`input_${key}` as DictKey)}<Input dir="ltr" type="number" min="0" step="any" value={inputs[key]} onChange={(e) => setInputs((v) => ({ ...v, [key]: Number(e.target.value) }))} /></Label>)}</div>
      <Button variant="gold" disabled={m.isPending || !parsed.success || !name.trim()} onClick={() => m.mutate({ kind: "model", ...(selected ? { id: selected } : {}), vehicleId: vehicleId || null, name, inputs })}>{t("save")}</Button>
    </section>
    {result && <><section className="grid grid-cols-2 gap-5 lg:grid-cols-4">{(["cashMonth", "cashDay", "cashKm", "cashHour", "economicMonth", "economicKm", "kmMonth", "billableKmDay"] as const).map((k) => <div key={k} className="border-b py-4"><p className="text-sm text-muted-foreground">{t(`result_${k}` as DictKey)}</p><p className="mt-3 text-2xl font-semibold">{money(result[k])}</p></div>)}</section>
      <section><h2 className="mb-4 text-xl font-semibold">{t("cost_breakdown")}</h2><div className="grid gap-x-8 sm:grid-cols-2">{Object.entries(result.components).map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b py-3"><span>{t(`component_${k}` as DictKey)}</span><span dir="ltr">{money(v)} EGP</span></div>)}<div className="flex justify-between gap-4 border-b py-3"><span>{t("input_carInstalment")}</span><span dir="ltr">{money(inputs.carInstalment)} EGP</span></div></div></section>
      <section><h2 className="mb-4 text-xl font-semibold">{t("break_even")}</h2><div className="overflow-x-auto"><table className="w-full text-start text-sm"><thead><tr>{["commission", "result_cashMonth", "result_cashDay", "break_even_km"].map((k) => <th className="p-3 text-start" key={k}>{t(k as DictKey)}</th>)}</tr></thead><tbody>{result.breakEven.map((b, i) => <tr key={i} className="border-t"><td className="p-3">{["DiDi", "InDrive", "Uber", "Uber"][i]} · {b.percent}%</td><td className="p-3">{money(b.month)}</td><td className="p-3">{money(b.day)}</td><td className="p-3">{money(b.perBillableKm)}</td></tr>)}</tbody></table></div></section></>}
    <section className="border-t pt-6"><h2 className="mb-4 text-xl font-semibold">{t("expense_options")}</h2>{data.options.map((o) => <form key={`${o.id}-${o.name_ar}-${o.name_en}`} className="grid items-end gap-3 border-b py-3 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); m.mutate({ kind: "option", id: o.id, nameAr: String(f.get("ar")), nameEn: String(f.get("en")), active: o.active }); }}><Label className="grid gap-2">{t("name_ar_label")}<Input name="ar" required defaultValue={o.name_ar} /></Label><Label className="grid gap-2">{t("name_en_label")}<Input name="en" required defaultValue={o.name_en} /></Label><Label className="flex items-center gap-2"><Switch checked={o.active} aria-label={lang === "ar" ? o.name_ar : o.name_en} onCheckedChange={(active) => m.mutate({ kind: "option", id: o.id, nameAr: o.name_ar, nameEn: o.name_en, active })} />{t("active")}</Label><Button variant="outline" disabled={m.isPending}>{t("save")}</Button></form>)}<form className="mt-4 grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); m.mutate({ kind: "option", nameAr: String(f.get("ar")), nameEn: String(f.get("en")), active: true }); }}><Input name="ar" required placeholder={t("name_ar_label")} aria-label={t("name_ar_label")} /><Input name="en" required placeholder={t("name_en_label")} aria-label={t("name_en_label")} /><Button variant="outline" disabled={m.isPending}>{t("add_expense_option")}</Button></form></section>
    <section className="border-t pt-6"><h2 className="mb-4 text-xl font-semibold">{t("meter_controls")}</h2><form className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); m.mutate({ kind: "meter", accuracy: Number(f.get("accuracy")), speed: Number(f.get("speed")), gap: Number(f.get("gap")) }); }}>{(["accuracy", "speed", "gap"] as const).map((k) => <Label key={k} className="grid gap-2">{t(`meter_${k}`)}<Input name={k} type="number" min="0.01" step="any" required defaultValue={k === "accuracy" ? data.meter?.max_accuracy_m ?? "" : k === "speed" ? data.meter?.max_speed_kmh ?? "" : data.meter?.max_gap_seconds ?? ""} /></Label>)}<Button variant="gold" disabled={m.isPending}>{t("save")}</Button></form></section>
    <section className="border-t pt-6"><h2 className="mb-4 text-xl font-semibold">{t("trip_tariffs")}</h2><Input aria-label={t("ref")} value={copyFilter} onChange={(e) => setCopyFilter(e.target.value)} placeholder={t("ref")} />{operating.bookings.filter((b) => ["requested", "confirmed", "driver_assigned"].includes(b.status) && b.reference.includes(copyFilter)).map((b) => <TariffForm key={b.id} booking={b} pending={m.isPending} onSave={(v) => m.mutate(v)} />)}</section>
  </div>;
}

function TariffForm({ booking: b, pending, onSave }: { booking: OperatingData["bookings"][number]; pending: boolean; onSave: (v: CostModelAction) => void }) {
  const { t } = useI18n();
  const [mode, setMode] = useState<"fixed" | "per_km">(b.fare_mode === "per_km" ? "per_km" : "fixed");
  return (
    <form className="mt-4 grid gap-3 border-b pb-4 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); onSave({ kind: "tariff", bookingId: b.id, mode, base: mode === "per_km" ? 0 : Number(f.get("base")), rate: mode === "per_km" ? Number(f.get("rate")) : null }); }}>
      <Label className="grid gap-2">{b.reference}{fareModeAllowed(b.service, "per_km") ? <select name="mode" value={mode} onChange={(e) => setMode(e.target.value === "per_km" ? "per_km" : "fixed")} className="h-11 rounded-md border bg-background px-3"><option value="fixed">{t("fare_fixed")}</option><option value="per_km">{t("fare_per_km")}</option></select> : <span className="flex h-11 items-center rounded-md border bg-muted px-3 text-sm">{t("fare_fixed")}</span>}</Label>
      {mode === "fixed" && <Label className="grid gap-2">{t("base_price")}<Input name="base" type="number" min="0" step="any" required defaultValue={b.meter_base_snapshot ?? b.quoted_price ?? ""} /></Label>}
      {mode === "per_km" && <Label className="grid gap-2">{t("km_rate")}<Input name="rate" type="number" min="0.01" step="any" required defaultValue={b.km_rate_snapshot ?? ""} /></Label>}
      <Button variant="outline" className="self-end" disabled={pending}>{t("save_price")}</Button>
    </form>
  );
}