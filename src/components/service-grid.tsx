import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useI18n, type DictKey } from "@/lib/i18n";
import { BOOKABLE_SERVICES, SERVICES } from "@/lib/booking-rules";
import { SERVICE_ICON } from "./service-icons";
import { useWebsite } from "@/lib/website-context";

export function ServiceGrid() {
  const { t, dir } = useI18n();
  const { settings } = useWebsite();
  const Arrow = dir === "rtl" ? ArrowLeft : ArrowRight;
  return (
    <div className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2 lg:grid-cols-4">
      {settings.serviceOrder.map((s) => {
        const Icon = SERVICE_ICON[s];
        const bookable = BOOKABLE_SERVICES.includes(s);
        const body = (
          <>
            <Icon className="h-6 w-6 text-gold" />
            <h3 className="mt-5 font-display text-xl text-foreground">{t(`svc_${s}` as DictKey)}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{t(`svcd_${s}` as DictKey)}</p>
            <span className={`mt-6 inline-flex items-center gap-1 text-sm font-semibold ${bookable ? "text-foreground" : "text-muted-foreground"}`}>
              {bookable ? t("book_now") : t("coming_soon")}
              {bookable && <Arrow className="h-4 w-4 transition group-hover:translate-x-1 rtl:group-hover:-translate-x-1" />}
            </span>
          </>
        );
        return bookable ? (
          <Link key={s} to="/book" search={{ service: s }} className="group bg-card p-6 transition hover:bg-accent">
            {body}
          </Link>
        ) : (
          <div key={s} className="bg-card p-6 opacity-70">{body}</div>
        );
      })}
    </div>
  );
}
