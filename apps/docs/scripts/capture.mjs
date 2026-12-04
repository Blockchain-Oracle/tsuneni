// Screenshot a page at true size in headless Chrome, after pressing buttons by their text (a tab, a window, a
// toggle): what the DevTools tools can't do at 1:1, since that Chrome zooms localhost to 67 % and canvas charts then
// draw their labels 1.5x too large.
// usage: node apps/docs/scripts/capture.mjs <url> <width> <height> <dark|light> <out.png> ["Button,Other button"] [scroll-to text]
// A width under 500 shoots a phone (mobile viewport, 2x), e.g. 390 844. BLOCK="*indexer*" fails matching requests.
// Clicks match a button, radio, tab, label or link by its whole text; a link that leaves the page is followed.
import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const [url, w, h, scheme, out, clicks = "", scrollTo = ""] = process.argv.slice(2);
const CH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const port = 9400 + Math.floor(Math.random() * 400);
// a profile per run: a Chrome left over from an earlier run would otherwise take this launch over and the port never opens
const profile = join(tmpdir(), `tsuneni-capture-${port}`);
const proc = spawn(CH, ["--headless=new", `--remote-debugging-port=${port}`, "--hide-scrollbars", `--window-size=${w},${h}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const done = () => { proc.kill(); setTimeout(() => rmSync(profile, { recursive: true, force: true }), 500); };
process.on("uncaughtException", (e) => { console.error(e); done(); process.exitCode = 1; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ver;
for (let i = 0; i < 50; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (ver.length) break; } catch {} await wait(200); }
const ws = new WebSocket(ver.find((p) => p.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
// under 500 px wide (headless Chrome's smallest window) it's a phone: a mobile viewport at 2x, touch on
const phone = +w < 500;
await send("Emulation.setDeviceMetricsOverride", { width: +w, height: +h, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
if (phone) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
// BLOCK=<url pattern,…>: those requests fail, e.g. the indexer, to shoot a page's "can't reach it" state
if (process.env.BLOCK) {
  await send("Network.enable");
  await send("Network.setBlockedURLs", { urls: process.env.BLOCK.split(",") });
}
await send("Page.enable");
await send("Page.navigate", { url });
// WAIT=<ms>: longer for a state that comes after retries (a lookup's error shows after React Query's three)
await wait(+(process.env.WAIT ?? 8000));
const evalJs = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
for (const c of clicks.split(",").filter(Boolean)) {
  const ok = await evalJs(`(async()=>{const f=()=>[...document.querySelectorAll('button,[role=radio],[role=tab],label,a[href]')].find(e=>e.textContent.trim()===${JSON.stringify(c)}||e.getAttribute('aria-label')===${JSON.stringify(c)});for(let i=0;i<60&&!f();i++)await new Promise(r=>setTimeout(r,250));const el=f();el?.click();return !!el})()`);
  console.log("click", c, ok);
  await wait(2500);
}
if (scrollTo) console.log("scroll", await evalJs(`(()=>{const el=[...document.querySelectorAll('*')].find(e=>e.textContent.trim()===${JSON.stringify(scrollTo)}&&e.children.length===0);el?.scrollIntoView({block:'start'});window.scrollBy(0,-140);return !!el})()`));
await wait(1200);
const shot = await send("Page.captureScreenshot", { format: "png" });
writeFileSync(out, Buffer.from(shot.result.data, "base64"));
console.log("wrote", out);
ws.close(); done();
