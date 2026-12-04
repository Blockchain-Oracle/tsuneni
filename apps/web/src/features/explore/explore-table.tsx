"use client";
// Explore's tables, as the reference draws them: a header band on surface2 with rounded ends, 64 px rows, figures
// right-aligned, an arrow on the sorted column only (a new column sorts high to low; clicking it again flips it).
// States: skeleton rows while loading; when nothing has loaded and the index fails, the skeleton dims under a card
// with Retry; "No data found" when the filters leave nothing. Narrower than the table, it scrolls sideways with its
// first column pinned and an arrow to the rest.

import { ArrowDownIcon, ArrowRightIcon, ArrowUpIcon } from "lucide-react";
import { Children, type ComponentProps, Fragment, isValidElement, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type Sort<K extends string> = { key: K; asc: boolean };

/** The next sort after a header click: a new column starts high to low, the same column flips. */
export const nextSort = <K extends string>(s: Sort<K>, key: K): Sort<K> => (s.key === key ? { key, asc: !s.asc } : { key, asc: false });

/** A header cell: plain, or a sort button with its arrow while active; a tooltip when the label needs one. */
export function HeadCell<K extends string>({
  label,
  k,
  sort,
  onSort,
  tip,
  className,
}: {
  label: ReactNode;
  k?: K;
  sort?: Sort<K>;
  onSort?: (s: Sort<K>) => void;
  tip?: ReactNode;
  className?: string;
}) {
  const active = k != null && sort?.key === k;
  const text = tip ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="cursor-help">{label}</span>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{tip}</TooltipContent>
    </Tooltip>
  ) : (
    label
  );
  if (k == null || !sort || !onSort)
    return (
      <span role="columnheader" className={cn("flex items-center justify-end whitespace-nowrap", className)}>
        {text}
      </span>
    );
  return (
    // the sort state belongs to the column header; the button inside it only changes it
    <div role="columnheader" aria-sort={active ? (sort.asc ? "ascending" : "descending") : "none"} className={cn("flex items-center justify-end", className)}>
      <button
        type="button"
        onClick={() => onSort(nextSort(sort, k))}
        className={cn("flex items-center gap-1 whitespace-nowrap outline-none hover:text-neutral1 focus-visible:outline-1 focus-visible:outline-neutral2", active && "text-neutral1")}
      >
        {active && (sort.asc ? <ArrowUpIcon className="size-4" aria-hidden /> : <ArrowDownIcon className="size-4" aria-hidden />)}
        {text}
      </button>
    </div>
  );
}

/** The table's frame: a sideways scroller holding the header band and the rows, all on one grid template. Whenever
 *  the table is wider than its column (a phone, a tablet, the pool page's column), an arrow on the header band's
 *  right end says there's more and scrolls to it, as the reference's does. */
export function TableFrame({ grid, minWidth, head, children }: { grid: string; minWidth: number; head: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const check = () => setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", check);
      ro.disconnect();
    };
  }, []);
  // relative: the rows' screen-reader words (absolute) are then clipped here, not left to widen the page
  return (
    <div className="relative">
      <div ref={box} className="relative -mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <div style={{ minWidth }} role="table">
          <div role="row" className={cn("grid h-12 items-center gap-x-4 rounded-xl bg-surface2 px-4 text-sm text-neutral2", grid)}>
            {cellsOf(head, "columnheader")}
          </div>
          <div role="rowgroup">{children}</div>
        </div>
      </div>
      {more && (
        <>
          <div aria-hidden className="pointer-events-none absolute top-0 right-0 z-[1] h-12 w-20 rounded-r-xl bg-linear-to-l from-surface2 from-40% to-transparent max-md:right-0" />
          <div aria-hidden className="pointer-events-none absolute top-12 right-0 bottom-0 z-[1] w-12 bg-linear-to-l from-surface1 to-transparent" />
        </>
      )}
      {more && (
        <button
          type="button"
          aria-label="Scroll the table right"
          onClick={() => box.current?.scrollBy({ left: box.current.clientWidth * 0.6, behavior: "smooth" })}
          className="absolute top-2 right-2 z-[2] flex size-8 items-center justify-center rounded-full border border-surface3 bg-surface1 text-neutral2 shadow-sm hover:text-neutral1 focus-visible:outline-1 focus-visible:outline-neutral2 max-md:right-0"
        >
          <ArrowRightIcon className="size-4" />
        </button>
      )}
    </div>
  );
}

/**
 * Each child of a table row as a cell (or a header), so the ARIA table reads with the same columns in the header and
 * the rows. The wrapper is `display: contents`: the child stays the grid item (a pinned first cell still sticks) and a
 * link keeps its own role inside the cell. Fragments are unwrapped; a HeadCell already is a column header.
 */
