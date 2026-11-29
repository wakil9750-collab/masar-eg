import { useState } from "react";
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CarFront, Users, Route, Award, Download, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useI18n, type DictKey } from "@/lib/i18n";
import { formatCairo } from "@/lib/booking-rules";
import { operatingData, saveOperating, assignTrip, type OperatingData, type OperatingInput } from "@/lib/operations.functions";
import type { AdminData } from "@/lib/admin.functions";

export const operatingQuery = queryOptions({ queryKey: ["operations"], queryFn: () => operatingData() });
export type OperatingTab = "dashboard" | "fleet" | "loyalty" | "roles" | "audit";
const selectClass = "h-10 w-full rounded-md border bg-background px-3 text-sm";
type Field = { name: string; label: DictKey; type?: "number" | "datetime-local"; required?: boolean; options?: { value: string; label: string }[]; min?: number; max?: number };

export function OperatingPanel({ tab, base }: { tab: OperatingTab; base: AdminData }) {
  const { t } = useI18n();
  const { data } = useSuspenseQuery(operatingQuery);
  const qc = useQueryClient();
  const save = useServerFn(saveOperating);
  const mutation = useMutation({ mutationFn: (values: OperatingInput) => save({ data: values }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["operations"] }); qc.invalidateQueries({ queryKey: ["customer-metrics"] }); toast.success(t("saved")); }, onError: () => toast.error(t("action_error")) });
  const commit = (v: OperatingInput) => mutation.mutate(v);
  if (tab === "dashboard") return <Overview data={data} />;
  if (tab === "fleet") return <Fleet data={data} categories={base.vehicles} pending={mutation.isPending} save={commit} />;
  if (tab === "loyalty") return <Loyalty data={data} pending={mutation.isPending} save={commit} />;
  if (tab === "roles") return <Roles data={data} pending={mutation.isPending} save={commit} />;
  return <Audit data={data} />;
}

function Overview({ data }: { data: OperatingData }) {
  const { t } = useI18n();
  const stats = [
    { label: "trips_total" as DictKey, value: data.bookings.length, icon: Route },
    { label: "completed_trips" as DictKey, value: data.bookings.filter((b) => b.status === "completed").length, icon: Award },
    { label: "customers" as DictKey, value: data.customers.length, icon: Users },
    { label: "active_cars" as DictKey, value: data.fleet.filter((v) => v.active).length, icon: CarFront },
  ];
  return <div className="mt-6">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{stats.map(({ label, value, icon: Icon }) => <div key={label} className="rounded-lg border bg-card p-5"><Icon className="h-5 w-5 text-gold" /><p className="mt-4 text-sm text-muted-foreground">{t(label)}</p><p className="mt-2 text-3xl font-semibold">{value}</p></div>)}</div>
    <div className="mt-8 divide-y border-y">{(["requested", "confirmed", "driver_assigned", "in_progress", "completed", "cancelled"] as const).map((s) => <div key={s} className="flex justify-between py-4"><span>{t(`st_${s}`)}</span><span className="font-semibold tabular-nums">{data.bookings.filter((b) => b.status === s).length}</span></div>)}</div>
  </div>;
}

