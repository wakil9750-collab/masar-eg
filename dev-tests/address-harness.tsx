import { useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "./src/lib/i18n";
import { AddressSearch } from "./src/components/address-search";
function App() {
  const [p, setP] = useState(""); const [pc, setPc] = useState<[number,number]|null>(null);
  const [d, setD] = useState(""); const [dc, setDc] = useState<[number,number]|null>(null);
  return <div style={{ padding: 12 }}>
    <div id="pick"><AddressSearch value={p} onChange={(v)=>{setP(v);setPc(null);}} onCoords={(a,b)=>setPc([a,b])} enabled label="pickup" resolveExact coordsSelected={!!pc} /></div>
    <div id="drop"><AddressSearch value={d} onChange={(v)=>{setD(v);setDc(null);}} onCoords={(a,b)=>setDc([a,b])} proximity={pc} enabled label="dropoff" resolveExact coordsSelected={!!dc} /></div>
    <pre id="state" style={{fontSize:11}}>{JSON.stringify({ pickup: p, pc, dropoff: d, dc })}</pre>
  </div>;
}
createRoot(document.getElementById("r")!).render(<I18nProvider><App /></I18nProvider>);
const set = (el: HTMLInputElement, v: string) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
(async () => {
  await wait(500);
  const inputs = document.querySelectorAll("input");
  const mode = new URLSearchParams(location.search);
  set(inputs[0] as HTMLInputElement, mode.get("p") ?? ""); await wait(100); (inputs[0] as HTMLInputElement).blur(); (inputs[0] as HTMLInputElement).dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await wait(4000);
  set(inputs[1] as HTMLInputElement, mode.get("d") ?? ""); await wait(100); (inputs[1] as HTMLInputElement).dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await wait(4000);
  document.title = "done";
})();
