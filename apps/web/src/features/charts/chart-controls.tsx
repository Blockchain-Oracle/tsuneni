"use client";
// The controls every price chart shares: Candles or Line (candles first, as an exchange opens; the choice is kept for
// every chart in this browser), and a small pill menu (the candle size, or on a phone the chart and period).

import { ChartCandlestickIcon, ChartSplineIcon, CheckIcon, ChevronDownIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

export type ChartStyle = "candles" | "line";
const KEY = "tsuneni:chart-style";
const listeners = new Set<() => void>();

function read(): ChartStyle {
  try {
    return localStorage.getItem(KEY) === "line" ? "line" : "candles";
  } catch {
    return "candles";
  }
}

/** Candles or line, the same on every chart in this browser (candles until you pick the line). */
export function useChartStyle(): [ChartStyle, (s: ChartStyle) => void] {
  const style = useSyncExternalStore(
    (on) => {
      listeners.add(on);
      const storage = (e: StorageEvent) => e.key === KEY && on();
      window.addEventListener("storage", storage);
      return () => {
        listeners.delete(on);
        window.removeEventListener("storage", storage);
      };
    },
    read,
    () => "candles" as const,
  );
  const set = (s: ChartStyle) => {
    try {
      localStorage.setItem(KEY, s);
    } catch {
      // private mode: the choice holds for this page only
    }
    listeners.forEach((l) => l());
  };
  return [style, set];
}

/** Candles | Line, with words (an icon-only switch went unseen); a phone narrower than 451 px keeps the icons.
 *  `compact` keeps only the icons at every width, for a narrow card. */
export function ChartStyleToggle({ value, onChange, compact }: { value: ChartStyle; onChange: (s: ChartStyle) => void; compact?: boolean }) {
  return (
    <ToggleGroup type="single" variant="outline" size="sm" value={value} onValueChange={(v) => v && onChange(v as ChartStyle)} aria-label="Price style">
      <ToggleGroupItem value="candles" aria-label="Candles" className={cn("gap-1.5", compact ? "px-2" : "px-2.5 below-451:px-2")}>
        <ChartCandlestickIcon className="size-4" />
        {!compact && <span className="below-451:hidden">Candles</span>}
      </ToggleGroupItem>
      <ToggleGroupItem value="line" aria-label="Line" className={cn("gap-1.5", compact ? "px-2" : "px-2.5 below-451:px-2")}>
        <ChartSplineIcon className="size-4" />
        {!compact && <span className="below-451:hidden">Line</span>}
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

/** A small pill that opens a menu of its choices: the candle size, or a phone's chart and period pickers. */
export function Pick<K extends string | number>({
  label,
  value,
  options,
  onPick,
  heading,
  shown,
}: {
  label: string;
  value: K;
  options: { key: K; label: string }[];
  onPick: (k: K) => void;
  /** a line over the choices ("Candle size") */
  heading?: string;
  /** what the pill reads, when not the chosen option's own label */
  shown?: string;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={label}
        className="flex h-8 items-center gap-1.5 rounded-full border border-surface3 pr-2.5 pl-3 text-sm whitespace-nowrap outline-none num hover:bg-surface1-hovered focus-visible:outline-1 focus-visible:outline-neutral2 data-[state=open]:bg-surface1-hovered"
      >
        {shown ?? options.find((o) => o.key === value)?.label}
        <ChevronDownIcon className="size-4 text-neutral2" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[120px] p-1.5">
        {heading && <DropdownMenuLabel className="text-xs font-normal text-neutral2">{heading}</DropdownMenuLabel>}
        {options.map((o) => (
          <DropdownMenuItem key={String(o.key)} onSelect={() => onPick(o.key)} className="num">
            {o.label}
            {o.key === value && <CheckIcon className="ml-auto text-accent1-ink" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
