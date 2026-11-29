import { spawn } from "node:child_process"; import { writeFileSync } from "node:fs";
const [url, shot, w = "390", h = "700"] = process.argv.slice(2);
const port = 9300 + Math.floor(Math.random() * 500);
const ch = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${port}`, `--window-size=${w},${h}`, "--user-data-dir=/tmp/h2/prof" + port, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tabs; for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (tabs.length) break; } catch {} await sleep(250); }
const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = {}; ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) pend[d.id](d.result); };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
await send("Emulation.setDeviceMetricsOverride", { width: +w, height: +h, deviceScaleFactor: 2, mobile: true });
await send("Page.navigate", { url });
let state = "";
for (let i = 0; i < 60; i++) { await sleep(500); const r = await send("Runtime.evaluate", { expression: "document.title==='done' ? document.getElementById('state').innerText : ''" }); if (r?.result?.value) { state = r.result.value; break; } }
const alertTxt = (await send('Runtime.evaluate', { expression: 'document.body.innerText + JSON.stringify(window.__err||null)' })).result.value;
const s = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(shot, Buffer.from(s.data, "base64"));
console.log(state, "\nALERT:", alertTxt); ch.kill(); process.exit(0);
