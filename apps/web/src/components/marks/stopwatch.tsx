// The loop stopwatch (context/design/look.md): latency in condensed numerals with a dot per leg beneath (origin ·
// Reactive · callback for a reactive loop; two for a bot's poll or an Across fill), filled as each leg is known.
import { latency } from "@/lib/format";
import { cn } from "@/lib/utils";

type Props = {
  ms: number | null;
  precision?: string | null;
  legs: boolean[];
  /** the legs' names for screen readers; a reactive loop's by default */
  names?: string[];
  size?: "sm" | "lg";
  className?: string;
};

export function Stopwatch({ ms, precision, legs, names = ["origin", "Reactive", "callback"], size = "sm", className }: Props) {
  return (
    <div className={cn("inline-flex shrink-0 flex-col items-start gap-1", className)}>
      <span className={cn("num-display font-medium leading-none whitespace-nowrap", size === "lg" ? "text-display" : "text-base")}>
        {ms != null ? latency(ms, precision) : "—"}
      </span>
      <span className="flex items-center gap-1" aria-label={`legs known: ${names.filter((_, i) => legs[i]).join(", ") || "none"}`}>
        {legs.map((on, i) => (
          <span key={i} className={cn("rounded-full", size === "lg" ? "size-2" : "size-1.5", on ? "bg-signal" : "border border-line-strong")} />
        ))}
      </span>
    </div>
  );
}
