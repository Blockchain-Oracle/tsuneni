// Ticks ⇄ the price people read. A pool's tick prices token0 in token1; people read the volatile token in the stable
// one (WETH in USDC). When the stable token is token0 (USDC < WETH by address on both testnets), the displayed price
// is the inverse, so a *falling* tick is a *rising* price. Every rule description, the watch line, the chart and the
// Add rule inputs convert through here, never on their own.
import type { ChainConfig, Token } from "@/modes/testnet";
import { tokenOn } from "@/modes/testnet";

export type PriceFrame = {
  base: Token; // the token being priced (WETH)
  quote: Token; // the token it's priced in (USDC)
  /** true when the displayed price is 1 / (token1 per token0) */
  inverted: boolean;
  dec0: number;
  dec1: number;
};

export function frameFor(chain: ChainConfig, currency0: string, currency1: string): PriceFrame | undefined {
  const t0 = tokenOn(chain, currency0);
  const t1 = tokenOn(chain, currency1);
  if (!t0 || !t1) return undefined;
  const inverted = !!t0.stable && !t1.stable;
  return { base: inverted ? t1 : t0, quote: inverted ? t0 : t1, inverted, dec0: t0.decimals, dec1: t1.decimals };
}

/** The same pool read the other way round: the quote priced in the base (a page's flip, a token page for USDC). */
export const flipFrame = (f: PriceFrame): PriceFrame => ({ base: f.quote, quote: f.base, inverted: !f.inverted, dec0: f.dec0, dec1: f.dec1 });

/** The displayed price at a tick (quote per base). */
export function priceAt(frame: PriceFrame, tick: number): number {
  const raw = 1.0001 ** tick * 10 ** (frame.dec0 - frame.dec1); // token1 per token0
  return frame.inverted ? 1 / raw : raw;
}

/** The tick whose displayed price is `price` (not rounded to the pool's spacing). */
export function tickAt(frame: PriceFrame, price: number): number {
  const raw = frame.inverted ? 1 / price : price;
  return Math.log(raw / 10 ** (frame.dec0 - frame.dec1)) / Math.log(1.0001);
}

/** A tick range as a displayed price range, low to high (an inverted frame swaps the ends). */
export function rangeAt(frame: PriceFrame, lower: number, upper: number): [number, number] {
  const a = priceAt(frame, lower);
  const b = priceAt(frame, upper);
  return a < b ? [a, b] : [b, a];
}

/**
 * The contract's tick condition for "the price falls to X" / "rises to X". In an inverted frame a falling price is a
 * rising tick, so "falls to X" is the contract's ABOVE (tick ≥ t) and "rises to X" is BELOW (tick ≤ t).
 */
export function tickCondition(frame: PriceFrame, direction: "falls" | "rises", price: number, spacing: number) {
  const t = tickAt(frame, price);
  const tickGoesDown = frame.inverted ? direction === "rises" : direction === "falls";
  // snap to the pool's spacing on the side that fires no later than the price the user typed: BELOW (tick ≤ t) fires
  // sooner with t rounded up, ABOVE (tick ≥ t) with t rounded down. A price within half a tick of a step is that step:
  // a step's price shown to 5 digits ("4,255.6") reads back a fraction of a tick off it, and must land on it again.
  const near = Math.round(t / spacing) * spacing;
  const tick = Math.abs(t - near) < 0.5 ? near : tickGoesDown ? Math.ceil(t / spacing) * spacing : Math.floor(t / spacing) * spacing;
  return { trigger: tickGoesDown ? ("BELOW" as const) : ("ABOVE" as const), tick };
}

/** The price direction a contract tick condition means, in this frame. */
export function directionOf(frame: PriceFrame, condition: "BELOW" | "ABOVE"): "falls" | "rises" {
  const tickDown = condition === "BELOW";
  return frame.inverted ? (tickDown ? "rises" : "falls") : tickDown ? "falls" : "rises";
}
