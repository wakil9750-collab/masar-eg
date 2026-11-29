import { createFileRoute } from "@tanstack/react-router";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { ServiceGrid } from "@/components/service-grid";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/services")({
  head: () => ({
    meta: [
      { title: "الخدمات | MASAR Services" },
      { name: "description", content: "خدمات مسار: المطار، الفنادق، بالساعات، بين المدن والمزيد." },
      { property: "og:title", content: "MASAR Services" },
      { property: "og:description", content: "Airport, hotel, hourly, intercity and point-to-point chauffeur services." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => {
    const { t } = useI18n();
    return (
      <div>
        <SiteHeader />
        <main className="mx-auto max-w-7xl px-5 py-14">
          <h1 className="mb-8 text-4xl font-bold">{t("services_title")}</h1>
          <ServiceGrid />
        </main>
        <SiteFooter />
      </div>
    );
  },
});
