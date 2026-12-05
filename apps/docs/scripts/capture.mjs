// Screenshot a page at true size in headless Chrome, after pressing buttons by their text (a tab, a window, a
// toggle): what the DevTools tools can't do at 1:1, since that Chrome zooms localhost to 67 % and canvas charts then
// draw their labels 1.5x too large.
// usage: node apps/docs/scripts/capture.mjs <url> <width> <height> <dark|light> <out.png> ["Button,Other button"] [scroll-to text]
// A width under 500 shoots a phone (mobile viewport, 2x), e.g. 390 844. BLOCK="*indexer*" fails matching requests.
// TYPE="weth" types into the focused field after the clicks (a search); KEY="/" presses a key first (opens search);
// FILL="4476" replaces the focused field's text after the clicks and then leaves the field (click a field's label to
// focus it), e.g. a level typed past the market; HOVER="Copy" rests the pointer on that link or button last (a tab's
// hover menu).
// Clicks match a button, radio, tab, menu item, switch, label or link by its whole text or aria-label, and press it with
// the mouse; a link that leaves the page is followed. A click written "type:0.5" types into the focused field instead,
// so a flow can type mid-way (an amount, then Next) before its later clicks.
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
// the first-visit walkthrough would sit over every shot: off, unless TOUR=1 asks for it
if (!process.env.TOUR) await send("Page.addScriptToEvaluateOnNewDocument", { source: "try { localStorage.setItem('tsuneni.tour.off', '1') } catch {}" });
await send("Page.navigate", { url });
// WAIT=<ms>: longer for a state that comes after retries (a lookup's error shows after React Query's three)
await wait(+(process.env.WAIT ?? 8000));
const evalJs = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
if (process.env.KEY) {
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: process.env.KEY, text: type === "keyDown" ? process.env.KEY : undefined });
  await wait(1200);
}
// A click is a real press at the element's centre (menus open on pointer-down, which el.click() never sends); an element
// covered by something else, or off screen, gets el.click() instead.
for (const c of clicks.split(",").filter(Boolean)) {
  if (c.startsWith("type:")) {
    await send("Input.insertText", { text: c.slice(5) });
    console.log("type", c.slice(5));
    await wait(+(process.env.CLICK_WAIT ?? 2500));
    continue;
  }
  const at = await evalJs(`(async()=>{const f=()=>[...document.querySelectorAll('button,[role=radio],[role=tab],[role=menuitem],[role=switch],label,a[href]')].find(e=>e.textContent.trim()===${JSON.stringify(c)}||e.getAttribute('aria-label')===${JSON.stringify(c)});for(let i=0;i<60&&!f();i++)await new Promise(r=>setTimeout(r,250));const el=f();if(!el)return null;el.scrollIntoView({block:'nearest'});const r=el.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;const top=document.elementFromPoint(x,y);if(top&&(el===top||el.contains(top)))return {x,y};el.click();return {clicked:true}})()`);
  if (at && !at.clicked) {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
  }
  console.log("click", c, at ? (at.clicked ? "el.click()" : "pressed") : false);
  // CLICK_WAIT / SHOT_WAIT (ms): shorter to catch a passing state (a ring that fades after a press)
  await wait(+(process.env.CLICK_WAIT ?? 2500));
}
if (process.env.TYPE) {
  await send("Input.insertText", { text: process.env.TYPE });
  await wait(2500);
}
// FILL: select what the focused field holds, type over it as a person would, then leave the field (its blur checks run)
if (process.env.FILL) {
  await evalJs("document.activeElement?.select?.()");
  await send("Input.insertText", { text: process.env.FILL });
  await wait(600);
  await evalJs("document.activeElement?.blur?.()");
  await wait(1500);
}
// HOVER="Copy": rest the pointer on the link or button with that text (a tab's menu)
if (process.env.HOVER) {
  const pt = await evalJs(`(()=>{const el=[...document.querySelectorAll('a,button')].find(e=>e.textContent.trim()===${JSON.stringify(process.env.HOVER ?? "")});if(!el)return null;const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  if (pt) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: pt.x, y: pt.y });
  console.log("hover", process.env.HOVER, !!pt);
  await wait(1500);
}
if (scrollTo) console.log("scroll", await evalJs(`(()=>{const el=[...document.querySelectorAll('*')].find(e=>e.textContent.trim()===${JSON.stringify(scrollTo)}&&e.children.length===0);el?.scrollIntoView({block:'start'});window.scrollBy(0,-140);return !!el})()`));
await wait(+(process.env.SHOT_WAIT ?? 1200));
// EVAL=<expression>: prints what it returns (JSON) just before the shot, to measure what the shot shows
if (process.env.EVAL) console.log("eval", JSON.stringify(await evalJs(process.env.EVAL)));
const shot = await send("Page.captureScreenshot", { format: "png" });
writeFileSync(out, Buffer.from(shot.result.data, "base64"));
console.log("wrote", out, "at", await evalJs("location.href"));
ws.close(); done();
