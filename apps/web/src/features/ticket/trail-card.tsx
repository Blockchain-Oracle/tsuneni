"use client";
// Trailing, as an exchange ticket says it: a % with quick chips and a slider, and the live line "Peak 4,512 → Stop
// 4,286" (a sell trails the best price down; a buy trails the low up). The Fixed | Trailing switch above it picks
// between this card and the price card.
import { TokenLogo } from "@/components/marks/token-pair";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { price as fmtPrice } from "@/lib/format";
import type { PriceFrame } from "@/lib/price";
import { cn } from "@/lib/utils";
import { trailError, trailLevel } from "./levels";
import { card, chip } from "./price-card";

const CHIPS = [1, 2, 5, 10];

/** Fixed price or Trailing, the segmented switch over a stop loss or a dip buy. */
export function FixedOrTrailing({ value, onChange }: { value: "fixed" | "trailing"; onChange: (v: "fixed" | "trailing") => void }) {
  return (
    <ToggleGroup type="single" variant="outline" size="sm" value={value} onValueChange={(v) => v && onChange(v as "fixed" | "trailing")} aria-label="Fixed price or trailing">
      <ToggleGroupItem value="fixed" className="px-3 text-xs">
        Fixed price
      </ToggleGroupItem>
      <ToggleGroupItem value="trailing" className="px-3 text-xs">
        Trailing
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

export function TrailCard({ side, frame, market, value, onChange }: { side: "sell" | "buy"; frame: PriceFrame; market: number | null; value: string; onChange: (v: string) => void }) {
  const pct = Number(value.replace(",", "."));
  const error = value.trim() ? trailError(pct) : "Enter a %";
  const level = market && !error ? trailLevel(side, market, pct) : null;
  return (
    <div className={cn(card, error && value.trim() && "ring-1 ring-critical/60")}>
      <span className="flex items-center gap-1 text-sm text-neutral2">
        {side === "sell" ? "Sell after" : "Buy after"} <TokenLogo token={frame.base} size={16} /> <span className="text-neutral1">{frame.base.symbol}</span>{" "}
        {side === "sell" ? "drops from its peak by" : "bounces from its low by"}
      </span>
      <div className="flex items-center gap-2">
        <input
          inputMode="decimal"
          autoComplete="off"
          aria-label="Trailing distance in %"
          value={value}
          placeholder="5"
          onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ""))}
          className="num field-sizing-content min-w-[1ch] max-w-32 bg-transparent text-[36px] leading-[44px] font-[485] text-neutral1 outline-none placeholder:text-neutral3"
        />
        <span className="text-[36px] leading-[44px] font-[485] text-neutral2">%</span>
      </div>
      <p className="num min-h-5 text-sm" aria-live="polite">
        {error && value.trim() ? (
          <span className="text-critical">{error}</span>
        ) : level && market ? (
          <span className="text-neutral2">
            {side === "sell" ? "Peak" : "Low"} <span className="text-neutral1">{fmtPrice(market)}</span> → {side === "sell" ? "Stop" : "Buy"}{" "}
            <span className={side === "sell" ? "text-critical" : "text-success"}>{fmtPrice(level)}</span> {frame.quote.symbol} · it moves with the {side === "sell" ? "peak" : "low"}
          </span>
        ) : null}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {CHIPS.map((c) => (
          <button key={c} type="button" className={chip} aria-pressed={Math.abs(pct - c) < 0.001 || undefined} onClick={() => onChange(String(c))}>
            {c} %
          </button>
        ))}
      </div>
      <Slider className="mt-3" value={[Number.isFinite(pct) ? Math.min(25, Math.max(0.5, pct)) : 5]} min={0.5} max={25} step={0.5} onValueChange={([p]) => onChange(String(p))} aria-label="Trailing distance" />
    </div>
  );
}
