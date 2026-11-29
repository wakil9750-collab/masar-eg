import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const input = z.object({
  text: z.string().trim().min(1).max(200),
  language: z.enum(["ar", "en"]),
  proximity: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]).optional(),
});
const feature = z.object({
  geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
  properties: z.record(z.string(), z.unknown()),
});

const nominatimResult = z.array(z.object({
  lat: z.string(), lon: z.string(), display_name: z.string(),
}));

const CAIRO: [number, number] = [30.0444, 31.2357];
const SONESTA_EGYPT = [
  { id: "sonesta-cairo", ar: "فندق سونستا تاور وكازينو، مدينة نصر، القاهرة", en: "Sonesta Hotel, Tower & Casino, Nasr City, Cairo", latitude: 30.07923, longitude: 31.31791, city: ["cairo", "القاهرة", "nasr", "مدينة نصر"] },
  { id: "sonesta-luxor", ar: "فندق سونستا سانت جورج، الأقصر", en: "Sonesta St. George Hotel, Luxor", latitude: 25.6833, longitude: 32.6499, city: ["luxor", "الأقصر"] },
  { id: "sonesta-aswan", ar: "فندق سونستا نوبا، أسوان", en: "Sonesta Nouba Hotel, Aswan", latitude: 24.158969, longitude: 32.879079, city: ["aswan", "أسوان"] },
] as const;

