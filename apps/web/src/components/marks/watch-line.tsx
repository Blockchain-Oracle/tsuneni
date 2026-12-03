// The watch line (context/design/look.md): the range as a band, the live price as a needle, and each rule's trigger as
// a notch in the signal colour. One component at three sizes: row, kpi, full.
import type { GlyphKind } from "@/lib/rules";
import { price as fmtPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RuleGlyph } from "./rule-glyph";

export type Notch = { price: number; kind: GlyphKind; label?: string };

type Props = {
  low: number;
  high: number;
  price: number | null;
  notches?: Notch[];
  size?: "row" | "kpi" | "full";
  /** from the position's ticks (authoritative at the edges); otherwise the price is compared with the band */
  inRange?: boolean;
  className?: string;
};

export function WatchLine({ low, high, price, notches = [], size = "row", inRange: inRangeProp, className }: Props) {
  const values = [low, high, ...(price != null ? [price] : []), ...notches.map((n) => n.price)].filter((v) => Number.isFinite(v) && v > 0);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = (max - min) * 0.14 || max * 0.05;
  const lo = min - pad;
  const hi = max + pad;
  const x = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  const inRange = inRangeProp ?? (price != null && price >= low && price <= high);
  const tall = size !== "row";
  // "in range" comes from ticks; a price sitting on an edge is out of range but neither above nor below it in prices
  const near = (x: number) => price != null && Math.abs(price - x) <= x * 0.0005;
  const label =
    price == null ? "price unknown" : inRange ? "in range" : near(low) ? "at the low edge, out of range" : near(high) ? "at the high edge, out of range" : price < low ? "below the range" : "above the range";

  return (
    <div
      className={cn("relative w-full select-none", size === "row" ? "h-7" : size === "kpi" ? "h-11" : "h-16", className)}
      role="img"
      aria-label={`Range ${fmtPrice(low)}–${fmtPrice(high)}, price ${price != null ? fmtPrice(price) : "unknown"}, ${label}${notches.length ? `, ${notches.length} rule trigger${notches.length > 1 ? "s" : ""}` : ""}`}
    >
      {/* track */}
      <div className={cn("absolute inset-x-0 h-px bg-line-strong", tall ? "bottom-3" : "top-2.5")} />
      {/* band */}
      <div
        className={cn(
          "absolute rounded-[3px] border",
          tall ? "bottom-[7px] h-[9px]" : "top-2.5 h-[7px] -translate-y-1/2",
          inRange ? "border-up/50 bg-up-soft" : "border-down/60 bg-down-soft",
        )}
        style={{ left: x(low), width: `calc(${x(high)} - ${x(low)})` }}
      />
      {/* notches: each rule's trigger */}
      {notches.map((n, i) => (
        <div key={i} className="absolute top-0 bottom-0 -translate-x-1/2" style={{ left: x(n.price) }}>
          <div className={cn("absolute left-1/2 w-[2px] -translate-x-1/2 rounded-full bg-signal", tall ? "bottom-[5px] h-[13px]" : "top-2.5 h-3 -translate-y-1/2")} />
          {tall && <RuleGlyph kind={n.kind} className="absolute bottom-[21px] left-1/2 -translate-x-1/2" />}
        </div>
      ))}
      {/* needle: the live price */}
      {price != null && (
        <div className="absolute top-0 bottom-0 -translate-x-1/2 transition-[left] duration-400 ease-out" style={{ left: x(price) }}>
          <div className={cn("absolute left-1/2 w-[2px] -translate-x-1/2 bg-foreground", tall ? "bottom-[3px] h-[17px]" : "top-0 h-5")} />
          <div className={cn("absolute left-1/2 size-[7px] -translate-x-1/2 rounded-full border-2 border-background", inRange ? "bg-foreground" : "bg-down", tall ? "bottom-[18px]" : "-top-0.5")} />
        </div>
      )}
      {size !== "kpi" && (
        // the band's own ends, labelled where they are (not at the track's ends, which would read as the range)
        <>
          <span className={cn("absolute -translate-x-full pr-0.5 text-[10px] leading-none text-ink-3 num", size === "full" ? "-bottom-3" : "-bottom-1")} style={{ left: x(low) }}>
            {fmtPrice(low)}
          </span>
          <span className={cn("absolute pl-0.5 text-[10px] leading-none text-ink-3 num", size === "full" ? "-bottom-3" : "-bottom-1")} style={{ left: x(high) }}>
            {fmtPrice(high)}
          </span>
        </>
      )}
    </div>
  );
}
