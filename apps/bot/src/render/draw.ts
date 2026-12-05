// The bot's pictures: drawn with satori (layout to SVG) and resvg (SVG to PNG), in the app's light look: a white page
// with cards a step darker, the vermilion seal, Inter for words and figures (as the app sets both), the real chain and
// token logos,
// and the app's marks (the watch line, the three-leg stopwatch). 1200×630 with large type, so they survive Telegram's
// compression; every picture's numbers are also in its caption.
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { Resvg, initWasm } from "@resvg/resvg-wasm";
import satori from "satori";
import { sealSvg } from "./seal.ts";

export const SIZE = { width: 1200, height: 630 } as const;

/** Tsuneni's light tokens (apps/web/src/app/theme.css, `:root`), with each translucent one laid on white: a light card
 *  reads like the receipt it is, and stands apart from neon-on-black trading bots in a dark chat. */
export const C = {
  bg: "#ffffff", // surface1
  card: "#f9f9f9", // surface2
  raised: "#ffffff",
  muted: "#f2f2f2", // surface3-solid
  line: "#ececec", // surface3
  lineStrong: "#c4c4c4", // a separator that still reads on white (the stopwatch's arrows)
  ink: "#131313", // neutral1
  ink2: "#6a6a6a", // neutral2
  ink3: "#767676", // between neutral2 and neutral3: small labels must survive Telegram's compression (4.5:1)
  signal: "#ff5b2e", // accent1: the brand's lines, notches and dots
  signalInk: "#c43d14", // accent1-ink: brand words on white
  signalSoft: "#fff2ee", // accent2-solid
  up: "#0c8911", // success
  upSoft: "#f1fbf4",
  down: "#d61f45", // critical
  downSoft: "#fdf2f4",
  wait: "#996f01", // warning
  waitSoft: "#fff9e8",
  // Testnet reads green with a wrench, as the app marks it
  testnet: "#0c8911",
  testnetSoft: "#ecf6ec",
  testnetInk: "#06742c", // success-hovered: the strip's words at 20 px need 4.5:1 on its pale green
  testnetLine: "#0c891140",
  seal: "#ff5b2e",
} as const;

/** Words, and figures (big numbers, hashes): one family, as in the app. */
export const SANS = "Inter";
export const MONO = "Inter";
/** One letter in another face: the l of "lREACT" in JetBrains Mono, whose l has a tail, so the token never reads as
 *  "IREACT" (Inter's l is a plain bar, and satori can't switch on Inter's tailed alternate). */
export const TAIL_L = "TailL";

export interface El {
  type: string;
  props: Record<string, unknown>;
}
type Child = El | string | number | null | undefined | false;
export type Style = Record<string, string | number>;

/** Inter's static fonts turn an x between figures into × ("0x1a79" → "0×1a79"), and satori can't turn that feature
 *  off: a hash or address is drawn as two runs split at its "x", so the substitution never sees the figure before it. */
const HEX_X = /(?<=\d)(?=x[0-9a-fA-F])/;
const run = (s: string): El => ({ type: "div", props: { style: { display: "flex" }, children: s } });
const keepX = (c: Child): Child => (typeof c === "string" && HEX_X.test(c) ? { type: "div", props: { style: { display: "flex" }, children: c.split(HEX_X).map(run) } } : c);

/** A box: every box is a flex box, as satori needs for more than one child. */
export function box(style: Style, ...children: Child[]): El {
  return { type: "div", props: { style: { display: "flex", ...style }, children: children.filter((c) => c !== null && c !== undefined && c !== false).map(keepX) } };
}
export const text = (style: Style, s: string | number) => box(style, String(s));
export function img(src: string, size: number, style: Style = {}): El {
  return { type: "img", props: { src, width: size, height: size, style } };
}

