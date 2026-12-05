// The plan card's 30-day check: ETH's real moves over the last 30 days (Binance ETHUSDT, 5-minute candles), started
// from today's pool price, with each rule played forward in time order. It says what *would* have happened if ETH
// moved like that again: hypothetical, never a forecast. The card's caption says so once; the model reads it as the
// "30-day check (if ETH moves like the last 30 days)" (src/agent/tools.ts). Prices here are the people's price
// (ETH in USDC); the encoders handle which way a pool's ticks run.

import { price as fmtPrice } from "@/lib/format";

const HOSTS = ["https://api.binance.com", "https://data-api.binance.vision"];
const STEP_MS = 5 * 60_000;
const DAYS = 30;
const CACHE_MS = 60 * 60_000;
/** A Binance call returns at most this many candles. */
const PAGE = 1000;
/** Points the card's chart draws (hourly over 30 days). */
const CHART_EVERY = 12;

export type Candle = { t: number; h: number; l: number; c: number };
let cached: { at: number; candles: Candle[] } | null = null;
let loading: Promise<Candle[]> | null = null;

async function page(from: number, to: number): Promise<Candle[]> {
  let last: unknown;
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/api/v3/klines?symbol=ETHUSDT&interval=5m&limit=${PAGE}&startTime=${from}&endTime=${to}`, { signal: AbortSignal.timeout(8_000) });
      if (!res.ok) throw new Error(`klines ${res.status}`);
      const rows = (await res.json()) as [number, string, string, string, string][];
      return rows.map((r) => ({ t: r[0], h: Number(r[2]), l: Number(r[3]), c: Number(r[4]) }));
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error("klines failed");
}

/** The last 30 days of 5-minute candles, read once an hour. */
export async function candles(): Promise<Candle[]> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.candles;
  loading ??= (async () => {
    const end = Date.now();
    const start = end - DAYS * 86_400_000;
    const starts: number[] = [];
    for (let t = start; t < end; t += PAGE * STEP_MS) starts.push(t);
    const pages = await Promise.all(starts.map((s) => page(s, Math.min(s + PAGE * STEP_MS - 1, end))));
    const all = pages.flat().sort((a, b) => a.t - b.t);
    cached = { at: Date.now(), candles: all };
    return all;
  })().finally(() => {
    loading = null;
  });
  return loading;
}

/** ETH's last 30 days replayed from today's pool price: the first candle starts at `market`, and every later one
 *  moves from it as ETH moved (a level is then tested against "if ETH moves like that again, starting now"). */
export function scaled(all: Candle[], market: number): Candle[] {
  const k = market / all[0]!.c;
  // and in time from now on, so the card's chart reads forward from today
  const shift = Date.now() - all[0]!.t;
  return all.map((x) => ({ t: x.t + shift, h: x.h * k, l: x.l * k, c: x.c * k }));
}

export type Marker = { t: number; price: number; label: string; tone: "up" | "down" | "neutral" };
export type Check = { lines: string[]; markers: Marker[] };

/** ETH's price in the replay's sentences, written as every price on screen. */
const fmt = (x: number) => fmtPrice(x);
/** Which day of the replay a candle falls on (1 = the first day from now). */
const dayN = (path: Candle[], i: number) => Math.floor((path[i]!.t - path[0]!.t) / 86_400_000) + 1;
const after = (path: Candle[], i: number, ms: number) => path[Math.min(path.length - 1, i + Math.round(ms / STEP_MS))]!;

/** A level reached, from candle `from` on: the first candle whose low (falls) or high (rises) touches it. */
function firstTouch(path: Candle[], from: number, level: number, dir: "falls" | "rises"): number {
  for (let i = from; i < path.length; i++) if (dir === "falls" ? path[i]!.l <= level : path[i]!.h >= level) return i;
  return -1;
}

/** Whichever of two levels comes first; a candle that spans both is "order unknown" (5 minutes can't say which). */
function firstOfTwo(path: Candle[], from: number, fall: number, rise: number): { i: number; which: "falls" | "rises" | "unknown" } {
  for (let i = from; i < path.length; i++) {
    const f = path[i]!.l <= fall;
    const r = path[i]!.h >= rise;
    if (f && r) return { i, which: "unknown" };
    if (f) return { i, which: "falls" };
    if (r) return { i, which: "rises" };
  }
  return { i: -1, which: "unknown" };
}

/** A trail: the best (or, for a buy, the low) moves with the price; it acts when the price turns `pct` from it. The
 *  turn is checked against the best before this candle, then the best moves (a candle's order inside is unknown). */
function trailTouch(path: Candle[], from: number, pct: number, side: "sell" | "buy"): { i: number; at: number } {
  let ref = path[from]?.c ?? 0;
  for (let i = from; i < path.length; i++) {
    const x = path[i]!;
    if (side === "sell") {
      const stop = ref * (1 - pct / 100);
      if (x.l <= stop) return { i, at: stop };
      ref = Math.max(ref, x.h);
    } else {
      const lvl = ref * (1 + pct / 100);
      if (x.h >= lvl) return { i, at: lvl };
      ref = Math.min(ref, x.l);
    }
  }
  return { i: -1, at: 0 };
}


/** A sell or buy at one level, or whichever of two, or a trail; with a protect step after a buy. */
export function checkOrder(path: Candle[], o: { side: "sell" | "buy"; at?: number; fallsTo?: number; risesTo?: number; trailPct?: number; dir?: "falls" | "rises"; then?: { fallsTo: number; risesTo: number } }): Check {
  const verb = o.side === "sell" ? "sell" : "buy";
  const markers: Marker[] = [];
  const lines: string[] = [];
  let hit = -1;
  let at = 0;
  if (o.trailPct) {
    const r = trailTouch(path, 0, o.trailPct, o.side);
    hit = r.i;
    at = r.at;
  } else if (o.fallsTo && o.risesTo) {
    const r = firstOfTwo(path, 0, o.fallsTo, o.risesTo);
    hit = r.i;
    if (r.which === "unknown" && hit >= 0) {
      lines.push(`In the replay both prices are crossed within 5 minutes on day ${dayN(path, hit)}: which comes first can't be told.`);
      markers.push({ t: path[hit]!.t, price: path[hit]!.c, label: "Either", tone: "neutral" });
      return { lines, markers };
    }
    at = r.which === "falls" ? o.fallsTo : o.risesTo;
  } else if (o.at && o.dir) {
    hit = firstTouch(path, 0, o.at, o.dir);
    at = o.at;
  }
  if (hit < 0) {
    lines.push(`In the replay it never acts: ETH stays within ${fmt(Math.min(...path.map((x) => x.l)))}–${fmt(Math.max(...path.map((x) => x.h)))}.`);
    return { lines, markers };
  }
  // one meaning per colour on the card: a buy is green, a sell red (a take profit too)
  const tone = o.side === "sell" ? "down" : "up";
  markers.push({ t: path[hit]!.t, price: at, label: o.side === "sell" ? "Sell" : "Buy", tone });
  // one line per step, without the level again (the title, the outcome and the chart already say it)
  const first = `In the replay it ${verb}s on day ${dayN(path, hit)}`;
  if (o.then && o.side === "buy") {
    const r = firstOfTwo(path, hit + 1, o.then.fallsTo, o.then.risesTo);
    if (r.i < 0) lines.push(`${first}; then neither its take profit nor its stop acts.`);
    else if (r.which === "unknown") lines.push(`${first}; then both its prices are crossed within 5 minutes on day ${dayN(path, r.i)}.`);
    else {
      const p = r.which === "falls" ? o.then.fallsTo : o.then.risesTo;
      markers.push({ t: path[r.i]!.t, price: p, label: r.which === "falls" ? "Stop" : "Profit", tone: "down" });
      lines.push(`${first}, then ${r.which === "falls" ? "the stop" : "the take profit"} sells on day ${dayN(path, r.i)}.`);
    }
  } else lines.push(`${first}; three days later ETH is at ${fmt(after(path, hit, 3 * 86_400_000).c)}.`);
  return { lines, markers };
}

