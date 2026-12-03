// A position's value as people read it: price, range, amounts and fees in the quote token. The app's hooks and the
// AI connector's server read it from here, so both show the same numbers.
import type { LivePosition } from "@/lib/chain";
import { toNumber } from "@/lib/format";
import { type PriceFrame, frameFor, priceAt } from "@/lib/price";

export type Valued = {
  live: LivePosition;
  frame: PriceFrame | undefined;
  price: number | null;
  low: number | null;
  high: number | null;
  inRange: boolean;
  value: number | null;
  fees: number | null;
  base: { amount: number; fees: number } | null;
  quote: { amount: number; fees: number } | null;
};

export function valued(live: LivePosition): Valued {
  const frame = frameFor(live.chain, live.poolKey.currency0, live.poolKey.currency1);
  const inRange = live.tick >= live.tickLower && live.tick < live.tickUpper;
  if (!frame) return { live, frame, price: null, low: null, high: null, inRange, value: null, fees: null, base: null, quote: null };
  const price = priceAt(frame, live.tick);
  const [a, b] = [priceAt(frame, live.tickLower), priceAt(frame, live.tickUpper)];
  const a0 = toNumber(live.amount0, frame.dec0);
  const a1 = toNumber(live.amount1, frame.dec1);
  const f0 = toNumber(live.fees0, frame.dec0);
  const f1 = toNumber(live.fees1, frame.dec1);
  const [baseAmt, quoteAmt, baseFees, quoteFees] = frame.inverted ? [a1, a0, f1, f0] : [a0, a1, f0, f1];
  return {
    live,
    frame,
    price,
    low: Math.min(a, b),
    high: Math.max(a, b),
    inRange,
    value: quoteAmt + baseAmt * price,
    fees: quoteFees + baseFees * price,
    base: { amount: baseAmt, fees: baseFees },
    quote: { amount: quoteAmt, fees: quoteFees },
  };
}
