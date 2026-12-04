// A pool's numbers as people read them: everything in its quote token (USDC), the price as base in quote (WETH in
// USDC), from the indexer's raw units (apps/indexer/src/api/index.ts `/pools`). Volume and fees count one side per
// swap (the input), valued at today's price; fee APR is an estimate over the history actually covered.

import { toNumber } from "@/lib/format";
import type { PoolStats, PoolWindowKey } from "@/lib/indexer";
import { type PriceFrame, frameFor, priceAt } from "@/lib/price";
import type { ChainConfig, Pool } from "@/modes/testnet";

export const WINDOW_S: Record<PoolWindowKey, number> = { "1d": 86_400, "1w": 7 * 86_400, "1m": 30 * 86_400 };
export const WINDOW_LABEL: Record<PoolWindowKey, string> = { "1d": "24 h", "1w": "7 days", "1m": "30 days" };

/** Every pool on a chain we can name (its key and label), the demo and trigger pools and Try's, once each. */
export function knownPools(chain: ChainConfig): Pool[] {
  return [...chain.pools, ...chain.tryPools].filter((p, i, all) => all.findIndex((q) => q.id.toLowerCase() === p.id.toLowerCase()) === i);
}

export type PoolView = {
  chain: ChainConfig;
  pool: Pool;
  frame: PriceFrame;
  fee: string;
  price: number | null;
  tvl: number | null;
  /** the active range's share of liquidity isn't priced; the pool's in-range liquidity in raw units */
  liquidity: bigint;
  volume: number | null;
  fees: number | null;
  swaps: number | null;
  /** fee APR (%), or null with why */
  apr: number | null;
  aprWhy: string | null;
  /** seconds of history behind the window's numbers */
  covered: number;
  rules: number | null;
  stats: PoolStats | null;
};

export const feeTier = (fee: number) => (fee >= 0x800000 ? "dynamic" : `${(fee / 10_000).toFixed(2)}%`);

/** `stats` null: the indexer has no row for it (down, or catching up): the price can still come from the chain. */
export function poolView(chain: ChainConfig, pool: Pool, stats: PoolStats | null, window: PoolWindowKey, now: number, liveTick?: number): PoolView {
  const frame = frameFor(chain, pool.key.currency0, pool.key.currency1)!;
  const tick = liveTick ?? stats?.tick;
  const price = tick != null ? priceAt(frame, tick) : null;
  const [d0, d1] = [frame.dec0, frame.dec1];
  // token0/token1 → base/quote: the stable token is token0 on both testnets, so the frame is inverted there
  const inQuote = (raw0: string, raw1: string) => {
    if (price == null) return null;
    const a0 = toNumber(raw0, d0);
    const a1 = toNumber(raw1, d1);
    const [base, quote] = frame.inverted ? [a1, a0] : [a0, a1];
    return quote + base * price;
  };
  const w = stats?.windows[window];
  const tvl = stats ? inQuote(stats.tvl0, stats.tvl1) : null;
  const volume = w ? inQuote(w.in0, w.in1) : null;
  const fees = w ? inQuote(w.fee0, w.fee1) : null;
  const since = stats?.historySince ? Number(stats.historySince) : null;
  const covered = since ? Math.min(WINDOW_S[window], Math.max(0, now - since)) : 0;
  let apr: number | null = null;
  let aprWhy: string | null = null;
  if (!stats) aprWhy = "no stats";
  else if (covered < 86_400) aprWhy = "under a day of history";
  else if (!tvl) aprWhy = "no liquidity";
  else apr = ((fees ?? 0) / tvl) * ((365 * 86_400) / covered) * 100;
  return {
    chain,
    pool,
    frame,
    fee: feeTier(pool.key.fee),
    price,
    tvl,
    liquidity: stats ? BigInt(stats.liquidity) : 0n,
    volume,
    fees,
    swaps: w ? w.swaps : null,
    apr,
    aprWhy,
    covered,
    rules: stats?.rulesWatching ?? null,
    stats,
  };
}

/** A window's name as a figure can claim it: "7 days", or "since 08:42" / "last 3 days" while our history is shorter
 *  than the window (Mainnet's index starts at its deploy), so no figure claims a week it doesn't hold. */
export function windowLabel(window: PoolWindowKey, covered: number) {
  // non-breaking spaces: "since 08:42" never splits across two lines
  if (!(covered > 0 && covered < WINDOW_S[window])) return WINDOW_LABEL[window];
  // under a day, when our history starts (local time) says it exactly and stays short in a column header
  if (covered < 86_400) {
    const t = new Date(Date.now() - covered * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    return `since\u00a0${t}`;
  }
  return `last\u00a0${span(covered).replaceAll(" ", "\u00a0")}`;
}

/** Why a window's figures cover less than the window: the index began inside it. Null once it holds the whole window. */
export function historyNote(window: PoolWindowKey, covered: number) {
  if (!(covered > 0 && covered < WINDOW_S[window])) return null;
  const at = new Date(Date.now() - covered * 1000);
  const today = new Date().toDateString() === at.toDateString();
  const when = `${today ? "" : `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} `}${at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}${today ? " today" : ""}`;
  return `Our index began at ${when}, so volume, fees and fee APR count from then, not the full ${WINDOW_LABEL[window]}.`;
}

/** "2 days", "9 h", "1 h 20 min": how much history a number stands on. */
export function span(seconds: number) {
  if (seconds >= 2 * 86_400) return `${Math.floor(seconds / 86_400)} days`;
  if (seconds >= 86_400) return "1 day";
  if (seconds >= 6 * 3600) return `${Math.floor(seconds / 3600)} h`;
  // under six hours the minutes matter: "1 h 20 min", not "1 h", beside a price line that shows 80 minutes
  if (seconds >= 3600) {
    const m = Math.floor((seconds % 3600) / 60);
    return m ? `${Math.floor(seconds / 3600)} h ${m} min` : `${Math.floor(seconds / 3600)} h`;
  }
  return `${Math.max(1, Math.floor(seconds / 60))} min`;
}