/** A recurring buy or sell: each one at that candle's close, from one interval after saving. */
export function checkRecurring(path: Candle[], o: { side: "buy" | "sell"; times: number; intervalMs: number }): Check {
  const fills: Candle[] = [];
  for (let k = 1; k <= o.times; k++) {
    const i = Math.round((k * o.intervalMs) / STEP_MS);
    if (i >= path.length) break;
    fills.push(path[i]!);
  }
  if (!fills.length) return { lines: [`The first one runs after the 30 days the replay covers.`], markers: [] };
  const start = path[0]!.c;
  const avg = fills.reduce((s, x) => s + x.c, 0) / fills.length;
  const now = path[path.length - 1]!.c;
  return {
    lines: [`${fills.length === o.times ? `All ${o.times}` : `${fills.length} of ${o.times}`} run in the replay, at ${fmt(avg)} on average (${fmt(start)} today, ${fmt(now)} on day 30).`],
    markers: fills.slice(0, 40).map((x) => ({ t: x.t, price: x.c, label: o.side === "buy" ? "Buy" : "Sell", tone: o.side === "buy" ? ("up" as const) : ("down" as const) })),
  };
}

/** Keep a mix: checked at most every `everyMs`; off by more than the band, it trades back to the split. */
export function checkMix(path: Candle[], o: { quotePct: number; offByPct: number; everyMs: number; startQuotePct: number }): Check {
  const target = o.quotePct / 100;
  let base = (1 - o.startQuotePct / 100) / path[0]!.c;
  let quote = o.startQuotePct / 100;
  let last = -Infinity;
  const markers: Marker[] = [];
  for (const x of path) {
    if (x.t - last < o.everyMs) continue;
    const total = base * x.c + quote;
    const share = quote / total;
    if (Math.abs(share - target) * 100 > o.offByPct) {
      markers.push({ t: x.t, price: x.c, label: share > target ? "Buy" : "Sell", tone: share > target ? "up" : "down" });
      quote = total * target;
      base = (total * (1 - target)) / x.c;
      last = x.t;
    }
  }
  return { lines: [`In the replay it trades ${markers.length} time${markers.length === 1 ? "" : "s"} to keep the split.`], markers: markers.slice(0, 40) };
}

