import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Award, Bell, Clock, CreditCard, Route as RouteIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { BookingCard } from "@/components/booking-card";
import { useI18n } from "@/lib/i18n";
import { myBookingsQuery } from "@/lib/my-bookings";
import { totalTripMinutes } from "@/lib/booking-rules";
import { supabase } from "@/integrations/supabase/client";
import { useUser } from "@/lib/auth";
import { metricsQuery } from "@/lib/customer-metrics";
import { tierProgress } from "@/lib/loyalty-rules";
import { Progress } from "@/components/ui/progress";
import { financeQuery } from "@/components/finance-panel";
import { invoiceBalance } from "@/lib/finance-rules";
import { createKashierCardSession } from "@/lib/finance.functions";

export const Route = createFileRoute("/_authenticated/account")({
  head: () => ({
    meta: [
      { title: "حسابي | MASAR" },
      { name: "description", content: "لوحة حسابك في مسار: رحلاتك ومستوى الولاء." },
      { property: "og:title", content: "My account | MASAR" },
      { property: "og:description", content: "Your MASAR trips, stats and loyalty." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(myBookingsQuery), context.queryClient.ensureQueryData(metricsQuery), context.queryClient.ensureQueryData(financeQuery)]),
  component: AccountPage,
});

function AccountPage() {
  const { t, lang } = useI18n();
  const { user } = useUser();
  const { data } = useSuspenseQuery(myBookingsQuery);
  const { data: metrics } = useSuspenseQuery(metricsQuery);
  const { data: finance } = useSuspenseQuery(financeQuery);
  const createCardSession = useServerFn(createKashierCardSession);
  const cardPayment = useMutation({ mutationFn: (invoiceId: string) => createCardSession({ data: { invoiceId } }), onSuccess: ({ sessionUrl }) => window.location.assign(sessionUrl), onError: () => toast.error(t("card_payment_error")) });
  const completed = data.filter((b) => b.status === "completed");
  const minutes = metrics.minutes;
  const progress = tierProgress(metrics.kilometres, metrics.nextTier?.min_km ?? null);
  const upcoming = data.filter((b) => ["requested", "confirmed", "driver_assigned"].includes(b.status) && new Date(b.pickup_at) > new Date());

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  useEffect(() => {
    if (!user) return;
    supabase.from("profiles").select("full_name, phone").eq("id", user.id).maybeSingle().then(({ data }) => {
      setName(data?.full_name ?? "");
      setPhone(data?.phone ?? "");
    });
  }, [user]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    const { error } = await supabase.from("profiles").update({ full_name: name, phone }).eq("id", user.id);
    error ? toast.error(error.message) : toast.success(t("saved"));
  }

  return (
    <div>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-5 py-12">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-bold">{t("nav_account")}</h1>
          <Button asChild variant="gold" size="lg"><Link to="/">{t("new_booking")}</Link></Button>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <Stat icon={RouteIcon} label={t("completed_trips")} value={String(metrics.completedTrips)} />
          <Stat icon={Clock} label={t("total_time")} value={`${Math.floor(minutes / 60)}${t("h")} ${minutes % 60}${t("m")}`} />
          <div className="rounded-xl bg-navy p-6 text-navy-foreground">
            <Award className="h-5 w-5 text-gold" />
            <p className="mt-4 text-sm opacity-70">{t("loyalty")}</p>
            <p className="mt-2 text-xl font-semibold">{metrics.currentTier ? (lang === "ar" ? metrics.currentTier.name_ar : metrics.currentTier.name_en) : t("no_tier")}</p>
            <p className="mt-3 text-sm">{t("eligible_km")}: {metrics.kilometres} {t("km")}</p>
            <p className="mt-1 text-sm">{t("discount")}: {metrics.currentTier?.discount_percent ?? 0}%</p>
            {metrics.nextTier && <div className="mt-4 space-y-2 text-sm">
              <p>{t("next_tier")}: {lang === "ar" ? metrics.nextTier.name_ar : metrics.nextTier.name_en}</p>
              <Progress value={progress.percent} className="bg-navy-foreground/20 [&>div]:bg-gold" />
              <p>{Math.floor(progress.percent)}% · {t("remaining_km")}: {progress.remaining} {t("km")}</p>
              <p>{lang === "ar" ? metrics.nextTier.benefits_ar : metrics.nextTier.benefits_en}</p>
            </div>}
          </div>
        </div>

        <div className="mt-12 grid gap-10 lg:grid-cols-[1fr_340px]">
          <div className="space-y-10">
            <section>
              <h2 className="mb-4 text-xl font-bold">{t("upcoming")}</h2>
              {upcoming.length ? <div className="space-y-4">{upcoming.slice(0, 3).map((b) => <BookingCard key={b.id} b={b} />)}</div> : <p className="text-sm text-muted-foreground">{t("empty")}</p>}
            </section>
            <section>
              <h2 className="mb-4 text-xl font-bold">{t("recent_completed")}</h2>
              {completed.length ? <div className="space-y-4">{completed.slice(0, 3).map((b) => <BookingCard key={b.id} b={b} />)}</div> : <p className="text-sm text-muted-foreground">{t("empty")}</p>}
            </section>
            <section>
              <h2 className="mb-4 text-xl font-bold">{t("invoices")}</h2>
              {finance.invoices.filter((i) => i.user_id === user?.id).map((i) => { const remaining = invoiceBalance(i.total, finance.collections.filter((c) => c.invoice_id === i.id)).remaining; return <div key={i.id} className="border-b py-3"><p className="font-mono">{i.number}</p><p className="mt-2 text-sm">{t("price")}: {i.total} EGP · {t("balance_remaining")}: {remaining} EGP</p>{finance.cardPaymentsConfigured && remaining > 0 && <Button className="mt-3" variant="outline" disabled={cardPayment.isPending} onClick={() => cardPayment.mutate(i.id)}><CreditCard className="me-2 h-4 w-4" />{cardPayment.isPending ? t("loading") : `${t("pay_by_card")} · ${remaining} EGP`}</Button>}</div>; })}
              {!finance.invoices.some((i) => i.user_id === user?.id) && <p className="text-sm text-muted-foreground">{t("invoices_empty")}</p>}
            </section>
          </div>
          <div className="h-fit space-y-6">
            <form onSubmit={save} className="space-y-4 rounded-xl border bg-card p-6">
              <h2 className="text-xl font-bold">{t("profile")}</h2>
              <div><Label>{t("email")}</Label><Input disabled dir="ltr" value={user?.email ?? ""} className="mt-1.5" /></div>
              <div><Label>{t("full_name")}</Label><Input value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5" /></div>
              <div><Label>{t("phone")}</Label><Input dir="ltr" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1.5" /></div>
              <Button type="submit" className="w-full">{t("save")}</Button>
            </form>
            <PushEnableCard />
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

function PushEnableCard() {
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "registered" | "not-configured" | "unsupported" | "open-in-new-tab" | "denied">("idle");
  const [busy, setBusy] = useState(false);

  async function enable() {
    setBusy(true);
    try {
      const { enablePush } = await import("@/lib/push-client");
      const result = await enablePush();
      if (result.status === "registered") {
        const { savePushToken } = await import("@/lib/notifications.functions");
        await savePushToken({ data: { token: result.token, platform: "web" } });
        setState("registered");
        toast.success(t("push_enabled"));
      } else {
        setState(result.status);
      }
    } catch {
      setState("denied");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border bg-card p-6">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Bell className="h-5 w-5 text-gold" />{t("push_enable")}</h2>
      {state === "registered" ? (
        <p className="mt-3 text-sm text-success">{t("push_enabled")}</p>
      ) : (
        <Button variant="gold" className="mt-4 w-full" disabled={busy} onClick={enable}>
          {busy ? t("loading") : t("push_enable")}
        </Button>
      )}
      {state === "not-configured" && <p className="mt-3 text-xs text-muted-foreground">{t("push_not_configured")}</p>}
      {state === "open-in-new-tab" && <p className="mt-3 text-xs text-muted-foreground">{t("push_open_tab")}</p>}
      {state === "denied" && <p className="mt-3 text-xs text-muted-foreground">{t("push_denied")}</p>}
      {state === "unsupported" && <p className="mt-3 text-xs text-muted-foreground">{t("push_unsupported")}</p>}
    </section>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-card p-6">
      <Icon className="h-5 w-5 text-gold" />
      <p className="mt-4 text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-3xl font-bold">{value}</p>
    </div>
  );
}
