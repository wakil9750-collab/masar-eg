import { useRef, useState } from "react";
import { Link, useRouter } from "@tanstack/react-router";
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUp, ArrowDown, Eye, Save, Undo2, Send, Upload, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useI18n, dictionaryKeys, dict } from "@/lib/i18n";
import { useWebsite } from "@/lib/website-context";
import { websiteSchema, themeStyleSchema, type WebsiteSettings } from "@/lib/website-schema";
import { createThemePackage, readThemePackage } from "@/lib/theme-package";
import { websiteAdminData, saveWebsite } from "@/lib/website.functions";
import { formatCairo } from "@/lib/booking-rules";
import { supabase } from "@/integrations/supabase/client";
export const websiteAdminQuery = queryOptions({ queryKey: ["website-admin"], queryFn: () => websiteAdminData() });
export function WebsiteBuilder() {
  const { data } = useSuspenseQuery(websiteAdminQuery);
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const router = useRouter();
  const { setPreview } = useWebsite();
  const [draft, setDraft] = useState(data.draft);
  const [themeName, setThemeName] = useState("");
  const themeFile = useRef<HTMLInputElement>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const save = useServerFn(saveWebsite);
  const m = useMutation({ mutationFn: (publish: boolean) => save({ data: { settings: websiteSchema.parse(draft), publish } }), onSuccess: (_, publish) => { qc.invalidateQueries({ queryKey: ["website-admin"] }); if (publish) { setPreview(null); router.invalidate(); } toast.success(t("saved")); }, onError: () => toast.error(t("action_error")) });
  const patch = <K extends keyof WebsiteSettings>(key: K, value: WebsiteSettings[K]) => setDraft((v) => ({ ...v, [key]: value }));
  async function importTheme(file?: File) {
    if (!file) return;
    try {
      const theme = await readThemePackage(file);
      const next = websiteSchema.parse({ ...draft, ...theme.settings });
      setDraft(next);
      setThemeName(theme.name);
      setPreview(next);
      toast.success(`${t("theme_loaded")}: ${theme.name}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "THEME_INVALID_MANIFEST";
      toast.error(t("theme_invalid"));
      console.error("Theme package rejected", message);
    } finally {
      if (themeFile.current) themeFile.current.value = "";
    }
  }
  function exportTheme() {
    const blob = createThemePackage({ format: "masar-theme", version: 1, name: themeName || "MASAR Theme", settings: themeStyleSchema.parse(draft) });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(themeName || "masar-theme").toLowerCase().replace(/[^a-z0-9-]+/g, "-")}.zip`;
    link.click();
    URL.revokeObjectURL(url);
  }
  async function uploadImage(file: File | undefined, key: "logoUrl" | "heroUrl") {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      toast.error(t("media_upload_invalid"));
      return;
    }
    const path = `${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "-")}`;
    const { error } = await supabase.storage.from("site-media").upload(path, file, { contentType: file.type, upsert: false });
    if (error) {
      toast.error(t("media_upload_failed"));
      console.error("Site image upload failed", error.message);
      return;
    }
    const url = supabase.storage.from("site-media").getPublicUrl(path).data.publicUrl;
    const next = { ...draft, [key]: url };
    setDraft(next);
    setPreview(next);
    toast.success(t("media_uploaded"));
  }
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState("general");
  const pageCopy: Record<string, (key: string) => boolean> = {
    general: (key) => ["brand", "nav_home", "nav_services", "nav_bookings", "nav_account", "nav_help", "sign_in", "sign_out"].includes(key),
    home: (key) => key.startsWith("hero_") || ["more_services", "services_title", "search", "book_now", "coming_soon"].includes(key),
    services: (key) => key.startsWith("svc_") || key.startsWith("svcd_"),
    booking: (key) => ["pickup", "dropoff", "date", "time", "passengers", "swap", "search", "lead_note", "err_lead", "err_past", "err_required", "earliest", "flight_number", "hotel_name", "hours", "vehicle", "vehicle_note", "up_to", "pax", "passenger_details", "for_someone_else", "passenger_name", "passenger_phone", "notes", "review", "price", "price_pending", "policies", "policies_pending", "submit_request", "sending", "sign_in_to_book", "booking_save_failed"].includes(key),
    bookings: (key) => key.startsWith("st_") || key.startsWith("tab_") || ["request_received", "request_received_sub", "ref", "view_bookings", "empty", "new_booking", "driver_pending", "contact_support"].includes(key),
    account: (key) => key.startsWith("loyalty") || ["completed_trips", "total_time", "upcoming", "recent_completed", "invoices", "invoices_empty", "profile", "full_name", "phone", "email", "password", "save", "saved", "save_failed"].includes(key),
    help: (key) => ["help_title", "help_sub", "details", "back", "contact_support"].includes(key),
  };
  const copyKeys = dictionaryKeys.filter((k) => pageCopy[page]?.(k) && (!filter || dict[k].ar.includes(filter) || dict[k].en.toLowerCase().includes(filter.toLowerCase())));
  function move(index: number, next: number) {
    if (next < 0 || next >= draft.serviceOrder.length) return;
    const order = [...draft.serviceOrder]; const value = order[index];
    if (!value) return; order.splice(index, 1); order.splice(next, 0, value); patch("serviceOrder", order);
  }
  return <div className="mt-6 space-y-8">
    <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={m.isPending} onClick={() => m.mutate(false)}><Save className="h-4 w-4" />{t("save_draft")}</Button><Button variant="outline" onClick={() => setPreview(draft)} asChild><Link to="/"><Eye className="h-4 w-4" />{t("preview_changes")}</Link></Button><Button variant="gold" disabled={m.isPending} onClick={() => m.mutate(true)}><Send className="h-4 w-4" />{t("publish_changes")}</Button><Button variant="ghost" onClick={() => { setDraft(data.published); setPreview(null); }}><Undo2 className="h-4 w-4" />{t("discard_changes")}</Button></div>
    <Tabs value={page} onValueChange={(value) => { setPage(value); setFilter(""); }}>
      <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl p-1">
        {([["general", "ops_website"], ["home", "nav_home"], ["services", "nav_services"], ["booking", "book_now"], ["bookings", "nav_bookings"], ["account", "nav_account"], ["help", "nav_help"]] as const).map(([value, label]) => <TabsTrigger key={value} value={value}>{t(label)}</TabsTrigger>)}
      </TabsList>
    </Tabs>
    {page === "general" && <>
    <section className="space-y-3 rounded-xl border p-4">
      <h2 className="font-semibold">{t("theme_packages")}</h2>
      <p className="text-sm text-muted-foreground">{t("theme_package_help")}</p>
      <div className="flex flex-wrap gap-2">
        <input ref={themeFile} type="file" accept=".zip,application/zip" className="hidden" onChange={(event) => void importTheme(event.target.files?.[0])} />
        <Button variant="outline" onClick={() => themeFile.current?.click()}><Upload className="h-4 w-4" />{t("theme_upload")}</Button>
        <Button variant="outline" onClick={exportTheme}><Download className="h-4 w-4" />{t("theme_export")}</Button>
      </div>
      {themeName && <p className="text-sm">{t("theme_active")}: {themeName}</p>}
    </section>
    <section className="grid gap-5 border-b pb-8 sm:grid-cols-2 lg:grid-cols-4">{(["navy", "gold", "background", "text"] as const).map((key) => <Label key={key} className="grid gap-3">{t(`theme_${key}`)}<Input type="color" className="h-12 cursor-pointer p-1" value={draft[key]} onChange={(e) => patch(key, e.target.value)} /></Label>)}<Label className="grid gap-2">{t("theme_font")}<select className="h-10 rounded-md border bg-background px-3" value={draft.font} onChange={(e) => patch("font", e.target.value === "Reem Kufi" ? "Reem Kufi" : "IBM Plex Sans Arabic")}><option>IBM Plex Sans Arabic</option><option>Reem Kufi</option></select></Label><Label className="grid gap-2">{t("theme_font_size")}<Input type="number" min={14} max={20} value={draft.fontSize} onChange={(e) => patch("fontSize", Number(e.target.value))} /></Label><Label className="grid gap-2">{t("theme_radius")}<Input type="number" min={0} max={16} value={draft.radius} onChange={(e) => patch("radius", Number(e.target.value))} /></Label></section>
    <section className="grid gap-4 border-b pb-8 sm:grid-cols-2">{(["logoUrl", "contactPhone", "contactEmail"] as const).map((key) => <Label key={key} className="grid gap-2">{t(`website_${key}`)}<Input dir="ltr" value={draft[key]} onChange={(e) => patch(key, e.target.value)} />{key === "logoUrl" && <Input type="file" accept="image/png,image/jpeg,image/webp" aria-label={t("media_upload")} onChange={(e) => { void uploadImage(e.target.files?.[0], key); e.currentTarget.value = ""; }} />}</Label>)}</section>
    </>}
    {page === "home" && <>
      <section className="grid gap-4 rounded-xl border p-4 sm:grid-cols-2"><Label className="grid gap-2">{t("website_heroUrl")}<Input dir="ltr" value={draft.heroUrl} onChange={(e) => patch("heroUrl", e.target.value)} /><Input type="file" accept="image/png,image/jpeg,image/webp" aria-label={t("media_upload")} onChange={(e) => { void uploadImage(e.target.files?.[0], "heroUrl"); e.currentTarget.value = ""; }} /></Label><div className="space-y-3"><h2 className="font-semibold">{t("section_order")}</h2>{draft.sections.map((s, i) => <div key={s} className="flex items-center justify-between border-b py-2"><span>{t(s === "search" ? "search" : "nav_services")}</span><div><Button variant="ghost" size="icon" disabled={i === 0} onClick={() => { const next = [...draft.sections]; [next[i - 1], next[i]] = [next[i]!, next[i - 1]!]; patch("sections", next); }}><ArrowUp className="h-4 w-4" /></Button><Button variant="ghost" size="icon" disabled={i === draft.sections.length - 1} onClick={() => { const next = [...draft.sections]; [next[i], next[i + 1]] = [next[i + 1]!, next[i]!]; patch("sections", next); }}><ArrowDown className="h-4 w-4" /></Button></div></div>)}</div></section>
    </>}
    {page === "services" && <section className="space-y-4 rounded-xl border p-4"><h2 className="text-xl font-semibold">{t("service_order")}</h2><Label className="flex items-center gap-3"><Switch checked={draft.showServices} onCheckedChange={(v) => patch("showServices", v)} />{t("nav_services")}</Label>{draft.serviceOrder.map((s, i) => <div key={s} draggable onDragStart={() => setDragged(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (dragged != null) move(dragged, i); setDragged(null); }} className="flex items-center justify-between gap-3 border-b py-2"><span>{t(`svc_${s}`)}</span><div><Button variant="ghost" size="icon" title={t("move_up")} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp className="h-4 w-4" /></Button><Button variant="ghost" size="icon" title={t("move_down")} disabled={i === draft.serviceOrder.length - 1} onClick={() => move(i, i + 1)}><ArrowDown className="h-4 w-4" /></Button></div></div>)}</section>}
    <section className="space-y-5"><h2 className="text-xl font-semibold">{t(page === "general" ? "website_copy" : page === "home" ? "nav_home" : page === "services" ? "nav_services" : page === "booking" ? "book_now" : page === "bookings" ? "nav_bookings" : page === "account" ? "nav_account" : "nav_help")}</h2><Input aria-label={t("website_copy")} placeholder={t("website_copy")} value={filter} onChange={(e) => setFilter(e.target.value)} />{copyKeys.map((key) => <div key={key} className="grid gap-3 border-b pb-5 sm:grid-cols-2"><Label className="grid gap-2">{t(key)} · {t("name_ar_label")}<Input value={draft.copy[key]?.ar ?? dict[key].ar} onChange={(e) => patch("copy", { ...draft.copy, [key]: { ar: e.target.value, en: draft.copy[key]?.en ?? dict[key].en } })} /></Label><Label className="grid gap-2">{t("name_en_label")}<Input dir="ltr" value={draft.copy[key]?.en ?? dict[key].en} onChange={(e) => patch("copy", { ...draft.copy, [key]: { ar: draft.copy[key]?.ar ?? dict[key].ar, en: e.target.value } })} /></Label></div>)}{copyKeys.length === 0 && <p className="text-sm text-muted-foreground">{t("empty")}</p>}</section>
    <section className="border-t pt-6"><h2 className="mb-4 text-xl font-semibold">{t("website_versions")}</h2>{data.versions.map((v) => <div key={v.id} className="flex flex-wrap justify-between gap-3 border-b py-3"><span>{formatCairo(v.created_at, lang)}</span><Button variant="outline" onClick={() => { setDraft(v.settings); setPreview(v.settings); }}><Undo2 className="h-4 w-4" />{t("restore_version")}</Button></div>)}</section>
  </div>;
}
