import { createFileRoute } from "@tanstack/react-router";
import hero from "@/assets/hero-car.jpg";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { SearchForm } from "@/components/search-form";
import { ServiceGrid } from "@/components/service-grid";
import { PublicPrices } from "@/components/public-prices";
import { useI18n } from "@/lib/i18n";
import { useWebsite } from "@/lib/website-context";
import { publicWebsiteQuery } from "@/lib/website-loading";

export const Route = createFileRoute("/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(publicWebsiteQuery),
  head: ({ loaderData }) => ({
    meta: [
      { title: "MASAR — رحلتك، بمعيار مختلف | Premium Chauffeur" },
      { name: "description", content: "احجز سيارة فاخرة بسائق محترف في مصر — نقل من نقطة لنقطة، المطار، الفنادق وبالساعات." },
      { property: "og:title", content: "MASAR — Your Journey, Elevated" },
      { property: "og:description", content: "Premium chauffeur & limousine service in Egypt." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      ...(loaderData?.heroUrl ? [{ property: "og:image", content: loaderData.heroUrl }, { name: "twitter:image", content: loaderData.heroUrl }] : [{ property: "og:image", content: "https://masar-eg.masar-eg.workers.dev" + hero }, { name: "twitter:image", content: "https://masar-eg.masar-eg.workers.dev" + hero }]),
    ],
  }),
  component: Index,
});

function Index() {
  const { t } = useI18n();
  const { settings } = useWebsite();
  return (
    <div>
      <section className="relative overflow-hidden bg-background">
        <img src={settings.heroUrl || hero} alt="" width={1920} height={1088} className="absolute inset-0 h-full w-full object-cover opacity-[0.08]" />
        <div className="absolute inset-0 bg-gradient-to-b from-background/60 via-background/80 to-background" />
        <SiteHeader />
        <div className="relative z-10 mx-auto max-w-5xl px-5 pb-20 pt-32 text-center sm:pt-40">
          <p className="eyebrow justify-center">{t("brand")}</p>
          <h1 className="mt-3 text-4xl font-bold leading-tight sm:text-6xl">{t("hero_title")}</h1>
          <p className="mx-auto mt-4 max-w-xl text-base text-muted-foreground sm:text-lg">{t("hero_sub")}</p>
          {settings.sections[0] === "search" && <div className="mt-12 text-start">
            <SearchForm />
          </div>}
        </div>
      </section>
      {settings.showServices && <section className="mx-auto max-w-7xl px-5 pt-10">
        <p className="eyebrow">{t("nav_services")}</p>
        <h2 className="mb-8 mt-2 text-3xl font-bold">{t("more_services")}</h2>
        <ServiceGrid />
      </section>}
      <PublicPrices />
      {settings.sections[0] === "services" && <section className="mx-auto max-w-7xl px-5 pt-8"><SearchForm /></section>}
      <SiteFooter />
    </div>
  );
}
