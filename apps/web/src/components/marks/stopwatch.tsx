// The loop stopwatch: latency in condensed numerals with a dot per leg beneath (swap · Reactive · callback for a
// reactive loop; two for a bot's poll or an Across fill), filled as each leg is known.
import { latency } from "@/lib/format";
import { cn } from "@/lib/utils";

/** A reactive loop's legs, the first named by what set it off (the indexer's `originKind`); a swap when unknown. The
 *  same words everywhere: the app, the AI card and the bot all say "swap · Reactive · callback". */
export function legNames(originKind?: string | null): string[] {
  const first = originKind === "cron" ? "schedule" : originKind === "rule-saved" ? "rule saved" : originKind === "other" ? "origin" : "swap";
  return [first, "Reactive", "callback"];
}

type Props = {
  ms: number | null;
  precision?: string | null;
  legs: boolean[];
  /** the legs' names (shown beside the dots when large, read out when small); a reactive loop's by default */
  names?: string[];
  size?: "sm" | "lg";
  className?: string;
};

export function Stopwatch({ ms, precision, legs, names = legNames(), size = "sm", className }: Props) {
  return (
    // a span: it sits inside links and lines of text (a div there is invalid HTML and breaks hydration)
    <span className={cn("inline-flex shrink-0 flex-col items-start gap-1", className)}>
      <span className={cn("num-display font-medium leading-none whitespace-nowrap", size === "lg" ? "text-display" : "text-base")}>
        {/* in a list, every row in seconds (a whole-second chain's "≈ 2 s" beside a "1.2 s"); a headline keeps ms */}
        {ms == null ? "—" : size === "sm" && precision !== "s" ? `${(ms / 1000).toFixed(1)} s` : latency(ms, precision)}
      </span>
      {size === "lg" ? (
        // large: each dot named, so the dots carry their own key (a hollow one is a leg with no transaction)
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-ink-3" aria-label={`legs known: ${names.filter((_, i) => legs[i]).join(", ") || "none"}`}>
          {legs.map((on, i) => (
            <span key={i} className="inline-flex items-center gap-1" aria-hidden>
              <span className={cn("size-2 rounded-full", on ? "bg-signal" : "border border-ink-3")} />
              {names[i]}
            </span>
          ))}
        </span>
      ) : (
        <span className="flex items-center gap-1" aria-label={`legs known: ${names.filter((_, i) => legs[i]).join(", ") || "none"}`}>
          {legs.map((on, i) => (
            <span key={i} className={cn("size-1.5 rounded-full", on ? "bg-signal" : "border border-ink-3")} />
          ))}
        </span>
      )}
    </span>
  );
}
