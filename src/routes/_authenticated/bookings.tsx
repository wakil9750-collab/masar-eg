import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { BookingCard } from "@/components/booking-card";
import { useI18n, type DictKey } from "@/lib/i18n";
import { myBookingsQuery } from "@/lib/my-bookings";

export const Route = createFileRoute("/_authenticated/bookings")({
  head: () => ({
    meta: [
      { title: "حجوزاتي | MASAR" },
      { name: "description", content: "تابع حجوزاتك ورحلاتك مع مسار." },
      { property: "og:title", content: "My bookings | MASAR" },
      { property: "og:description", content: "Track your MASAR bookings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(myBookingsQuery),
  component: BookingsPage,
});

const TABS = ["upcoming", "pending", "completed", "cancelled"] as const;

function BookingsPage() {
  const { t } = useI18n();
  const { data } = useSuspenseQuery(myBookingsQuery);
  const [tab, setTab] = useState<(typeof TABS)[number]>("upcoming");
  const list = data.filter((b) =>
    tab === "upcoming" ? ["confirmed", "driver_assigned", "in_progress"].includes(b.status)
    : tab === "pending" ? b.status === "requested"
    : b.status === tab,
  );
  return (
    <div>
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-5 py-12">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-bold">{t("nav_bookings")}</h1>
          <Button asChild variant="gold"><Link to="/">{t("new_booking")}</Link></Button>
        </div>
        <div className="mt-8 flex gap-1 overflow-x-auto border-b">
          {TABS.map((k) => (
            <button key={k} onClick={() => setTab(k)}
              className={`whitespace-nowrap border-b-2 px-4 py-3 text-sm ${tab === k ? "border-gold font-semibold" : "border-transparent text-muted-foreground"}`}>
              {t(`tab_${k}` as DictKey)}
            </button>
          ))}
        </div>
        <div className="mt-6 space-y-4">
          {list.length === 0 ? <p className="py-12 text-center text-muted-foreground">{t("empty")}</p> : list.map((b) => <BookingCard key={b.id} b={b} />)}
        </div>
        <p className="mt-10 text-sm"><Link to="/help" className="text-muted-foreground underline">{t("contact_support")}</Link></p>
      </main>
      <SiteFooter />
    </div>
  );
}
