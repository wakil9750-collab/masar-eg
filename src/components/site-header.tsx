import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, Menu, Phone, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n, type DictKey } from "@/lib/i18n";
import { useUser } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { useWebsite } from "@/lib/website-context";

const SERVICE_KEYS: { to: string; key: DictKey }[] = [
  { to: "/book?service=point_to_point", key: "svc_point_to_point" },
  { to: "/book?service=airport", key: "svc_airport" },
  { to: "/book?service=hourly", key: "svc_hourly" },
  { to: "/book?service=intercity", key: "svc_intercity" },
];

export function SiteHeader({ overlay = false }: { overlay?: boolean }) {
  const { t, lang, setLang } = useI18n();
  const { settings } = useWebsite();
  const { user } = useUser();
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: isAdmin } = useQuery({
    queryKey: ["my-admin-role", user?.id],
    enabled: !!user,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      if (!user) return false;
      const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id).eq("role", "admin").limit(1);
      return !!data?.length;
    },
  });
  const { data: isDriver } = useQuery({ queryKey: ["my-driver-role", user?.id], enabled: !!user, queryFn: async () => {
    if (!user) return false;
    const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id).eq("role", "driver").limit(1);
    return !!data?.length;
  } });

  const links = [
    { to: "/", label: t("nav_home") },
    { to: "/services", label: t("nav_services") },
    { to: "/bookings", label: t("nav_bookings") },
    { to: "/account", label: t("nav_account") },
    { to: "/help", label: t("nav_help") },
  ] as const;

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const tone = overlay ? "text-navy-foreground" : "text-foreground";

  return (
    <header className={overlay ? "absolute inset-x-0 top-0 z-30" : "sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md"}>
      <div className={`mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3.5 ${tone}`}>
        <Link to="/" className="flex shrink-0 items-center gap-2">
          {settings.logoUrl ? <img src={settings.logoUrl} alt={t("brand")} className="h-10 max-w-36 object-contain" /> : <span className="font-display text-2xl font-bold tracking-wide text-navy">MASAR</span>}
          <span className="h-2 w-2 rounded-full bg-gold" />
        </Link>
        <nav className="hidden items-center gap-5 text-sm font-medium lg:flex">
          {isDriver && <Link to="/driver" className="text-gold">{t("driver_app")}</Link>}
          {links.map((l) => (
            <Link key={l.to} to={l.to} className="opacity-80 transition hover:opacity-100" activeProps={{ className: "!opacity-100 text-gold" }} activeOptions={{ exact: true }}>
              {l.label}
            </Link>
          ))}
          {isAdmin ? (
            <Link to="/admin" className="opacity-80 transition hover:opacity-100" activeProps={{ className: "!opacity-100 text-gold" }}>
              {t("admin_link")}
            </Link>
          ) : null}
        </nav>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setLang(lang === "ar" ? "en" : "ar")} className={tone}>
            {lang === "ar" ? "EN" : "عربي"}
          </Button>
          {user ? (
            <Button size="sm" variant={overlay ? "gold" : "outline"} onClick={signOut} className="hidden sm:inline-flex">
              {t("sign_out")}
            </Button>
          ) : (
            <Button size="sm" variant="gold" asChild>
              <Link to="/auth">{t("sign_in")}</Link>
            </Button>
          )}
          <Button variant="ghost" size="icon" className={`lg:hidden ${tone}`} onClick={() => setOpen(!open)} aria-label={t("menu")}>
            {open ? <X /> : <Menu />}
          </Button>
        </div>
      </div>
      {open && (
        <div className="border-t bg-card px-5 py-3 text-foreground lg:hidden">
          {isDriver && <Link to="/driver" onClick={() => setOpen(false)} className="block py-2 text-gold">{t("driver_app")}</Link>}
          {links.map((l) => (
            <Link key={l.to} to={l.to} onClick={() => setOpen(false)} className="block py-2">
              {l.label}
            </Link>
          ))}
          {isAdmin ? (
            <Link to="/admin" onClick={() => setOpen(false)} className="block py-2 font-semibold text-gold">{t("admin_link")}</Link>
          ) : null}
          {user ? (
            <button onClick={signOut} className="block py-2 text-destructive">{t("sign_out")}</button>
          ) : (
            <Link to="/auth" onClick={() => setOpen(false)} className="block py-2 font-semibold text-gold">{t("sign_in")}</Link>
          )}
        </div>
      )}
    </header>
  );
}

export function SiteFooter() {
  const { t } = useI18n();
  const { settings } = useWebsite();
  const year = new Date().getFullYear();
  return (
    <footer className="mt-24 bg-navy text-navy-foreground">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <div className="flex items-center gap-2">
            {settings.logoUrl ? <img src={settings.logoUrl} alt={t("brand")} className="h-9 max-w-32 object-contain" /> : <span className="font-display text-2xl font-bold">MASAR</span>}
            <span className="h-2 w-2 rounded-full bg-gold" />
          </div>
          <p className="mt-4 max-w-xs text-sm leading-relaxed opacity-70">{t("footer_tagline")}</p>
        </div>
        <nav aria-label={t("footer_links")}>
          <h3 className="text-sm font-semibold text-gold">{t("footer_links")}</h3>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li><Link to="/" className="opacity-70 transition hover:opacity-100 hover:text-gold">{t("nav_home")}</Link></li>
            <li><Link to="/services" className="opacity-70 transition hover:opacity-100 hover:text-gold">{t("nav_services")}</Link></li>
            <li><Link to="/book" className="opacity-70 transition hover:opacity-100 hover:text-gold">{t("book_now")}</Link></li>
            <li><Link to="/bookings" className="opacity-70 transition hover:opacity-100 hover:text-gold">{t("nav_bookings")}</Link></li>
            <li><Link to="/help" className="opacity-70 transition hover:opacity-100 hover:text-gold">{t("nav_help")}</Link></li>
          </ul>
        </nav>
        <nav aria-label={t("footer_services")}>
          <h3 className="text-sm font-semibold text-gold">{t("footer_services")}</h3>
          <ul className="mt-4 space-y-2.5 text-sm">
            {SERVICE_KEYS.map((s) => (
              <li key={s.key}><Link to={s.to} className="opacity-70 transition hover:opacity-100 hover:text-gold">{t(s.key)}</Link></li>
            ))}
          </ul>
        </nav>
        <div>
          <h3 className="text-sm font-semibold text-gold">{t("footer_contact")}</h3>
          <ul className="mt-4 space-y-3 text-sm">
            {settings.contactPhone && (
              <li><a dir="ltr" href={`tel:${settings.contactPhone}`} className="inline-flex items-center gap-2 opacity-70 transition hover:opacity-100 hover:text-gold"><Phone className="h-4 w-4 text-gold" />{settings.contactPhone}</a></li>
            )}
            {settings.contactEmail && (
              <li><a href={`mailto:${settings.contactEmail}`} className="inline-flex items-center gap-2 opacity-70 transition hover:opacity-100 hover:text-gold"><Mail className="h-4 w-4 text-gold" />{settings.contactEmail}</a></li>
            )}
            {!settings.contactPhone && !settings.contactEmail && <li className="opacity-50">{t("footer")}</li>}
          </ul>
        </div>
      </div>
      <div className="border-t border-navy-foreground/10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-5 py-5 text-xs opacity-60 sm:flex-row">
          <span>{t("brand")} © {year}</span>
          <span>{t("footer_rights")}</span>
        </div>
      </div>
    </footer>
  );
}