function RecordForm({ title, fields, values = {}, active = true, pending, submit }: { title: string; fields: Field[]; values?: Record<string, string | number | null>; active?: boolean; pending: boolean; submit: (v: Record<string, string>, active: boolean) => void }) {
  const { t } = useI18n();
  const [enabled, setEnabled] = useState(active);
  return <form className="grid gap-4 rounded-lg border bg-card p-5 md:grid-cols-2" onSubmit={(e) => {
    e.preventDefault();
    const entries = Object.fromEntries(new FormData(e.currentTarget).entries());
    submit(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, String(v)])), enabled);
  }}>
    <h3 className="text-lg font-semibold md:col-span-2">{title}</h3>
    {fields.map((field) => <Label key={field.name} className="grid min-w-0 gap-2"><span>{t(field.label)}</span>{field.options ? <select name={field.name} required={field.required !== false} defaultValue={values[field.name] ?? ""} className={selectClass}><option value="">{t("select_option")}</option>{field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select> : <Input name={field.name} type={field.type ?? "text"} step={field.type === "number" ? "any" : undefined} min={field.min} max={field.max} required={field.required !== false} defaultValue={values[field.name] ?? ""} />}</Label>)}
    <div className="flex items-center justify-between gap-4 md:col-span-2"><Label className="flex items-center gap-2"><Switch checked={enabled} onCheckedChange={setEnabled} />{t(enabled ? "active" : "inactive")}</Label><Button type="submit" variant="gold" disabled={pending}><Save className="h-4 w-4" />{t("save")}</Button></div>
  </form>;
}

function Fleet({ data, categories, pending, save }: { data: OperatingData; categories: AdminData["vehicles"]; pending: boolean; save: (v: OperatingInput) => void }) {
  const { t, lang } = useI18n();
  const driverFields: Field[] = [{ name: "userId", label: "admin_customer", options: data.customers.map((p) => ({ value: p.id, label: p.full_name ?? p.phone ?? p.id })) }, { name: "employeeNumber", label: "employee_number" }, { name: "fullName", label: "full_name" }, { name: "phone", label: "phone", required: false }];
  const vehicleFields: Field[] = [{ name: "plate", label: "plate" }, { name: "make", label: "make" }, { name: "model", label: "model" }, { name: "color", label: "color", required: false }, { name: "categoryId", label: "vehicle", options: categories.map((c) => ({ value: c.id, label: lang === "ar" ? c.name_ar : c.name_en })) }, { name: "driverId", label: "driver", required: false, options: data.drivers.filter((d) => d.active).map((d) => ({ value: d.id, label: d.full_name })) }, { name: "odometerKm", label: "odometer", type: "number", min: 0 }, { name: "notes", label: "notes", required: false }];
  return <div className="mt-6 space-y-6">
    <div className="grid gap-4 lg:grid-cols-2">{data.drivers.map((d) => <RecordForm key={d.id} title={d.full_name} fields={driverFields.filter((f) => f.name !== "userId")} values={{ employeeNumber: d.employee_number, fullName: d.full_name, phone: d.phone }} active={d.active} pending={pending} submit={(v, active) => save({ kind: "driver", id: d.id, userId: d.user_id, employeeNumber: (v["employeeNumber"] ?? ""), fullName: (v["fullName"] ?? ""), phone: (v["phone"] ?? ""), active })} />)}</div>
    <RecordForm title={t("add_driver")} fields={driverFields} pending={pending} submit={(v, active) => save({ kind: "driver", userId: (v["userId"] ?? ""), employeeNumber: (v["employeeNumber"] ?? ""), fullName: (v["fullName"] ?? ""), phone: (v["phone"] ?? ""), active })} />
    <div className="grid gap-4 lg:grid-cols-2">{data.fleet.map((v) => <RecordForm key={v.id} title={v.plate} fields={vehicleFields.filter((f) => f.name !== "odometerKm")} values={{ plate: v.plate, make: v.make, model: v.model, color: v.color, categoryId: v.category_id, driverId: v.driver_id, notes: v.notes }} active={v.active} pending={pending} submit={(f, active) => save({ kind: "vehicle", id: v.id, plate: (f["plate"] ?? ""), make: (f["make"] ?? ""), model: (f["model"] ?? ""), color: (f["color"] ?? ""), categoryId: (f["categoryId"] ?? ""), driverId: (f["driverId"] ?? "") || null, odometerKm: v.odometer_km, notes: (f["notes"] ?? ""), active })} />)}</div>
    <RecordForm title={t("add_car")} fields={vehicleFields} pending={pending} submit={(v, active) => save({ kind: "vehicle", plate: v["plate"] ?? "", make: v["make"] ?? "", model: v["model"] ?? "", color: v["color"] ?? "", categoryId: v["categoryId"] ?? "", driverId: v["driverId"] || null, odometerKm: Number(v["odometerKm"]), notes: v["notes"] ?? "", active })} />
    <h2 className="text-xl font-semibold">{t("assignment")}</h2>
    {data.bookings.filter((b) => b.status === "confirmed").map((b) => <AssignmentForm key={b.id} booking={b} data={data} />)}
    <h2 className="text-xl font-semibold">{t("approve_distance")}</h2>
    {data.bookings.filter((b) => b.status === "completed").map((b) => <div key={b.id}>
      <p className="mb-2 text-sm">{b.reference} · {t("odometer_difference")}: {b.odometer_start_km != null && b.odometer_end_km != null ? b.odometer_end_km - b.odometer_start_km : "—"} {t("km")}</p>
      <RecordForm title={b.reference} fields={[{ name: "kilometres", label: "eligible_km", type: "number", min: 0 }, { name: "reason", label: "reason" }]} values={{ kilometres: b.approved_distance_km }} pending={pending} submit={(v) => save({ kind: "distance", bookingId: b.id, kilometres: Number((v["kilometres"] ?? "")), reason: (v["reason"] ?? "") })} />
    </div>)}
  </div>;
}

