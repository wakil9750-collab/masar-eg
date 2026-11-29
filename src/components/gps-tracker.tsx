import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { MapPin, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { captureGps } from "@/lib/operations.functions";
import { useI18n, type DictKey } from "@/lib/i18n";
import { gpsCapturePoint, locationErrorKey } from "@/lib/geolocation";
export function GpsTracker({ bookingId, active }: { bookingId: string; active: boolean }) {
  const { t } = useI18n(); const capture = useServerFn(captureGps); const [tracking, setTracking] = useState(active); const [error, setError] = useState<DictKey | null>(null); const [saved, setSaved] = useState(false);
  const tail = useRef(Promise.resolve()); const generation = useRef(0);
  const captureRef = useRef(capture);
  useEffect(() => { captureRef.current = capture; }, [capture]);
  useEffect(() => { setTracking(active); }, [active, bookingId]);
  useEffect(() => {
    if (!active || !tracking) return;
    const current = ++generation.current;
    setSaved(false); setError(null);
    if (!window.isSecureContext || !navigator.geolocation) { setError(!window.isSecureContext ? "gps_secure" : "gps_unsupported"); return; }
    const id = navigator.geolocation.watchPosition((p) => {
      const point = gpsCapturePoint(bookingId, p);
      tail.current = tail.current.then(async () => {
        if (generation.current !== current) return;
        try { await captureRef.current({ data: point }); if (generation.current === current) { setError(null); setSaved(true); } } catch (e) { if (generation.current === current) setError(locationErrorKey(e)); }
      });
    }, (e) => { if (generation.current === current) { setError(locationErrorKey(e)); if (e.code === 1) setTracking(false); } }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 60000 });
    return () => { ++generation.current; navigator.geolocation.clearWatch(id); };
  }, [active, tracking, bookingId]);
  return active ? <div className="space-y-2"><Button variant={tracking ? "gold" : "outline"} onClick={() => setTracking((v) => !v)}>{tracking ? <Square className="h-4 w-4" /> : <MapPin className="h-4 w-4" />}{t(tracking ? "stop_gps" : "track_gps")}</Button>{tracking && !error && <p role="status" className="text-sm">{t(saved ? "gps_tracking" : "gps_waiting")}</p>}{error && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}</div> : null;
}