export function cellsOf(children: ReactNode, role: "cell" | "columnheader" = "cell"): ReactNode {
  return Children.map(children, (c) => {
    if (c == null || typeof c === "boolean") return c;
    if (isValidElement(c) && c.type === Fragment) return cellsOf((c.props as { children?: ReactNode }).children, role);
    if (isValidElement(c) && c.type === HeadCell) return c;
    return (
      <div role={role} className="contents">
        {c}
      </div>
    );
  });
}

/** A table row whose children are its cells (see `cellsOf`). */
export function TableRow({ children, ...props }: ComponentProps<"div">) {
  return (
    <div role="row" {...props}>
      {cellsOf(children)}
    </div>
  );
}

/** A 64 px row; `pinned` keeps its first cell in place while the table scrolls sideways on a phone. */
export const rowClass = (grid: string) => cn("group grid h-16 items-center gap-x-4 rounded-xl px-4 text-base hover:bg-surface1-hovered", grid);
// pinned at every width: the table scrolls wherever its column is narrower than it (768 px, the pool page's column)
export const pinnedCell = "sticky left-0 z-[1] -ml-4 rounded-l-xl bg-surface1 pl-4 group-hover:bg-surface1-hovered";

/** Loading rows, the error card over them, or nothing found: what a table shows when it has no rows to draw. */
export function TableState({ grid, cols, state, onRetry, empty }: { grid: string; cols: number; state: "loading" | "error" | "empty"; onRetry?: () => void; empty?: ReactNode }) {
  if (state === "empty")
    return (
      <div className="flex h-40 items-center justify-center text-base text-neutral2" role="row">
        <div role="cell">{empty ?? "No data found"}</div>
      </div>
    );
  const rows = (
    <div aria-hidden className={cn(state === "error" && "opacity-40")}>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className={rowClass(grid)}>
          {Array.from({ length: cols }, (_, j) => (
            <Skeleton key={j} className={cn("h-4", j === 1 ? "w-36" : "ml-auto w-14", j === 0 && "w-4")} />
          ))}
        </div>
      ))}
    </div>
  );
  if (state === "loading")
    return (
      <div role="row">
        <div role="cell" aria-label="Loading">
          {rows}
        </div>
      </div>
    );
  return (
    <div className="relative" role="row">
      <div role="cell">
        {rows}
        <div className="absolute inset-x-0 top-10 mx-auto flex w-[min(340px,90%)] flex-col items-center gap-2 rounded-xl border border-surface3 bg-surface1 p-6 text-center shadow-medium">
          <p className="text-base font-medium">Couldn&apos;t load this table</p>
          <p className="text-sm text-neutral2">The index isn&apos;t answering right now. Your positions and rules aren&apos;t affected.</p>
          {onRetry && (
            <Button size="sm" variant="secondary" className="mt-2" onClick={onRetry}>
              Retry
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** A price move as the reference writes it: a small triangle and the size, green up and red down, flat in grey. */
export function Move({ value, className }: { value: number | null; className?: string }) {
  if (value == null) return <span className={cn("text-neutral3", className)}>—</span>;
  const flat = Math.abs(value) < 0.005;
  const up = value > 0;
  return (
    <span className={cn("inline-flex items-center justify-end gap-1 num", flat ? "text-neutral2" : up ? "text-success" : "text-critical", className)}>
      <svg viewBox="0 0 10 10" className={cn("size-2.5", !up && !flat && "rotate-180")} aria-hidden>
        <path d="M5 1.5 9 8.5H1z" fill="currentColor" />
      </svg>
      {Math.abs(value).toFixed(2)}%<span className="sr-only">{flat ? " unchanged" : up ? " up" : " down"}</span>
    </span>
  );
}

/** A line of closes, green when it ends above where it started and red below (the 1D chart column). */
export function Sparkline({ points, className }: { points: number[]; className?: string }) {
  if (points.length < 2) return <span className={cn("block h-8 w-20", className)} />;
  const lo = Math.min(...points);
  const hi = Math.max(...points);
  const span = hi - lo || 1;
  const d = points.map((p, i) => `${((i / (points.length - 1)) * 80).toFixed(1)},${(30 - ((p - lo) / span) * 28 - 1).toFixed(1)}`).join(" ");
  const up = points.at(-1)! >= points[0]!;
  return (
    <svg viewBox="0 0 80 32" className={cn("h-8 w-20", className)} aria-hidden>
      <polyline points={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" className={hi === lo ? "text-neutral3" : up ? "text-success" : "text-critical"} />
    </svg>
  );
}
