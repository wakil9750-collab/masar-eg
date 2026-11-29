import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SiteHeader } from "@/components/site-header";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/integrations/supabase/client";

const search = z.object({ redirect: z.string().optional() });

export const Route = createFileRoute("/auth")({
  validateSearch: search,
  head: () => ({
    meta: [
      { title: "تسجيل الدخول | MASAR" },
      { name: "description", content: "سجّل الدخول أو أنشئ حسابًا في مسار." },
      { property: "og:title", content: "Sign in | MASAR" },
      { property: "og:description", content: "Sign in to manage your MASAR bookings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function safePath(p?: string) {
  return p && p.startsWith("/") && !p.startsWith("//") ? p : "/account";
}

function AuthPage() {
  const { t } = useI18n();
  const { redirect } = Route.useSearch();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    if (mode === "up") {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: window.location.origin, data: { full_name: name } },
      });
      setBusy(false);
      if (error) return setMsg(error.message);
      if (!data.session) return setMsg(t("check_email"));
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      setBusy(false);
      if (error) return setMsg(error.message);
    }
    navigate({ to: safePath(redirect) });
  }

  async function google() {
    if (redirect) sessionStorage.setItem("masar-after-login", safePath(redirect));
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth?redirect=${encodeURIComponent(safePath(redirect))}`,
      },
    });
    if (error) setMsg(error.message);
  }

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-md px-5 py-14">
        <h1 className="text-3xl font-bold">{mode === "in" ? t("sign_in") : t("create_account")}</h1>
        <Button variant="outline" size="xl" className="mt-8 w-full" onClick={google}>{t("continue_google")}</Button>
        <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
          <span className="h-px flex-1 bg-border" />{t("or")}<span className="h-px flex-1 bg-border" />
        </div>
        <form onSubmit={submit} className="space-y-4">
          {mode === "up" && (
            <div><Label>{t("full_name")}</Label><Input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5 h-11" /></div>
          )}
          <div><Label>{t("email")}</Label><Input type="email" required dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1.5 h-11" /></div>
          <div><Label>{t("password")}</Label><Input type="password" required minLength={8} dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1.5 h-11" /></div>
          {msg && <p className="text-sm text-muted-foreground">{msg}</p>}
          <Button type="submit" variant="gold" size="xl" className="w-full" disabled={busy}>
            {mode === "in" ? t("sign_in") : t("create_account")}
          </Button>
        </form>
        <button onClick={() => setMode(mode === "in" ? "up" : "in")} className="mt-6 text-sm text-muted-foreground underline-offset-4 hover:underline">
          {mode === "in" ? t("no_account") : t("have_account")}
        </button>
      </main>
    </div>
  );
}
