"use client";
// Small parts every Trade tab shares: the Buy | Sell switch (green and rose, full width), the pick-one chips (from the
// shared ticket), a one-line headline with its example in numbers one tap away, and a labelled row.
import { InfoTip } from "@/components/marks/info-tip";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import type { Side } from "./encode-order";

export { Choices } from "@/features/ticket/choices";

/**
 * Buy | Sell on the kit's ToggleGroup (one tab stop, arrow keys between the two). The chosen side fills green or rose;
 * in dark mode those fills are bright, so the label is dark there (white on them reads 2.2:1 and 3.2:1).
 */
export function SideSwitch({
  side,
  onSide,
  sellDisabled,
  sellReason,
  hints,
}: {
  side: Side;
  onSide: (s: Side) => void;
  sellDisabled?: boolean;
  sellReason?: string;
  /** a second line under each side, saying what it spends ("Sells ETH you hold") */
  hints?: Record<Side, string>;
}) {
  return (
    <ToggleGroup
      type="single"
      spacing={1}
      aria-label="Buy or sell"
      value={side}
      onValueChange={(v) => (v === "buy" || v === "sell") && onSide(v)}
      className="grid w-full grid-cols-2 rounded-[20px] bg-surface2 p-1"
    >
      {(["buy", "sell"] as const).map((s) => (
        <ToggleGroupItem
          key={s}
          value={s}
          disabled={s === "sell" && sellDisabled}
          title={s === "sell" && sellDisabled ? sellReason : undefined}
          className={cn(
            "rounded-2xl text-base font-[535] text-neutral2 hover:bg-transparent hover:text-neutral1 disabled:cursor-not-allowed disabled:opacity-40",
            hints ? "h-auto flex-col gap-0 py-1.5 leading-5" : "h-11",
            s === "buy"
              ? "data-[state=on]:bg-success data-[state=on]:text-white dark:data-[state=on]:text-surface1"
              : "data-[state=on]:bg-critical data-[state=on]:text-white dark:data-[state=on]:text-surface1",
          )}
        >
          {s === "buy" ? "Buy" : "Sell"}
          {hints && <span className="text-xs leading-4 font-normal opacity-80">{hints[s]}</span>}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** What the chosen kind does, in one line; its example in today's numbers sits behind the (i), not on the page. */
export function Headline({ title, example }: { title: string; example: string | null }) {
  return (
    <p className="px-1 text-sm text-balance text-neutral1">
      {title}
      {example && (
        <>
          {" "}
          <InfoTip label="An example in today's numbers">
            <span className="num">{example}</span>
          </InfoTip>
        </>
      )}
    </p>
  );
}

/** A row in the ticket: a label on the left and its control on the right; on a narrow phone the control goes under. */
export function Row({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1 text-sm below-450:flex-col below-450:items-start">
      <span className="text-neutral2">{label}</span>
      {children}
    </div>
  );
}