const asset = (rel: string) => fileURLToPath(new URL(`../../assets/${rel}`, import.meta.url));
const MIME: Record<string, string> = { png: "image/png", svg: "image/svg+xml" };
const uris = new Map<string, string>();
/** A logo from assets/logos as a data URI (read once). */
export function logo(file: string): string {
  const hit = uris.get(file);
  if (hit) return hit;
  const uri = `data:${MIME[file.split(".").pop() ?? "png"]};base64,${readFileSync(asset(`logos/${file}`)).toString("base64")}`;
  uris.set(file, uri);
  return uri;
}
const SEAL_URI = `data:image/svg+xml,${encodeURIComponent(sealSvg(96, C.bg))}`;
export const sealImg = (size: number) => img(SEAL_URI, size, { borderRadius: Math.round(size * 0.09) });

/** A token's mark: its logo's data URI, or `{ mono }` for a token with no logo (drawn as its letter, as the app does). */
export type Mark = string | { mono: string };
/** A token with no logo: its first letter on a soft disc. */
export function monogram(sym: string, size: number, style: Style = {}): El {
  return box({ width: size, height: size, borderRadius: 999, background: C.muted, color: C.ink2, fontSize: Math.round(size * 0.46), fontWeight: 600, alignItems: "center", justifyContent: "center", ...style }, sym.slice(0, 1).toUpperCase());
}
/** A mark at a size: the logo, or the letter disc. */
export const markImg = (m: Mark, size: number, style: Style = {}): El => (typeof m === "string" ? img(m, size, style) : monogram(m.mono, size));

/** A token or chain logo on a light disc, so dark marks read on ink. */
export function disc(src: Mark, size: number): El {
  return box({ width: size, height: size, borderRadius: 999, background: "#ffffff", border: `2px solid ${C.line}`, alignItems: "center", justifyContent: "center", overflow: "hidden" }, markImg(src, Math.round(size * 0.82), { borderRadius: 999 }));
}

/** The pair's two tokens, overlapped, with the chain's badge. */
export function pair(base: Mark, quote: Mark, chain: string, size = 56): El {
  return box(
    { position: "relative", width: Math.round(size * 1.7), height: size },
    box({ position: "absolute", left: 0, top: 0 }, disc(base, size)),
    box({ position: "absolute", left: Math.round(size * 0.7), top: 0, border: `3px solid ${C.bg}`, borderRadius: 999 }, disc(quote, size - 6)),
    box({ position: "absolute", right: -4, bottom: -4, borderRadius: 6, border: `3px solid ${C.bg}` }, img(chain, Math.round(size * 0.38), { borderRadius: 4 })),
  );
}

export type Tone = "signal" | "up" | "down" | "wait" | "muted";
const TONE: Record<Tone, [string, string]> = {
  signal: [C.signalInk, C.signalSoft],
  up: [C.up, C.upSoft],
  down: [C.down, C.downSoft],
  wait: [C.wait, C.waitSoft],
  muted: [C.ink2, C.muted],
};
/** A status chip, in the app's colours: vermilion for "the rules are on it", green/red for range, amber for waiting. */
export function chip(label: string, tone: Tone, size = 28): El {
  const [fg, bg] = TONE[tone];
  return box({ padding: `${Math.round(size * 0.25)}px ${Math.round(size * 0.55)}px`, borderRadius: 10, background: bg, color: fg, fontSize: size, fontWeight: 500 }, label);
}

/**
 * The watch line (the app's components/marks/watch-line.tsx): a track, the range as a band (green in range, red out),
 * each rule's trigger as a vermilion notch, and the price as a needle; the band's ends labelled.
 */