/** Follow the price: out past an edge (plus the buffer), it moves the same width of range onto the price. */
export function checkKeep(path: Candle[], o: { lower: number; upper: number; bufferPct: number; maxPerDay: number }): Check {
  const width = o.upper / o.lower;
  let lo = o.lower;
  let hi = o.upper;
  const markers: Marker[] = [];
  const perDay = new Map<number, number>();
  for (const x of path) {
    const out = x.l < lo * (1 - o.bufferPct / 100) || x.h > hi * (1 + o.bufferPct / 100);
    if (!out) continue;
    const d = Math.floor(x.t / 86_400_000);
    if ((perDay.get(d) ?? 0) >= o.maxPerDay) continue;
    perDay.set(d, (perDay.get(d) ?? 0) + 1);
    markers.push({ t: x.t, price: x.c, label: "Re-range", tone: "neutral" });
    lo = x.c / Math.sqrt(width);
    hi = x.c * Math.sqrt(width);
  }
  return { lines: [`In the replay it moves the range ${markers.length} time${markers.length === 1 ? "" : "s"}, each paid from your gas budget.`], markers: markers.slice(0, 60) };
}

/** The chart's line: one close an hour. */
export const chartPath = (path: Candle[]) => path.filter((_, i) => i % CHART_EVERY === 0 || i === path.length - 1).map((x) => ({ t: x.t, price: x.c }));
