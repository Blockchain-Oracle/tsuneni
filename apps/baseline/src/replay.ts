// What a second is worth, in market prices: a replay of real 1-second ETH prices.
//
// A stop-loss (an Exit below a price) acts when its action lands, not the moment the price crossed. For every second in
// which ETH fell through a round price level it had stayed above for the whole previous hour (a level set in advance and
// hit for the first time), this compares ETH's spot price at that second with its price 1, 2, 7, 12, 30 and 60 seconds
// later: how far the market moved while the stop waited, recoveries included. The same crossings in both directions give
// the share whose price moved past a re-range's drift bound in that time. This is a spot-price proxy (Binance's
// one-second closes), not a pool's executable exit price, and not a model of a position's inventory, fees or slippage.
//
// Data: Binance's public 1-second klines for ETHUSDT (GET /api/v3/klines, interval=1s, 1,000 rows a call), the close of
// each second. Cached in apps/baseline/.cache. Output: packages/shared/latency/price-replay.json.
//
//   node src/replay.ts            (DAYS=30 by default; END=YYYY-MM-DD, the day after the window, defaults to today UTC)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../..");
const cacheDir = join(here, "../.cache");

const DAYS = Number(process.env.DAYS ?? 30);
const end = process.env.END ? Date.parse(`${process.env.END}T00:00:00Z`) : Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
const start = end - DAYS * 86_400_000;
const SECONDS = DAYS * 86_400;
const SYMBOL = "ETHUSDT";
const HOST = process.env.KLINES_HOST ?? "https://api.binance.com"; // Binance's public REST (market data needs no key)

const LATENCIES = [1, 2, 7, 12, 30, 60]; // seconds after the crossing
const LEVEL_USD = 5; // round levels every $5
const FRESH_S = 3_600; // the price stayed above the level for this long before crossing
const FAST_PRIOR_S = 60; // "already falling fast": down at least FAST_BPS over the previous minute
const FAST_BPS = 50;
const DRIFT_BPS = [50, 100]; // re-range drift bounds (0.5 %, 1 %)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One close per second over the window (a second with no trades keeps the last close). */
async function closes(): Promise<Float64Array> {
  mkdirSync(cacheDir, { recursive: true });
  const file = join(cacheDir, `${SYMBOL}-1s-${new Date(start).toISOString().slice(0, 10)}-${DAYS}d.f64`);
  if (existsSync(file)) {
    const b = readFileSync(file);
    return new Float64Array(b.buffer, b.byteOffset, b.byteLength / 8);
  }
  const out = new Float64Array(SECONDS).fill(Number.NaN);
  const calls = Math.ceil(SECONDS / 1000);
  // a few calls at a time (each returns 1,000 seconds; Binance allows far more weight a minute than this uses)
  let next = 0;
  let done = 0;
  const worker = async () => {
    for (let i = next++; i < calls; i = next++) {
      const from = start + i * 1_000_000;
      const url = `${HOST}/api/v3/klines?symbol=${SYMBOL}&interval=1s&limit=1000&startTime=${from}&endTime=${Math.min(from + 999_999, end - 1)}`;
      let rows: [number, string, string, string, string][] | null = null;
      for (let attempt = 0; attempt < 5 && !rows; attempt++) {
        const res = await fetch(url).catch(() => null);
        if (res?.ok) rows = (await res.json()) as typeof rows;
        else await sleep(2_000 * (attempt + 1));
      }
      if (!rows) throw new Error(`klines failed at ${new Date(from).toISOString()}`);
      for (const r of rows) {
        const s = Math.round((r[0] - start) / 1000);
        if (s >= 0 && s < SECONDS) out[s] = Number(r[4]);
      }
      if (++done % 100 === 0) console.log(`${done}/${calls} calls`);
      await sleep(50);
    }
  };
  await Promise.all(Array.from({ length: Number(process.env.CONCURRENCY ?? 6) }, worker));
  console.log(`${calls}/${calls} calls`);
  writeFileSync(file, Buffer.from(out.buffer));
  return out;
}

function pct(xs: number[], p: number) {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return Number.NaN;
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]!;
}
const round = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d;

/** Sliding minimum and maximum of the previous `w` seconds (monotonic deques), as arrays indexed by second. */
function windowExtremes(p: Float64Array, w: number) {
  const min = new Float64Array(p.length).fill(Number.NaN);
  const max = new Float64Array(p.length).fill(Number.NaN);
  const qmin: number[] = [];
  const qmax: number[] = [];
  let hmin = 0;
  let hmax = 0;
  for (let t = 0; t < p.length; t++) {
    // the window for t is [t - w, t - 1]
    if (t >= 1) {
      const i = t - 1;
      while (qmin.length > hmin && p[qmin[qmin.length - 1]!]! >= p[i]!) qmin.pop();
      qmin.push(i);
      while (qmax.length > hmax && p[qmax[qmax.length - 1]!]! <= p[i]!) qmax.pop();
      qmax.push(i);
      while (qmin[hmin]! < t - w) hmin++;
      while (qmax[hmax]! < t - w) hmax++;
    }
    if (t >= w) {
      min[t] = p[qmin[hmin]!]!;
      max[t] = p[qmax[hmax]!]!;
    }
  }
  return { min, max };
}

const p = await closes();
let missing = 0;
for (let t = 0; t < p.length; t++) {
  if (Number.isNaN(p[t])) {
    missing++;
    if (t > 0) p[t] = p[t - 1]!;
  }
}
if (Number.isNaN(p[0])) throw new Error("the window's first second has no price");

const { min, max } = windowExtremes(p, FRESH_S);
const last = LATENCIES[LATENCIES.length - 1]!;

