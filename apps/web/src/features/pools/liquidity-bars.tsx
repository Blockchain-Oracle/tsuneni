"use client";
// Liquidity by price: the pool's positions summed per price (from the indexed ranges' net liquidity), as bars around
// today's price, with the live price marked and, in Create, the range being chosen highlighted. Liquidity adds up where
// ranges overlap, which is how the pool itself sees it.

import { cn } from "@/lib/utils";
import { type PriceFrame, tickAt } from "@/lib/price";
import { price as fmtPrice } from "@/lib/format";

type Range = { lower: number; upper: number; liquidity: string | bigint };

export function LiquidityBars({
  ranges,
  frame,
  price,
  band,
  span = 0.3,
  bins = 48,
  height = 96,
}: {
  ranges: Range[];
  frame: PriceFrame;
  price: number;
  /** the range being chosen, in prices */
  band?: [number, number];
  /** how far either side of the price to draw (0.3 = ±30%), widened to fit the band */
  span?: number;
  bins?: number;
  height?: number;
}) {
  const lo = Math.min(price * (1 - span), band ? band[0] * 0.97 : Infinity);
  const hi = Math.max(price * (1 + span), band && Number.isFinite(band[1]) ? band[1] * 1.03 : 0);
  const step = (hi - lo) / bins;
  const rs = ranges.map((r) => ({ lower: r.lower, upper: r.upper, l: Number(BigInt(r.liquidity)) })).filter((r) => r.l > 0);
  const bars = Array.from({ length: bins }, (_, i) => {
    const mid = lo + step * (i + 0.5);
    const t = tickAt(frame, mid);
    const l = rs.reduce((sum, r) => (t >= r.lower && t < r.upper ? sum + r.l : sum), 0);
    return { mid, l };
  });
  const max = Math.max(...bars.map((b) => b.l), 1);
  const at = (p: number) => `${((p - lo) / (hi - lo)) * 100}%`;
  const empty = bars.every((b) => b.l === 0);
  return (
    <figure className="flex flex-col gap-1" aria-label={`Liquidity by price, ${fmtPrice(lo)} to ${fmtPrice(hi)}, price ${fmtPrice(price)}`}>
      <div className="relative" style={{ height }}>
        <div className="flex h-full items-end gap-px">
          {bars.map((b, i) => {
            const inBand = band && b.mid >= band[0] && b.mid <= band[1];
            return <div key={i} className={cn("flex-1 rounded-t-[2px]", inBand ? "bg-signal/70" : "bg-ink-3/30")} style={{ height: `${Math.max(b.l ? 3 : 0, (b.l / max) * 100)}%` }} />;
          })}
        </div>
        {band && (
          <div className="pointer-events-none absolute inset-y-0 border-x border-dashed border-signal" style={{ left: at(Math.max(band[0], lo)), right: `calc(100% - ${at(Math.min(band[1], hi))})` }} />
        )}
        <div className="pointer-events-none absolute inset-y-0 w-px bg-foreground" style={{ left: at(price) }} />
        {empty && <p className="absolute inset-0 flex items-center justify-center text-xs text-ink-3">No liquidity indexed in this window yet</p>}
      </div>
      <figcaption className="flex justify-between text-[11px] text-ink-3 num">
        <span>{fmtPrice(lo)}</span>
        <span className="text-foreground">{fmtPrice(price)}</span>
        <span>{fmtPrice(hi)}</span>
      </figcaption>
    </figure>
  );
}