function AssignmentForm({ booking, data }: { booking: OperatingData["bookings"][number]; data: OperatingData }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const assign = useServerFn(assignTrip);
  const [driverId, setDriverId] = useState("");
  const m = useMutation({ mutationFn: (vehicleId: string) => assign({ data: { bookingId: booking.id, driverId, vehicleId } }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["operations"] }); qc.invalidateQueries({ queryKey: ["admin"] }); toast.success(t("saved")); }, onError: () => toast.error(t("action_error")) });
  return <form className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); m.mutate(String(new FormData(e.currentTarget).get("vehicle"))); }}>
    <p className="font-mono sm:col-span-3">{booking.reference}</p>
    <select aria-label={t("driver")} required value={driverId} onChange={(e) => setDriverId(e.target.value)} className={selectClass}><option value="">{t("driver")}</option>{data.drivers.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select>
    <select aria-label={t("plate")} name="vehicle" required className={selectClass}><option value="">{t("plate")}</option>{data.fleet.filter((v) => v.active && v.driver_id === driverId).map((v) => <option key={v.id} value={v.id}>{(v["plate"] ?? "")}</option>)}</select>
    <Button variant="gold" disabled={m.isPending}>{t("assignment")}</Button>
  </form>;
}

function Loyalty({ data, pending, save }: { data: OperatingData; pending: boolean; save: (v: OperatingInput) => void }) {
  const { t, lang } = useI18n();
  const fields: Field[] = [{ name: "nameAr", label: "name_ar_label" }, { name: "nameEn", label: "name_en_label" }, { name: "minKm", label: "min_km", type: "number", min: 0 }, { name: "discountPercent", label: "discount_percent", type: "number", min: 0, max: 100 }, { name: "effectiveAt", label: "effective_at", type: "datetime-local" }, { name: "benefitsAr", label: "benefits_ar", required: false }, { name: "benefitsEn", label: "benefits_en", required: false }];
  const submit = (v: Record<string, string>, active: boolean, code: string, id?: string) => save({ kind: "tier", id, code, nameAr: (v["nameAr"] ?? ""), nameEn: (v["nameEn"] ?? ""), minKm: Number((v["minKm"] ?? "")), discountPercent: Number((v["discountPercent"] ?? "")), effectiveAt: new Date((v["effectiveAt"] ?? "")).toISOString(), benefitsAr: (v["benefitsAr"] ?? ""), benefitsEn: (v["benefitsEn"] ?? ""), active });
  return <div className="mt-6 space-y-5">
    {data.tiers.map((tier) => <RecordForm key={tier.id} title={lang === "ar" ? tier.name_ar : tier.name_en} fields={fields} active={tier.active} values={{ nameAr: tier.name_ar, nameEn: tier.name_en, minKm: tier.min_km, discountPercent: tier.discount_percent, effectiveAt: tier.effective_at.slice(0, 16), benefitsAr: tier.benefits_ar, benefitsEn: tier.benefits_en }} pending={pending} submit={(v, active) => submit(v, active, tier.code, tier.id)} />)}
    <RecordForm title={t("add_tier")} fields={[{ name: "code", label: "vehicle_code" }, ...fields]} active={false} pending={pending} submit={(v, active) => submit(v, active, (v["code"] ?? ""))} />
    <h2 className="pt-4 text-xl font-semibold">{t("customers")}</h2>
    {data.customers.map((p) => <div key={p.id} className="flex flex-wrap justify-between gap-3 border-b py-4"><span>{p.full_name ?? p.phone ?? "—"}</span><span>{p.completedTrips} {t("completed_trips")} · {p.kilometres} {t("km")}</span></div>)}
  </div>;
}
function Roles({ data, pending, save }: { data: OperatingData; pending: boolean; save: (v: OperatingInput) => void }) {
  const { t } = useI18n();
  const roles = ["admin", "operations", "finance", "marketing", "fleet_manager", "support", "driver"] as const;
  return <div className="mt-6 space-y-5">
    <RecordForm title={t("grant_role")} fields={[{ name: "userId", label: "admin_customer", options: data.customers.map((p) => ({ value: p.id, label: p.full_name ?? p.phone ?? p.id })) }, { name: "role", label: "ops_roles", options: roles.map((role) => ({ value: role, label: t(`role_${role}`) })) }]} pending={pending} submit={(v, active) => { const role = roles.find((r) => r === (v["role"] ?? "")); if (role) save({ kind: "role", userId: (v["userId"] ?? ""), role, active }); }} />
    {data.roles.map((r) => <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-4"><div><p>{data.customers.find((p) => p.id === r.user_id)?.full_name ?? r.user_id}</p><span className="text-sm text-muted-foreground">{t(`role_${r.role}`)}</span></div><Button variant="outline" disabled={pending} onClick={() => save({ kind: "role", userId: r.user_id, role: r.role, active: false })}>{t("revoke_role")}</Button></div>)}
  </div>;
}
function Audit({ data }: { data: OperatingData }) {
  const { t, lang } = useI18n();
  const exportCsv = () => {
    const csv = ["time,operation,entity,record,actor", ...data.audits.map((a) => [a.created_at, a.operation, a.entity, a.entity_id, a.actor_id].map((v) => `"${String(v ?? "").replaceAll('"', '""')}"`).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "masar-audit.csv"; link.click(); URL.revokeObjectURL(url);
  };
  return <div className="mt-6"><Button variant="outline" onClick={exportCsv}><Download className="h-4 w-4" />{t("export_csv")}</Button><div className="mt-5 divide-y">{data.audits.map((a) => <details key={a.id} className="py-4"><summary className="cursor-pointer text-sm"><span className="font-semibold">{t(`entity_${a.entity}` as DictKey)} · {t(`audit_${a.operation.toLowerCase()}` as DictKey)}</span><span className="ms-3 text-muted-foreground">{formatCairo(a.created_at, lang)}</span><p className="mt-1 break-all text-xs text-muted-foreground">{t("actor")}: {data.customers.find((p) => p.id === a.actor_id)?.full_name ?? a.actor_id ?? "—"}</p></summary><pre dir="ltr" className="mt-3 max-h-64 overflow-auto rounded-md bg-muted p-3 text-xs">{JSON.stringify({ before: a.before_data, after: a.after_data }, null, 2)}</pre></details>)}</div></div>;
}