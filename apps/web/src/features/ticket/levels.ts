// The ticket's price logic in one place: a level typed in the price people read (ETH in USDC) becomes the contract's
// tick condition, checked against the live price as you type. Every ticket (Trade, Protect it, Copy) uses these, so
// the same words and the same snapping hold everywhere. Conversions go through lib/price.ts, never on their own.
import { pctFallToTicks, pctToTicks } from "@/features/position/add-rule/encode";
import { price as fmtPrice } from "@/lib/format";
import { type PriceFrame, priceAt, tickCondition } from "@/lib/price";

export type Direction = "falls" | "rises";
export type Fires = { trigger: "BELOW" | "ABOVE"; tick: number };
export type LevelCheck = { level: number; error: string | null; fires: Fires | null; firesAt: number | null };

/** A typed price ("4,100", "4100.5"); NaN when it isn't one. */
export const parseLevel = (s: string) => {
  const t = s.replace(/,/g, "").trim();
  return t === "" ? Number.NaN : Number(t);
};

/** A price to show in an input: five significant figures, grouped ("4,479.1"). */
export const levelText = (p: number) => p.toLocaleString("en-US", { maximumSignificantDigits: 5, useGrouping: true });

/** The price a level really acts at: the pool's price step it snaps to (see tickCondition). */
export const snapLevel = (frame: PriceFrame, direction: Direction, price: number, spacing: number) => priceAt(frame, tickCondition(frame, direction, price, spacing).tick);

/** How far `level` is from the market, in % (signed). */
export const pctFrom = (level: number, market: number) => ((level - market) / market) * 100;

/** A level `pct` % from the market (negative for below). */
export const atPct = (market: number, pct: number) => market * (1 + pct / 100);

/**
 * One level, checked: it must be a price, on the right side of the market (or it would act at once), and on this
 * pool's price steps it must still be on that side (a level a hair from the price snaps onto it).
 */
export function checkLevel(frame: PriceFrame, spacing: number, tick: number | undefined, market: number | null, direction: Direction, text: string): LevelCheck {
  const level = parseLevel(text);
  if (!(level > 0)) return { level, error: text.trim() ? "Not a price" : "Enter a price", fires: null, firesAt: null };
  if (market != null && direction === "falls" && level >= market) return { level, error: `Set it below ${fmtPrice(market)}, today's price, or it acts at once`, fires: null, firesAt: null };
  if (market != null && direction === "rises" && level <= market) return { level, error: `Set it above ${fmtPrice(market)}, today's price, or it acts at once`, fires: null, firesAt: null };
  const fires = tickCondition(frame, direction, level, spacing);
  const firesAt = priceAt(frame, fires.tick);
  if (tick != null && (fires.trigger === "BELOW" ? tick <= fires.tick : tick >= fires.tick))
    return { level, error: "Too close to today's price: on this pool's price steps it would act at once", fires: null, firesAt };
  return { level, error: null, fires, firesAt };
}

/** Both levels of a "whichever first" order: a fall below and a rise above, never on the same price step. */
export function checkBoth(frame: PriceFrame, spacing: number, tick: number | undefined, market: number | null, fallText: string, riseText: string) {
  const fall = checkLevel(frame, spacing, tick, market, "falls", fallText);
  const rise = checkLevel(frame, spacing, tick, market, "rises", riseText);
  const clash = fall.fires && rise.fires && fall.fires.tick === rise.fires.tick ? "Too close together: both land on the same price step" : null;
  const below = fall.fires && rise.fires ? Math.min(fall.fires.tick, rise.fires.tick) : 0;
  const above = fall.fires && rise.fires ? Math.max(fall.fires.tick, rise.fires.tick) : 0;
  return { fall, rise, clash, below, above };
}

/**
 * A trailing level in ticks, signed the way the contract reads it. A sell trails the best price and fires on the way
 * down; a buy trails the low and fires on the way up. In an inverted frame (USDC is currency0) a falling price is a
 * rising tick, so the sign flips.
 */
export function trailTicks(side: "sell" | "buy", pct: number, frame: PriceFrame) {
  if (side === "sell") {
    const t = pctFallToTicks(pct);
    return frame.inverted ? -t : t;
  }
  const t = pctToTicks(pct);
  return frame.inverted ? t : -t;
}

/** Where a trailing order acts today, from its starting point (the price now): a sell's stop, a buy's level. */
export const trailLevel = (side: "sell" | "buy", from: number, pct: number) => (side === "sell" ? from * (1 - pct / 100) : from * (1 + pct / 100));

/** A trailing % is between 0.1 and 50. */
export const trailError = (pct: number) => (!(pct >= 0.1 && pct <= 50) ? "Between 0.1 % and 50 %" : null);
