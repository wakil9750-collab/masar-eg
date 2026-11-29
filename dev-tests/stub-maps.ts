const CAIRO: [number, number] = [30.0444, 31.2357];
const dist = (a:[number,number],b:[number,number])=>{const r=(d:number)=>d*Math.PI/180;const h=Math.sin(r(b[0]-a[0])/2)**2+Math.cos(r(a[0]))*Math.cos(r(b[0]))*Math.sin(r(b[1]-a[1])/2)**2;return 6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));};
// Mirrors src/lib/maps.functions.ts (Photon first, Nominatim fallback), minus TomTom (key not available here).
export const mapsLookup = async ({ data }: any) => {
  const prox = data.proximity ?? CAIRO;
  const u = new URL("https://photon.komoot.io/api/");
  u.searchParams.set("q", data.text); u.searchParams.set("limit","50"); u.searchParams.set("lang", data.language);
  u.searchParams.set("lat", String(prox[0])); u.searchParams.set("lon", String(prox[1])); u.searchParams.set("bbox","24.7,22.0,37.0,31.8");
  let sug: any[] = [];
  try {
    const resp = await fetch(u);
    if (resp.ok) {
      const j = await resp.json();
      sug = j.features.flatMap((f:any)=>{const [lo,la]=f.geometry.coordinates;const p=f.properties;const parts=[p.housenumber,p.street,p.name,p.district,p.city,p.county,p.state,p.country].filter((x:any,i:number,a:any[])=>x&&a.findIndex((v)=>v&&v.toLowerCase()===x.toLowerCase())===i);return parts.length?[{id:`${la},${lo}`,text:parts.join(", "),latitude:la,longitude:lo}]:[]});
    }
  } catch {}
  if (!sug.length) {
    const n = new URL("https://nominatim.openstreetmap.org/search");
    n.searchParams.set("q", data.text); n.searchParams.set("format","jsonv2"); n.searchParams.set("limit","20"); n.searchParams.set("countrycodes","eg"); n.searchParams.set("accept-language", data.language);
    const [la0, lo0] = prox; n.searchParams.set("viewbox", `${Math.max(24.7,lo0-0.8)},${Math.min(31.8,la0+0.8)},${Math.min(37,lo0+0.8)},${Math.max(22,la0-0.8)}`);
    const r = await fetch(n); const arr = await r.json();
    sug = arr.map((i:any)=>({id:`${i.lat},${i.lon}`,text:i.display_name,latitude:Number(i.lat),longitude:Number(i.lon)}));
  }
  sug.sort((a:any,b:any)=>dist(prox,[a.latitude,a.longitude])-dist(prox,[b.latitude,b.longitude]));
  return { error: null, suggestions: sug.slice(0,7) };
};
