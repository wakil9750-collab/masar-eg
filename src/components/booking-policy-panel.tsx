import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { BookingPolicies, TrafficRule } from "@/lib/booking-policy";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function BookingPolicyPanel({ policies, pending, onSave }: { policies: BookingPolicies; pending: boolean; onSave: (value: BookingPolicies) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<BookingPolicies>(policies);
  const patchEmergency = (values: Partial<BookingPolicies["emergency"]>) => setDraft((v) => ({ ...v, emergency: { ...v.emergency, ...values } }));
  const patchRule = (id: string, values: Partial<TrafficRule>) => setDraft((v) => ({ ...v, trafficRules: v.trafficRules.map((r) => r.id === id ? { ...r, ...values } : r) }));
  const addRule = () => setDraft((v) => ({ ...v, trafficRules: [...v.trafficRules, { id: crypto.randomUUID(), name: "", enabled: false, days: [0, 1, 2, 3, 4, 5, 6], start: "16:00", end: "19:00", feeType: "percent", feeValue: null }] }));
  const invalidRule = draft.trafficRules.some((r) => r.enabled && (r.feeValue == null || !r.days.length || (r.feeType === "percent" && r.feeValue > 100)));

  return <div className="mt-6 space-y-6">
    <section className="rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">{t("policy_emergency")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("policy_emergency_note")}</p>
      <label className="mt-4 flex items-center gap-2 text-sm"><Checkbox checked={draft.emergency.enabled} onCheckedChange={(v) => patchEmergency({ enabled: !!v })} />{t("policy_emergency_enable")}</label>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <p className="self-end rounded-md border px-3 py-2 text-sm">{t("policy_min_lead")}: 3</p>
        <label className="text-sm">{t("policy_fee_type")}<select className="mt-1 h-10 w-full rounded-md border bg-background px-3" value={draft.emergency.feeType} onChange={(e) => patchEmergency({ feeType: e.target.value === "percent" ? "percent" : "fixed" })}><option value="fixed">{t("policy_fixed_fee")}</option><option value="percent">{t("policy_percent_fee")}</option></select></label>
        <label className="text-sm">{t("policy_emergency_fee")}<Input type="number" min="0" step="any" value={draft.emergency.feeValue ?? ""} onChange={(e) => patchEmergency({ feeValue: e.target.value === "" ? null : Number(e.target.value) })} /></label>
      </div>
      {draft.emergency.enabled && draft.emergency.feeValue == null && <p className="mt-2 text-sm text-destructive">{t("policy_emergency_fee_required")}</p>}
    </section>

    <section className="rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">{t("policy_door_fee")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("policy_door_fee_note")}</p>
      <Input className="mt-3 max-w-xs" type="number" min="0" step="any" value={draft.doorOpeningFee ?? ""} placeholder={t("policy_not_set")} onChange={(e) => setDraft((v) => ({ ...v, doorOpeningFee: e.target.value === "" ? null : Number(e.target.value) }))} />
    </section>

    <section className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">{t("policy_traffic")}</h2><p className="mt-1 text-sm text-muted-foreground">{t("policy_traffic_note")}</p></div><Button type="button" variant="outline" onClick={addRule}>{t("policy_add_window")}</Button></div>
      <div className="mt-4 space-y-4">
        {draft.trafficRules.map((r) => <div key={r.id} className="rounded-lg border p-4">
          <div className="flex flex-wrap items-center gap-3"><label className="flex items-center gap-2 text-sm"><Checkbox checked={r.enabled} onCheckedChange={(v) => patchRule(r.id, { enabled: !!v })} />{t("policy_rule_enabled")}</label><Input className="max-w-xs" value={r.name} placeholder={t("policy_rule_name")} onChange={(e) => patchRule(r.id, { name: e.target.value })} /><Button type="button" variant="ghost" onClick={() => setDraft((v) => ({ ...v, trafficRules: v.trafficRules.filter((x) => x.id !== r.id) }))}>{t("policy_remove")}</Button></div>
          <div className="mt-3 flex flex-wrap gap-3"><label className="text-sm">{t("policy_start")}<Input type="time" value={r.start} onChange={(e) => patchRule(r.id, { start: e.target.value })} /></label><label className="text-sm">{t("policy_end")}<Input type="time" value={r.end} onChange={(e) => patchRule(r.id, { end: e.target.value })} /></label><label className="text-sm">{t("policy_fee_type")}<select className="mt-1 h-10 rounded-md border bg-background px-3" value={r.feeType} onChange={(e) => patchRule(r.id, { feeType: e.target.value === "percent" ? "percent" : "fixed" })}><option value="fixed">{t("policy_fixed_fee")}</option><option value="percent">{t("policy_percent_fee")}</option></select></label><label className="text-sm">{t("policy_fee")}<Input type="number" min="0" step="any" value={r.feeValue ?? ""} onChange={(e) => patchRule(r.id, { feeValue: e.target.value === "" ? null : Number(e.target.value) })} /></label></div>
          <div className="mt-3 flex flex-wrap gap-3">{DAYS.map((day, i) => <label key={day} className="flex items-center gap-1 text-xs"><Checkbox checked={r.days.includes(i)} onCheckedChange={(v) => patchRule(r.id, { days: v ? [...new Set([...r.days, i])].sort() : r.days.filter((d) => d !== i) })} />{t(`policy_day_${day}` as "policy_day_Sun")}</label>)}</div>
        </div>)}
        {draft.trafficRules.length === 0 && <p className="text-sm text-muted-foreground">{t("policy_no_windows")}</p>}
      </div>
    </section>

    <section className="rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">{t("policies")}</h2><p className="mt-1 text-sm text-muted-foreground">{t("policy_cancellation_note")}</p>
      <div className="mt-3 grid gap-3 md:grid-cols-2"><label className="text-sm">{t("policy_arabic")}<Textarea dir="rtl" maxLength={2000} value={draft.cancellation.ar} onChange={(e) => setDraft((v) => ({ ...v, cancellation: { ...v.cancellation, ar: e.target.value } }))} /></label><label className="text-sm">{t("policy_english")}<Textarea dir="ltr" maxLength={2000} value={draft.cancellation.en} onChange={(e) => setDraft((v) => ({ ...v, cancellation: { ...v.cancellation, en: e.target.value } }))} /></label></div>
    </section>

    <section className="rounded-xl border border-gold/60 bg-accent/40 p-5"><h2 className="text-lg font-semibold">{t("policy_visa_title")}</h2><p className="mt-1 text-sm">{t("policy_visa_setup")}</p></section>
    <div className="flex justify-end"><Button variant="gold" disabled={pending || invalidRule || (draft.emergency.enabled && (draft.emergency.feeValue == null || (draft.emergency.feeType === "percent" && draft.emergency.feeValue > 100)))} onClick={() => onSave(draft)}>{pending ? t("loading") : t("save")}</Button></div>
  </div>;
}
