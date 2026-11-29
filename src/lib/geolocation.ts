import type { DictKey } from "./i18n";

export function locationErrorKey(error: unknown): DictKey {
  if (error && typeof error === "object" && "code" in error) {
    if (error.code === 1) return "gps_permission";
    if (error.code === 2) return "gps_unavailable";
    if (error.code === 3) return "gps_timeout";
  }
  const message = error instanceof Error ? error.message : "";
  if (message === "GPS_UNSUPPORTED") return "gps_unsupported";
  if (message === "GPS_INSECURE") return "gps_secure";
  if (message.includes("GPS_INVALID")) return "gps_invalid";
  if (message.includes("FORBIDDEN")) return "gps_forbidden";
  return "gps_save_failed";
}

function requestPosition(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options));
}

export async function getCurrentLocation(): Promise<GeolocationPosition> {
  if (!window.isSecureContext) return Promise.reject(new Error("GPS_INSECURE"));
  if (!navigator.geolocation) return Promise.reject(new Error("GPS_UNSUPPORTED"));

  let recent: GeolocationPosition;
  try {
    // iPhone Safari often obtains a network-based position before GPS is ready.
    recent = await requestPosition({ enableHighAccuracy: false, maximumAge: 60_000, timeout: 12_000 });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === 1) throw error;
    return requestPosition({ enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 });
  }

  if (recent.coords.accuracy <= 150) return recent;
  // Prefer a better GPS fix, but keep a usable coarse reading if iOS cannot
  // acquire satellites indoors or within the shorter retry window.
  try { return await requestPosition({ enableHighAccuracy: true, maximumAge: 0, timeout: 10_000 }); }
  catch { return recent; }
}

export function gpsCapturePoint(bookingId: string, position: GeolocationPosition) {
  return { bookingId, latitude: position.coords.latitude, longitude: position.coords.longitude,
    accuracy: position.coords.accuracy, capturedAt: new Date(position.timestamp).toISOString() };
}
