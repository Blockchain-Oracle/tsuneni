// For each path × width: does the page scroll sideways, and which elements stick out past the viewport (the top 4)?
// usage: [WIDTHS=390,640,768,900,1024,1280,1440] node apps/docs/scripts/overflow.mjs <base url> <path> [path…]
// "ok" with elements listed = they stick out inside a scroller or a clipped box (a tab row, a 404 label): look at them.
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
const [base, ...paths] = process.argv.slice(2);
const widths = (process.env.WIDTHS ?? "390,640,768,900,1024,1280,1440").split(",").map(Number);
const CH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const port = 9800 + Math.floor(Math.random() * 100);
const proc = spawn(CH, ["--headless=new", `--remote-debugging-port=${port}`, "--hide-scrollbars", "--window-size=1440,900", `--user-data-dir=${join(tmpdir(), `tsuneni-overflow-${port}`)}`, "about:blank"], { stdio: "ignore" });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ver; for (let i = 0; i < 50; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (ver.length) break; } catch {} await wait(200); }
const ws = new WebSocket(ver.find((p) => p.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send("Page.enable");
// the first-visit walkthrough would sit over every shot: off, unless TOUR=1 asks for it
if (!process.env.TOUR) await send("Page.addScriptToEvaluateOnNewDocument", { source: "try { localStorage.setItem('tsuneni.tour.off', '1') } catch {}" });
for (const p of paths) {
  for (const w of widths) {
    const phone = w < 500;
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
    await send("Page.navigate", { url: base + p });
    await wait(5000);
    const r = await ev(`(()=>{const cw=document.documentElement.clientWidth;const out=[...document.querySelectorAll('body *')].filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.right>cw+1&&getComputedStyle(e).position!=='fixed'}).filter(e=>!e.closest('[data-slot=chart],canvas,svg'));const top=out.filter(e=>!out.includes(e.parentElement)).slice(0,4).map(e=>(e.tagName+'.'+(e.className?.baseVal??e.className??'').toString().slice(0,50)+' «'+e.textContent.trim().slice(0,24)+'» r='+Math.round(e.getBoundingClientRect().right)));return {iw:innerWidth,cw,sw:document.documentElement.scrollWidth,top}})()`);
    console.log(`${p} @${w}: ${r.sw > r.cw ? "OVERFLOW sw=" + r.sw : "ok"} iw=${r.iw}${r.top.length ? "\n   " + r.top.join("\n   ") : ""}`);
  }
}
ws.close(); proc.kill();
