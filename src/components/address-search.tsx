import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useI18n, type DictKey } from "@/lib/i18n";
import { mapsLookup } from "@/lib/maps.functions";
import { MapPin } from "lucide-react";
import { getCurrentLocation, locationErrorKey } from "@/lib/geolocation";

type AddressSuggestion = { id: string; text: string; latitude: number; longitude: number };
function mapsErrorKey(): DictKey { return "maps_error"; }

export function AddressSearch({ value, onChange, onCoords, enabled, label, proximity, resolveExact = false, coordsSelected = false }: { value: string; onChange: (v: string) => void; onCoords?: (lat: number, lng: number) => void; enabled: boolean; label: string; proximity?: [number, number] | null; resolveExact?: boolean; coordsSelected?: boolean }) {
  const { t, lang } = useI18n(); const lookup = useServerFn(mapsLookup);
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]); const [error, setError] = useState(false); const [errorKey, setErrorKey] = useState<DictKey>("maps_error");
  const sequence = useRef(0); const [typing, setTyping] = useState(false); const [locating, setLocating] = useState(false);

  useEffect(() => {
    const current = ++sequence.current;
    if (!enabled || !typing || value.trim().length < 1) { setSuggestions([]); return; }
    // Photon is a shared free demo service; keep search-as-you-type requests modest.
    const timer = setTimeout(async () => {
      try {
        const r = await lookup({ data: { text: value, language: lang, ...(proximity ? { proximity } : {}) } });
        if (current === sequence.current) { setSuggestions(r.suggestions); setError(!!r.error); setErrorKey(mapsErrorKey()); }
      } catch { if (current === sequence.current) setError(true); }
    }, 450);
    return () => clearTimeout(timer);
  }, [value, enabled, typing, lang, lookup, proximity?.[0], proximity?.[1]]);

  useEffect(() => {
    if (!enabled || !resolveExact || coordsSelected || typing || value.trim().length < 8) return;
    const current = ++sequence.current;
    const timer = window.setTimeout(async () => {
      try {
        const result = await lookup({ data: { text: value.trim(), language: lang, ...(proximity ? { proximity } : {}) } });
        if (current !== sequence.current) return;
        const normalize = (v: string) => v.toLocaleLowerCase().replace(/[،,.-]/g, " ").replace(/\s+/g, " ").trim();
        const query = normalize(value);
        const exact = result.suggestions.find((candidate) => {
          const name = normalize(candidate.text);
          return name === query || (query.length >= 12 && (name.includes(query) || query.includes(name)));
        });
        if (exact) select(exact);
      } catch {
        // Keep the typed address; the user can still choose a visible suggestion.
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [value, enabled, resolveExact, coordsSelected, typing, lang, lookup, proximity?.[0], proximity?.[1]]);

  function select(suggestion: AddressSuggestion) {
    ++sequence.current; setTyping(false); setSuggestions([]); setError(false);
    onChange(suggestion.text); onCoords?.(suggestion.latitude, suggestion.longitude);
  }

  async function resolveExactTypedAddress() {
    const text = value.trim();
    if (!enabled || !typing || text.length < 8) return;
    const current = ++sequence.current;
    try {
      const result = await lookup({ data: { text, language: lang, ...(proximity ? { proximity } : {}) } });
      if (current !== sequence.current) return;
      const normalize = (v: string) => v.toLocaleLowerCase().replace(/[،,.-]/g, " ").replace(/\s+/g, " ").trim();
      const query = normalize(text);
      const exact = result.suggestions.find((candidate) => {
        const name = normalize(candidate.text);
        return name === query || (query.length >= 12 && (name.includes(query) || query.includes(name)));
      });
      if (exact) select(exact);
      else setSuggestions(result.suggestions);
    } catch {
      // Keep the typed address and let normal autocomplete show any available results.
    }
  }

  return <div className="relative"><div className="flex gap-2"><Input aria-label={label} className="h-11" value={value} onChange={(e) => { setError(false); setTyping(true); onChange(e.target.value); }} onBlur={() => { const blurredSequence = sequence.current; window.setTimeout(() => { if (sequence.current === blurredSequence) void resolveExactTypedAddress(); }, 180); }} /><Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label={t("current_location")} title={t("current_location")} disabled={locating || !enabled} onClick={async () => {
    ++sequence.current; setTyping(false); setSuggestions([]); setLocating(true); setError(false);
    try { const p = await getCurrentLocation(); onChange(`${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`); onCoords?.(p.coords.latitude, p.coords.longitude); }
    catch (e) { setErrorKey(locationErrorKey(e)); setError(true); }
    finally { setLocating(false); }
  }}><MapPin className="h-4 w-4" /></Button></div>{locating && <p role="status" className="mt-2 text-sm">{t("gps_waiting")}</p>}{suggestions.length > 0 && <div role="listbox" aria-label={t("maps_search")} className="absolute z-20 mt-1 w-full rounded-md border bg-background shadow-sm">{suggestions.map((s) => <Button role="option" aria-selected={false} type="button" variant="ghost" key={s.id} className="h-auto w-full justify-start whitespace-normal py-3 text-start" onClick={() => select(s)}>{s.text}</Button>)}</div>}{error && <p role="alert" className="mt-2 text-sm text-destructive">{t(errorKey)}</p>}{!enabled && <p className="mt-2 text-xs text-muted-foreground">{t("maps_signin")}</p>}</div>;
}

export function RouteMap({ pickupCoords, dropoffCoords, enabled }: { pickupCoords: [number, number] | null; dropoffCoords: [number, number] | null; enabled: boolean }) {
  const { t } = useI18n();
  if (!enabled) return null;

  const points = [pickupCoords, dropoffCoords].filter((point): point is [number, number] => !!point && point.every(Number.isFinite));
  const center = points[0] ?? [30.0444, 31.2357];
  const latitudes = points.map((point) => point[0]); const longitudes = points.map((point) => point[1]);
  const padding = points.length > 1 ? 0.03 : 0.06;
  const minLat = Math.min(...(latitudes.length ? latitudes : [center[0]])) - padding;
  const maxLat = Math.max(...(latitudes.length ? latitudes : [center[0]])) + padding;
  const minLng = Math.min(...(longitudes.length ? longitudes : [center[1]])) - padding;
  const maxLng = Math.max(...(longitudes.length ? longitudes : [center[1]])) + padding;
  const params = new URLSearchParams({ bbox: `${minLng},${minLat},${maxLng},${maxLat}`, layer: "mapnik" });
  params.set("marker", `${center[0]},${center[1]}`);
  const url = `https://www.openstreetmap.org/export/embed.html?${params.toString()}`;

  return <div className="space-y-2"><iframe title={t("maps_openstreet")} src={url} className="h-72 w-full rounded-md border-0" loading="lazy" /><p className="text-xs text-muted-foreground">{t("maps_openstreet_note")}</p></div>;
}