function distanceKm(a: [number, number], b: [number, number]): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(b[0] - a[0]); const dLon = radians(b[1] - a[1]);
  const value = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a[0])) * Math.cos(radians(b[0])) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function property(properties: Record<string, unknown>, key: string): string | null {
  const value = properties[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function tomTomSuggestions(raw: unknown, proximity: [number, number]) {
  const parsed = z.object({ results: z.array(z.record(z.string(), z.unknown())).max(100) }).safeParse(raw);
  if (!parsed.success) return [];

  const suggestions = parsed.data.results.flatMap((result) => {
    const position = z.object({ lat: z.number(), lon: z.number() }).safeParse(result["position"]);
    if (!position.success) return [];
    const { lat: latitude, lon: longitude } = position.data;
    // Egypt-only query filtering is also enforced by TomTom's countrySet.
    if (latitude < 22 || latitude > 32 || longitude < 24 || longitude > 37) return [];
    const poi = typeof result["poi"] === "object" && result["poi"] !== null ? result["poi"] as Record<string, unknown> : {};
    const address = typeof result["address"] === "object" && result["address"] !== null ? result["address"] as Record<string, unknown> : {};
    const name = property(poi, "name");
    const fullAddress = property(address, "freeformAddress");
    const text = [name, fullAddress].filter((part, index, all): part is string => !!part && all.findIndex((value) => value?.toLocaleLowerCase() === part.toLocaleLowerCase()) === index).join(", ")
      || [property(address, "streetName"), property(address, "municipality"), property(address, "countrySubdivision")].filter(Boolean).join(", ");
    const id = property(result, "id");
    return text && id ? [{ id, text, latitude, longitude }] : [];
  });

  suggestions.sort((a, b) => distanceKm(proximity, [a.latitude, a.longitude]) - distanceKm(proximity, [b.latitude, b.longitude]));
  return suggestions.slice(0, 7);
}

export const mapsLookup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => input.parse(value))
  .handler(async ({ data }) => {
    const proximity = data.proximity ?? CAIRO;
    const query = data.text.toLocaleLowerCase().replace(/\s+/g, " ").trim();
    if (query.includes("sonesta") || query.includes("سونستا")) {
      const cityRequested = SONESTA_EGYPT.some((place) => place.city.some((city) => query.includes(city)));
      const matches = SONESTA_EGYPT.filter((place) => !cityRequested || place.city.some((city) => query.includes(city)))
        .map((place) => ({ id: place.id, text: data.language === "ar" ? place.ar : place.en, latitude: place.latitude, longitude: place.longitude }))
        .sort((a, b) => distanceKm(proximity, [a.latitude, a.longitude]) - distanceKm(proximity, [b.latitude, b.longitude]));
      return { error: null, suggestions: matches };
    }
    // Verified campus listing: EUI's official contact page links to its campus
    // map, but the public OSM geocoders do not consistently index the name.
    if (/\beui\b/.test(query) || query.includes("egypt university of informatics") || query.includes("جامعة مصر للمعلوماتية") || query.includes("مصر للمعلوماتية")) {
      return {
        error: null,
        suggestions: [{
          id: "eui-knowledge-city",
          text: data.language === "ar"
            ? "جامعة مصر للمعلوماتية (EUI)، مدينة المعرفة، العاصمة الإدارية الجديدة"
            : "Egypt University of Informatics (EUI), Knowledge City, New Administrative Capital",
          latitude: 30.023556,
          longitude: 31.707833,
        }],
      };
    }
    const tomTomKey = process.env["TOMTOM_API_KEY"]?.trim();
    if (tomTomKey) {
      const tomTomUrl = new URL("https://api.tomtom.com/search/2/search/" + encodeURIComponent(data.text) + ".json");
      tomTomUrl.searchParams.set("key", tomTomKey);
      tomTomUrl.searchParams.set("typeahead", "true");
      tomTomUrl.searchParams.set("limit", "20");
      tomTomUrl.searchParams.set("countrySet", "EG");
      tomTomUrl.searchParams.set("language", data.language === "ar" ? "ar-EG" : "en-GB");
      tomTomUrl.searchParams.set("geobias", `point:${proximity[0]},${proximity[1]}`);
      try {
        const tomTomResponse = await fetch(tomTomUrl, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
        if (tomTomResponse.ok) {
          const suggestions = tomTomSuggestions(await tomTomResponse.json(), proximity);
          if (suggestions.length) return { error: null, suggestions };
        } else {
          console.error("TomTom places lookup failed", tomTomResponse.status);
        }
      } catch (error) {
        console.error("TomTom places lookup failed", error);
      }
    }
    const headers = {
      Accept: "application/json",
      "User-Agent": "MASAR/1.0 (https://masar-eg.online; contact=wakil9750@gmail.com)",
      Referer: "https://masar-eg.online/",
    };
    const url = new URL("https://photon.komoot.io/api/");
    url.searchParams.set("q", data.text);
    // Ask Photon for a wider candidate pool, then rank only real map records
    // by distance so a nearer venue is not hidden by the provider's first few.
    url.searchParams.set("limit", "50");
    url.searchParams.set("lang", data.language);
    url.searchParams.set("lat", String(proximity[0]));
    url.searchParams.set("lon", String(proximity[1]));
    // Keep results within Egypt while biasing toward Cairo.
    url.searchParams.set("bbox", "24.7,22.0,37.0,31.8");

    let response: Response | null = null;
    try {
      response = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      // Fall through to Nominatim if the public Photon instance is unavailable.
    }

    if (response?.ok) {
      try {
        const result = z.object({ features: z.array(feature).max(30) }).parse(await response.json());
        const suggestions = result.features.flatMap((item) => {
          const [longitude, latitude] = item.geometry.coordinates;
          if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return [];
          const p = item.properties;
          const parts = [
            property(p, "housenumber"), property(p, "street"), property(p, "name"),
            property(p, "district"), property(p, "city"), property(p, "county"),
            property(p, "state"), property(p, "country"),
          ].filter((part, index, all): part is string => !!part && all.findIndex((v) => v?.toLocaleLowerCase() === part.toLocaleLowerCase()) === index);
          const text = parts.join(", ");
          return text ? [{ id: `${latitude},${longitude}`, text, latitude, longitude }] : [];
        });
        if (suggestions.length) {
          suggestions.sort((a, b) => distanceKm(proximity, [a.latitude, a.longitude]) - distanceKm(proximity, [b.latitude, b.longitude]));
          return { error: null, suggestions: suggestions.slice(0, 7) };
        }
      } catch {
        // A malformed/empty Photon response should not prevent the fallback.
      }
    }

    const fallback = new URL("https://nominatim.openstreetmap.org/search");
    fallback.searchParams.set("q", data.text);
    fallback.searchParams.set("format", "jsonv2");
    fallback.searchParams.set("limit", "20");
    fallback.searchParams.set("countrycodes", "eg");
    fallback.searchParams.set("accept-language", data.language);
    const [latitude, longitude] = proximity;
    const west = Math.max(24.7, longitude - 0.8); const east = Math.min(37.0, longitude + 0.8);
    const north = Math.min(31.8, latitude + 0.8); const south = Math.max(22.0, latitude - 0.8);
    fallback.searchParams.set("viewbox", `${west},${north},${east},${south}`);
    // Keep results in Egypt while allowing the geocoder to rank nearby places first.
    // Use the nearby box as a ranking hint, not a hard boundary; intercity
    // destinations and places just outside the radius must remain searchable.
    try {
      const fallbackResponse = await fetch(fallback, { headers, signal: AbortSignal.timeout(8000) });
      if (!fallbackResponse.ok) throw new Error(`Nominatim ${fallbackResponse.status}`);
      const results = nominatimResult.parse(await fallbackResponse.json());
      const suggestions = results.flatMap((item) => {
        const latitude = Number(item.lat); const longitude = Number(item.lon);
        return Number.isFinite(latitude) && Number.isFinite(longitude)
          ? [{ id: `${latitude},${longitude}`, text: item.display_name, latitude, longitude }]
          : [];
      });
      suggestions.sort((a, b) => distanceKm(proximity, [a.latitude, a.longitude]) - distanceKm(proximity, [b.latitude, b.longitude]));
      return { error: null, suggestions: suggestions.slice(0, 7) };
    } catch (error) {
      console.error("OpenStreetMap address lookup failed", error);
      return { error: "MAPS_FAILED", suggestions: [] };
    }
  });
