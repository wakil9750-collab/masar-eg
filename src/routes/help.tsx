import { createFileRoute } from "@tanstack/react-router";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { useI18n } from "@/lib/i18n";
import { useWebsite } from "@/lib/website-context";

export const Route = createFileRoute("/help")({
  head: () => ({
    meta: [
      { title: "المساعدة والتواصل | MASAR Help" },
      { name: "description", content: "تواصل مع فريق مسار للمساعدة في الحجوزات." },
      { property: "og:title", content: "MASAR Help & Contact" },
      { property: "og:description", content: "Get help with your MASAR bookings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => {
    const { t } = useI18n();
    const { settings } = useWebsite();
    return (
      <div>
        <SiteHeader />
        <main className="mx-auto max-w-3xl px-5 py-14">
          <h1 className="text-4xl font-bold">{t("help_title")}</h1>
          <p className="mt-4 text-muted-foreground">{t("help_sub")}</p>
          <div className="mt-8 space-y-4">{settings.contactPhone && <p><a dir="ltr" className="underline" href={`tel:${settings.contactPhone}`}>{settings.contactPhone}</a></p>}{settings.contactEmail && <p><a className="underline" href={`mailto:${settings.contactEmail}`}>{settings.contactEmail}</a></p>}</div>
        </main>
        <SiteFooter />
      </div>
    );
  },
});