export function watchLine(o: { low: number; high: number; price: number | null; inRange: boolean; notches?: number[]; notchColor?: string; width: number; fmt: (x: number) => string }): El {
  const values = [o.low, o.high, ...(o.price != null ? [o.price] : []), ...(o.notches ?? [])].filter((v) => Number.isFinite(v) && v > 0);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = (max - min) * 0.14 || max * 0.05;
  const lo = min - pad;
  const hi = max + pad;
  const x = (v: number) => Math.round(((v - lo) / (hi - lo)) * o.width);
  const band = o.inRange ? [C.up, C.upSoft] : [C.wait, C.waitSoft];
  const notch = o.notchColor ?? C.signal;
  // today's price named beside its dot, on the right where there's room, else on the left (the range's own ends are
  // named under the band); a mini line with no labels names nothing
  const now = o.price != null ? o.fmt(o.price) : "";
  const LABEL = 300;
  const nowRight = o.price != null && x(o.price) + 14 + LABEL <= o.width;
  return box(
    { position: "relative", width: o.width, height: 92, flexDirection: "column" },
    box({ position: "absolute", left: 0, right: 0, top: 44, height: 2, background: C.line }),
    box({ position: "absolute", left: x(o.low), width: Math.max(4, x(o.high) - x(o.low)), top: 36, height: 18, borderRadius: 6, background: band[1], border: `2px solid ${band[0]}` }),
    ...(o.notches ?? []).map((n) => box({ position: "absolute", left: x(n) - 2, top: 26, width: 4, height: 38, borderRadius: 2, background: notch })),
    o.price != null ? box({ position: "absolute", left: x(o.price) - 2, top: 18, width: 4, height: 52, background: C.ink }) : null,
    o.price != null ? box({ position: "absolute", left: x(o.price) - 8, top: 8, width: 16, height: 16, borderRadius: 999, border: `3px solid ${C.bg}`, background: o.inRange ? C.ink : C.wait }) : null,
    o.price != null && now
      ? box({ position: "absolute", top: 0, width: LABEL, fontSize: 26, lineHeight: 1, color: C.ink2, ...(nowRight ? { left: x(o.price) + 14 } : { left: x(o.price) - 14 - LABEL, justifyContent: "flex-end" }) }, `Today ${now}`)
      : null,
    box({ position: "absolute", left: Math.max(0, x(o.low) - 140), width: 136, top: 64, justifyContent: "flex-end", fontSize: 26, color: C.ink3 }, o.fmt(o.low)),
    box({ position: "absolute", left: Math.min(o.width - 136, x(o.high) + 4), width: 136, top: 64, fontSize: 26, color: C.ink3 }, o.fmt(o.high)),
  );
}

/**
 * The price over time against the range: time left to right, price up the side, the range as a shaded band, each
 * trigger as a dashed line, the price as a line ending in a dot. An SVG picture (satori draws it as an image).
 */
