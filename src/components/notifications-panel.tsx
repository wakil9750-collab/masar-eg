import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellOff } from "lucide-react";
import { useI18n, type DictKey } from "@/lib/i18n";
import { notificationTemplates, saveNotificationTemplate, type NotificationEvent } from "@/lib/notifications.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";

type Template = {
  key: NotificationEvent;
  enabled: boolean;
  title_ar: string;
  title_en: string;
  body_ar: string;
  body_en: string;
};

export function NotificationsPanel() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["notification-templates"], queryFn: () => notificationTemplates() });

  const save = useMutation({
    mutationFn: (v: { key: NotificationEvent; enabled: boolean; titleAr: string; titleEn: string; bodyAr: string; bodyEn: string }) =>
      saveNotificationTemplate({ data: v }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notification-templates"] });
      toast.success(t("saved"));
    },
    onError: () => toast.error(t("save_failed")),
  });

  if (isLoading) return <p className="py-10 text-center text-muted-foreground">{t("loading")}</p>;

  return (
    <section className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("notif_hint")}</p>
      {(data as Template[] | undefined)?.map((tpl) => (
        <TemplateCard key={tpl.key} tpl={tpl} pending={save.isPending} onSave={(v) => save.mutate(v)} />
      ))}
    </section>
  );
}

function TemplateCard({ tpl, pending, onSave }: { tpl: Template; pending: boolean; onSave: (v: { key: NotificationEvent; enabled: boolean; titleAr: string; titleEn: string; bodyAr: string; bodyEn: string }) => void }) {
  const { t } = useI18n();
  const [enabled, setEnabled] = useState(tpl.enabled);
  const [titleAr, setTitleAr] = useState(tpl.title_ar);
  const [titleEn, setTitleEn] = useState(tpl.title_en);
  const [bodyAr, setBodyAr] = useState(tpl.body_ar);
  const [bodyEn, setBodyEn] = useState(tpl.body_en);

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-semibold">
          {enabled ? <Bell className="h-4 w-4 text-gold" /> : <BellOff className="h-4 w-4 text-muted-foreground" />}
          {t(`notif_${tpl.key}` as DictKey)}
        </p>
        <Switch checked={enabled} onCheckedChange={setEnabled} aria-label={t(`notif_${tpl.key}` as DictKey)} />
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="text-xs text-muted-foreground">{t("notif_title_ar")}</label>
          <Input value={titleAr} onChange={(e) => setTitleAr(e.target.value)} className="mt-1" />
        </div>
        <div>
          <label className="text-xs text-muted-foreground">{t("notif_title_en")}</label>
          <Input dir="ltr" value={titleEn} onChange={(e) => setTitleEn(e.target.value)} className="mt-1" />
        </div>
        <div>
          <label className="text-xs text-muted-foreground">{t("notif_body_ar")}</label>
          <Textarea value={bodyAr} onChange={(e) => setBodyAr(e.target.value)} className="mt-1" rows={2} />
        </div>
        <div>
          <label className="text-xs text-muted-foreground">{t("notif_body_en")}</label>
          <Textarea dir="ltr" value={bodyEn} onChange={(e) => setBodyEn(e.target.value)} className="mt-1" rows={2} />
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{t("notif_ref_hint")}</p>
      <Button
        variant="gold"
        size="sm"
        className="mt-3"
        disabled={pending}
        onClick={() => onSave({ key: tpl.key, enabled, titleAr, titleEn, bodyAr, bodyEn })}
      >
        {t("save")}
      </Button>
    </div>
  );
}