// one crossing per second at most: a fast second can pass several $5 levels, and it's still one moment a stop fires
type Crossing = { t: number; level: number; dir: "down" | "up"; fast: boolean };
const crossings: Crossing[] = [];
for (let t = FRESH_S; t < p.length - last; t++) {
  const a = p[t - 1]!;
  const b = p[t]!;
  if (b < a) {
    // the first level K from the top with b < K <= a, above which the price stayed for the whole previous hour
    for (let k = Math.floor(a / LEVEL_USD) * LEVEL_USD; k > b; k -= LEVEL_USD) {
      if (!(min[t]! >= k)) continue;
      const prior = p[t - FAST_PRIOR_S]!;
      crossings.push({ t, level: k, dir: "down", fast: ((prior - b) / prior) * 1e4 >= FAST_BPS });
      break;
    }
  } else if (b > a) {
    for (let k = Math.ceil(a / LEVEL_USD) * LEVEL_USD; k < b; k += LEVEL_USD) {
      if (!(max[t]! <= k)) continue;
      crossings.push({ t, level: k, dir: "up", fast: false });
      break;
    }
  }
}

/** Signed move after L seconds, in basis points of the price at the crossing (negative = lower). */
const move = (c: Crossing, L: number) => ((p[c.t + L]! - p[c.t]!) / p[c.t]!) * 1e4;

function stopLoss(set: Crossing[]) {
  const perL: Record<string, unknown> = {};
  for (const L of LATENCIES) {
    // what a stop that sells L seconds late gets, relative to the crossing (positive = sold lower)
    const late = set.map((c) => -move(c, L));
    const mean = late.reduce((s, x) => s + x, 0) / (late.length || 1);
    perL[L] = {
      // the share of stops that would have sold higher by waiting (the price came back within L)
      recoveredPct: round((late.filter((x) => x < 0).length / (late.length || 1)) * 100, 1),
      meanBps: round(mean, 2),
      medianBps: round(pct(late, 50), 2),
      p90Bps: round(pct(late, 90), 1),
      p99Bps: round(pct(late, 99), 1),
      worstBps: round(Math.max(...late), 1),
      // per $10,000 of ETH sold by the stop (1 bp = $1)
      usdPer10k: { mean: round(mean, 2), p90: round(pct(late, 90), 0), p99: round(pct(late, 99), 0) },
    };
  }
  return { n: set.length, perL };
}

const down = crossings.filter((c) => c.dir === "down");
const fast = down.filter((c) => c.fast);
const drift: Record<string, Record<string, number>> = {};
for (const L of LATENCIES) {
  drift[L] = {};
  for (const d of DRIFT_BPS) drift[L]![`over${d}bps`] = round((crossings.filter((c) => Math.abs(move(c, L)) > d).length / crossings.length) * 100, 2);
}

const days = new Set(down.map((c) => Math.floor(c.t / 86_400))).size;
const result = {
  measuredAt: new Date().toISOString(),
  source: `Binance ${SYMBOL} 1-second klines, public REST (${HOST}/api/v3/klines, interval=1s), the close of each second`,
  window: { from: new Date(start).toISOString(), to: new Date(end).toISOString(), days: DAYS, seconds: SECONDS, secondsWithoutTrades: missing },
  method:
    `A stop-loss level is every round $${LEVEL_USD} price. A crossing is a second in which ETH closed below a level it had closed above for the whole previous hour (at most one per second). ` +
    `For each crossing, ETH's spot price ${LATENCIES.join(", ")} seconds later is compared with its price at the crossing: how far the market moved while a stop waited that long ` +
    `(positive = lower, so a stop acting then sells lower; negative = the price came back; 1 bp of $10,000 = $1). "Already falling fast" = down at least ${FAST_BPS / 100}% in the ${FAST_PRIOR_S} seconds before the crossing (known when the rule fires). ` +
    `Drift: the share of crossings in both directions where the price moved more than the bound in that time, the case where a re-range with that drift bound refuses to act. ` +
    `A spot-price proxy from one-second closes (a crossing is known to the second, not within it), not a pool's executable exit: no position inventory, pool depth, fees or slippage are modelled. ` +
    `Seconds without trades keep the previous close.`,
  latencies: LATENCIES,
  levelUsd: LEVEL_USD,
  freshSeconds: FRESH_S,
  stopLoss: { ...stopLoss(down), daysWithCrossings: days },
  fastDrops: { ...stopLoss(fast), priorSeconds: FAST_PRIOR_S, priorDropBps: FAST_BPS },
  drift: { n: crossings.length, boundsBps: DRIFT_BPS, sharePct: drift },
};

const outFile = join(root, "packages/shared/latency/price-replay.json");
writeFileSync(outFile, `${JSON.stringify(result, null, 2)}\n`);
console.log(`${down.length} stop crossings (${fast.length} while already falling fast), ${crossings.length} in both directions, ${missing} seconds without trades`);
for (const L of LATENCIES) {
  const a = (result.stopLoss.perL as Record<number, { meanBps: number; p90Bps: number; p99Bps: number }>)[L]!;
  const f = (result.fastDrops.perL as Record<number, { meanBps: number; p90Bps: number; p99Bps: number }>)[L]!;
  console.log(
    `${String(L).padStart(2)} s · all: mean ${a.meanBps} bp, p90 ${a.p90Bps}, p99 ${a.p99Bps} · falling fast: mean ${f.meanBps}, p90 ${f.p90Bps}, p99 ${f.p99Bps} · drift >0.5% ${drift[L]!.over50bps}%`,
  );
}
console.log(`wrote ${outFile}`);
