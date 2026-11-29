import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { defaultWebsite, websiteSchema, type WebsiteSettings } from "./website-schema";
type WebsiteContextValue = { settings: WebsiteSettings; preview: WebsiteSettings | null; setPreview: (v: WebsiteSettings | null) => void };
const WebsiteContext = createContext<WebsiteContextValue | null>(null);
export function WebsiteProvider({ published, children }: { published: WebsiteSettings | null | undefined; children: ReactNode }) {
  const [preview, setPreview] = useState<WebsiteSettings | null>(null);
  // Loader data can be absent during hydration or a hot update. Never expose
  // that transient state to consumers or the effect applying theme tokens.
  const settings = useMemo(() => {
    const parsed = websiteSchema.safeParse(preview ?? published);
    return parsed.success ? parsed.data : defaultWebsite();
  }, [preview, published]);
  useEffect(() => {
    const root = document.documentElement;
    const tokens = { "--navy": settings.navy, "--gold": settings.gold, "--background": settings.background, "--foreground": settings.text, "--card-foreground": settings.text, "--radius": `${settings.radius}px`, "--website-font": `"${settings.font}", system-ui, sans-serif` };
    Object.entries(tokens).forEach(([name, value]) => root.style.setProperty(name, value));
    root.style.fontSize = `${settings.fontSize}px`;
  }, [settings]);
  return <WebsiteContext.Provider value={{ settings, preview, setPreview }}>{children}</WebsiteContext.Provider>;
}
export function useWebsite() {
  const context = useContext(WebsiteContext);
  return context?.settings ? context : { settings: defaultWebsite(), preview: null, setPreview: () => {} };
}