export function rangeChart(o: { prices: number[]; low: number; high: number; inRange: boolean; triggers?: number[]; width: number; height: number; fmt: (x: number) => string }): El {
  // the scale is the range, its triggers and the price now (with room around them), so a spike earlier in the week
  // can't squeeze the range into a strip; the trace is clipped where it leaves (the card's caption gives the week's low and high)
  const last0 = o.prices.at(-1);
  const core = [o.low, o.high, ...(o.triggers ?? []), ...(last0 != null ? [last0] : [])].filter((v) => Number.isFinite(v) && v > 0);
  const min = Math.min(...core);
  const max = Math.max(...core);
  const pad = (max - min) * 0.3 || max * 0.03;
  const lo = min - pad;
  const hi = max + pad;
  const W = o.width - 120; // room for the price labels on the right
  const H = o.height;
  // a clipped edge gets a strip of headroom for its label ("↑ 8,227.6"), so the label never sits on a trigger line
  const ROOM = 34;
  const top = o.prices.some((p) => p > hi) ? ROOM : 2;
  const bottom = o.prices.some((p) => p < lo) ? ROOM : 2;
  const y = (v: number) => Math.min(H - bottom, Math.max(top, H - bottom - ((v - lo) / (hi - lo)) * (H - top - bottom)));
  const n = o.prices.length;
  // where the week leaves the scale, the trace stops at the edge (a line along it read as a level) and starts again
  // where it comes back; the edge is labelled with how far it went ("↑ 8,227.6")
  const P = o.prices.map((p, i) => ({ x: ((i / Math.max(1, n - 1)) * W).toFixed(1), y: y(p).toFixed(1), off: p > hi ? 1 : p < lo ? -1 : 0 }));
  const runs: { dashed: boolean; pts: string[] }[] = [];
  for (let i = 1; i < n; i++) {
    const a = P[i - 1]!;
    const b = P[i]!;
    const dashed = a.off !== 0 && a.off === b.off;
    if (runs.at(-1)?.dashed !== dashed) runs.push({ dashed, pts: [`${a.x},${a.y}`] });
    runs.at(-1)!.pts.push(`${b.x},${b.y}`);
  }
  const band = o.inRange ? [C.up, C.upSoft] : [C.wait, C.waitSoft];
  const last = o.prices.at(-1);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${o.width}" height="${H}" viewBox="0 0 ${o.width} ${H}">
<rect x="0" y="${y(o.high).toFixed(1)}" width="${W}" height="${(y(o.low) - y(o.high)).toFixed(1)}" fill="${band[1]}" stroke="${band[0]}" stroke-opacity="0.5" stroke-width="2" rx="4"/>
${(o.triggers ?? []).map((t) => `<line x1="0" x2="${W}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" stroke="${C.signal}" stroke-width="2.5" stroke-dasharray="8 7"/>`).join("")}
${runs.filter((r) => !r.dashed).map((r) => `<polyline points="${r.pts.join(" ")}" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`).join("")}
${last != null ? `<circle cx="${W}" cy="${y(last).toFixed(1)}" r="7" fill="${o.inRange ? C.ink : C.wait}" stroke="${C.bg}" stroke-width="3"/>` : ""}
</svg>`;
  // labels are drawn by satori (text inside an SVG image wouldn't get the font); a trigger's label wins over a range
  // edge's when they'd touch, and labels never stack on each other
  const placed: number[] = [];
  const tags: El[] = [];
  const put = (v: number, color: string, weight: number) => {
    const top = Math.round(y(v)) - 16;
    if (placed.some((t) => Math.abs(t - top) < 32)) return;
    placed.push(top);
    tags.push(box({ position: "absolute", left: W + 14, top, fontSize: 26, color, fontWeight: weight }, o.fmt(v)));
  };
  for (const t of o.triggers ?? []) put(t, C.signalInk, 500);
  put(o.high, C.ink3, 400);
  put(o.low, C.ink3, 400);
  // the week's extreme past each clipped edge, above (or below) where it left the scale
  for (const side of [1, -1] as const) {
    const out = o.prices.map((p, i) => [p, i] as const).filter(([p]) => (side === 1 ? p > hi : p < lo));
    if (!out.length) continue;
    const [peak, at] = out.reduce((m, c) => ((side === 1 ? c[0] > m[0] : c[0] < m[0]) ? c : m));
    const left = Math.max(0, Math.min(W - 170, (at / Math.max(1, n - 1)) * W - 60));
    tags.push(box({ position: "absolute", left, top: side === 1 ? 0 : H - 30, fontSize: 24, color: C.ink3 }, `${side === 1 ? "↑" : "↓"} ${o.fmt(peak)}`));
  }
  return box(
    { position: "relative", width: o.width, height: H },
    { type: "img", props: { src: `data:image/svg+xml,${encodeURIComponent(svg)}`, width: o.width, height: H, style: { position: "absolute", left: 0, top: 0 } } },
    ...tags,
  );
}

/** The loop stopwatch: the time in condensed numerals, a dot per leg (swap · Reactive · callback), filled when known. */
export function stopwatch(ms: number | null, legs: [boolean, boolean, boolean], size = 96, precision: "ms" | "s" = "ms"): El {
  const t = ms == null ? "—" : precision === "s" ? `≈ ${(ms / 1000).toFixed(0)} s` : `${(ms / 1000).toFixed(1)} s`;
  const names = ["swap", "Reactive", "callback"] as const;
  return box(
    { flexDirection: "column", gap: 12 },
    box({ fontFamily: MONO, fontSize: size, fontWeight: 500, letterSpacing: -4, lineHeight: 1 }, t),
    box(
      { gap: 10, fontSize: Math.max(26, Math.round(size * 0.24)), color: C.ink3, alignItems: "center" },
      ...names.flatMap((n, i) => [
        ...(i ? [box({ color: C.lineStrong }, "→")] : []),
        box({ color: legs[i] ? C.ink2 : C.ink3 }, legs[i] ? n : `${n} (indexing)`),
      ]),
    ),
  );
}

/** The wrench the app marks Testnet with (lucide's, ISC). */
const WRENCH = "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z";
export const wrench = (size: number, color: string) =>
  img(`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${WRENCH}"/></svg>`)}`, size);

/** The page every picture sits on: the slim Testnet strip across the top (the app's mode rule), the seal and
 *  "Tsuneni" with what this is, and what sits top right (a chain, a time). */
export function stage(o: { title?: string; testnet: boolean; right?: Child }, ...body: Child[]): El {
  return box(
    { width: "100%", height: "100%", flexDirection: "column", color: C.ink, fontFamily: SANS, background: C.bg },
    o.testnet
      ? // the app's Testnet mark: a pale green band, the wrench, the mode, then what it means for the numbers
        box(
          { height: 40, background: C.testnetSoft, borderBottom: `2px solid ${C.testnetLine}`, alignItems: "center", justifyContent: "center", gap: 10, fontSize: 20, color: C.testnetInk },
          wrench(20, C.testnet),
          box({ fontWeight: 600 }, "Testnet"),
          // separate boxes: bare strings side by side merge into one text run ("·test")
          box({}, "·"),
          box({}, "test funds, test prices"),
        )
      : null,
    box(
      { flex: 1, flexDirection: "column", justifyContent: "space-between", padding: "34px 56px 40px" },
      box(
        { alignItems: "center", justifyContent: "space-between" },
        box({ alignItems: "center", gap: 14, fontSize: 30, fontWeight: 600 }, sealImg(42), "Tsuneni", o.title ? box({ color: C.ink3, fontWeight: 400 }, `· ${o.title}`) : null),
        o.right ?? null,
      ),
      ...body,
    ),
  );
}

/** A chain's logo and name, for a card's top right. */
export const chainTag = (logoUri: string, name: string) => box({ alignItems: "center", gap: 10, fontSize: 28, color: C.ink2 }, img(logoUri, 34, { borderRadius: 6 }), name);

let ready: Promise<{ fonts: { name: string; data: Buffer; weight: 400 | 500 | 600; style: "normal" }[] }> | null = null;
function engine() {
  ready ??= (async () => {
    await initWasm(await readFile(createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")));
    const f = (file: string) => readFile(asset(`fonts/${file}`));
    return {
      fonts: [
        { name: SANS, data: await f("Inter-Regular.ttf"), weight: 400 as const, style: "normal" as const },
        { name: SANS, data: await f("Inter-Medium.ttf"), weight: 500 as const, style: "normal" as const },
        { name: SANS, data: await f("Inter-SemiBold.ttf"), weight: 600 as const, style: "normal" as const },
        { name: TAIL_L, data: await f("JetBrainsMono-Medium.ttf"), weight: 500 as const, style: "normal" as const },
      ],
    };
  })();
  return ready;
}

/** A picture as PNG bytes. */
export async function png(root: El, size: { width: number; height: number } = SIZE): Promise<Buffer> {
  const { fonts } = await engine();
  const svg = await satori(root as never, { ...size, fonts });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: size.width } }).render().asPng());
}

/** An SVG document as PNG bytes (the profile photo). */
export async function svgPng(svg: string, width: number): Promise<Buffer> {
  await engine();
  return Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng());
}
