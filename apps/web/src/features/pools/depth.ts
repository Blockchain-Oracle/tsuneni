// A pool's depth, from its ranges: the base each tick-spacing step above today's price holds (asks: what a buyer can
// take before the price passes that level) and the quote each step below holds (bids). Concentrated liquidity holds
// token0 above the price and token1 below it; the frame turns that into base and quote, so an inverted pool (USDC as
// token0) reads the same way round. Amounts follow Uniswap's formulas for a range at liquidity L:
//   token0 between √a and √b = L · (1/√a − 1/√b),   token1 = L · (√b − √a)     (√ prices in raw token1 per token0)

import { type PriceFrame, priceAt } from "@/lib/price";

type Range = { lower: number; upper: number; liquidity: string };
/** One level of the book: its price (the step's far edge), the base it holds, that in quote, and the running base. */
export type DepthLevel = { price: number; amount: number; total: number; cumulative: number };
export type Depth = { asks: DepthLevel[]; bids: DepthLevel[]; mid: number; spread: number | null };

const sqrtAt = (tick: number) => Math.pow(1.0001, tick / 2);

/** The liquidity active at each tick, from the ranges' edges (each adds L at its lower tick, takes it at its upper):
 *  `at(tick)` is the liquidity active just above a tick; `edges` every tick where it changes. */
export function activeLiquidity(ranges: Range[]) {
  const deltas = new Map<number, number>();
  for (const r of ranges) {
    const L = Number(r.liquidity);
    if (!(L > 0) || r.upper <= r.lower) continue;
    deltas.set(r.lower, (deltas.get(r.lower) ?? 0) + L);
    deltas.set(r.upper, (deltas.get(r.upper) ?? 0) - L);
  }
  const edges = [...deltas.keys()].sort((a, b) => a - b);
  const steps: [number, number][] = [];
  let L = 0;
  for (const t of edges) {
    L += deltas.get(t)!;
    steps.push([t, Math.max(0, L)]);
  }
  const at = (tick: number) => {
    let active = 0;
    for (const [t, l] of steps) {
      if (t > tick) break;
      active = l;
    }
    return active;
  };
  return { at, edges };
}

/** `levels` steps of `spacing` ticks on each side of the pool's price. Ranges sit on spacing boundaries, so the
 *  liquidity is constant inside each step. */
export function depthOf(ranges: Range[], frame: PriceFrame, tick: number, sqrtPriceX96: string, spacing: number, levels = 40): Depth {
  const { at: L } = activeLiquidity(ranges);
  const now = Number(sqrtPriceX96) / 2 ** 96;
  const floor = Math.floor(tick / spacing) * spacing;
  // above the price: token0, from the current price up to each step's top
  const above: { edge: number; amt0: number }[] = [];
  for (let i = 0; i < levels; i++) {
    const lo = floor + i * spacing;
    const hi = lo + spacing;
    const sLo = i === 0 ? now : sqrtAt(lo);
    above.push({ edge: hi, amt0: (L(lo) * (1 / sLo - 1 / sqrtAt(hi))) / 10 ** frame.dec0 });
  }
  // below the price: token1, from each step's bottom up to the current price
  const below: { edge: number; amt1: number }[] = [];
  for (let i = 0; i < levels; i++) {
    const hi = floor - (i - 1) * spacing;
    const lo = floor - i * spacing;
    const sHi = i === 0 ? now : sqrtAt(hi);
    below.push({ edge: lo, amt1: (L(lo) * (sHi - sqrtAt(lo))) / 10 ** frame.dec1 });
  }
  // the base side is the ask side: token0 when base is token0, token1 when the pool is inverted
  const baseSide = frame.inverted ? below.map((s) => ({ edge: s.edge, base: s.amt1 })) : above.map((s) => ({ edge: s.edge, base: s.amt0 }));
  const quoteSide = frame.inverted ? above.map((s) => ({ edge: s.edge, quote: s.amt0 })) : below.map((s) => ({ edge: s.edge, quote: s.amt1 }));
  const run = (rows: { price: number; amount: number }[]) => {
    let c = 0;
    return rows.map((r) => ({ price: r.price, amount: r.amount, total: r.amount * r.price, cumulative: (c += r.amount) }));
  };
  const asks = run(baseSide.map((s) => ({ price: priceAt(frame, s.edge), amount: Math.max(0, s.base) })));
  const bids = run(
    quoteSide.map((s) => {
      const price = priceAt(frame, s.edge);
      return { price, amount: price > 0 ? Math.max(0, s.quote) / price : 0 };
    }),
  );
  const tickPrice = priceAt(frame, tick);
  const spread = asks[0] && bids[0] && tickPrice > 0 ? (asks[0].price - bids[0].price) / tickPrice : null;
  return { asks, bids, mid: tickPrice, spread };
}
