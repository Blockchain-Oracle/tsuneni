"use client";
// The ticket's pick-one chips (an order's kind, Fixed or Trailing, Ends in, Fills within, how often), on the kit's
// ToggleGroup: one tab stop, arrow keys move between them, and each reads as a radio. One look for every pick-one in
// a ticket: outlined pills, the chosen one filled.
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

export const chipItem =
  "h-8 min-w-0 rounded-full border border-surface3 px-3 text-sm font-[535] text-neutral2 hover:bg-surface1-hovered hover:text-neutral1 data-[state=on]:border-neutral1 data-[state=on]:bg-surface3 data-[state=on]:text-neutral1 disabled:opacity-40";

export function Choices<K extends string | number>({
  label,
  value,
  options,
  onPick,
  className,
}: {
  label: string;
  value: K;
  options: { key: K; label: string; disabled?: boolean; title?: string }[];
  onPick: (k: K) => void;
  className?: string;
}) {
  return (
    <ToggleGroup
      type="single"
      spacing={2}
      aria-label={label}
      value={String(value)}
      // a second press on the chosen chip would clear it: a pick-one always keeps its pick
      onValueChange={(v) => {
        const o = options.find((x) => String(x.key) === v);
        if (o) onPick(o.key);
      }}
      className={cn("flex-wrap", className)}
    >
      {options.map((o) => (
        <ToggleGroupItem key={String(o.key)} value={String(o.key)} disabled={o.disabled} title={o.title} className={chipItem}>
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
