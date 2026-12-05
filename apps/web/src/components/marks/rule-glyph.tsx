// A 20 × 14 line diagram of what a rule does. Drawn in the signal colour.
import type { GlyphKind } from "@/lib/rules";
import { cn } from "@/lib/utils";

const paths: Record<GlyphKind, React.ReactNode> = {
  // a band that steps after the price
  keep: (
    <>
      <path d="M1 9.5h5v-4h6v-3h7" strokeOpacity={0.45} />
      <path d="M1 12.5h5v-4h6v-3h7" strokeOpacity={0.45} />
      <path d="M1 11c2.5 0 3.5-3.5 6-3.5S10 4 13 4s4 .5 6 0" />
    </>
  ),
  // a line falling through a floor
  "exit-falls": (
    <>
      <path d="M1 10.5h18" strokeDasharray="2 2" strokeOpacity={0.55} />
      <path d="M1 3c3 0 4 2 6 2.5S10 4 12 6.5s3 6 7 6.5" />
    </>
  ),
  // a line rising through a ceiling
  "exit-rises": (
    <>
      <path d="M1 3.5h18" strokeDasharray="2 2" strokeOpacity={0.55} />
      <path d="M1 11c3 0 4-2 6-2.5S10 10 12 7.5s3-6 7-6.5" />
    </>
  ),
  // a hedge: the position's line falls while the short's mirror rises, so the two cross in the middle
  hedge: (
    <>
      <path d="M1 3c3 0 4 1.5 6 3s4 3.5 6 4.5 4 1.5 6 1.5" />
      <path d="M1 11c3 0 4-1.5 6-3s4-3.5 6-4.5 4-1.5 6-1.5" strokeDasharray="2 2" strokeOpacity={0.55} />
    </>
  ),
  // both: floor and ceiling
  either: (
    <>
      <path d="M1 2h18M1 12h18" strokeDasharray="2 2" strokeOpacity={0.55} />
      <path d="M1 7c2 0 3-2 5-2s3 4 5 4 3-3 4-3 2 1 4 1" />
    </>
  ),
  // a stepped line following a peak down
  trailing: (
    <>
      <path d="M1 12c3-1 4-6 7-8.5S11 3 12 4.5" />
      <path d="M8 6.5h4v2h3v2h4" strokeOpacity={0.55} />
      <path d="M12 4.5c1.5 2 3 5 7 8" />
    </>
  ),
  // a drop into a well
  fees: (
    <>
      <path d="M10 1.5c-1.6 2.2-2.4 3.4-2.4 4.4a2.4 2.4 0 0 0 4.8 0c0-1-.8-2.2-2.4-4.4z" />
      <path d="M3 9v3.5h14V9" />
    </>
  ),
  // one band jumping to another
  move: (
    <>
      <path d="M1 4h6M1 9h6" strokeOpacity={0.55} />
      <path d="M13 6h6M13 11h6" />
      <path d="M7.5 6.5c2-2.5 3.5-2.5 5 0" />
      <path d="M11 5l1.6 1.6L10.8 7.6" />
    </>
  ),
  // two bars levelling
  rebalance: (
    <>
      <path d="M5 12.5V4M14 12.5V7" strokeOpacity={0.55} />
      <path d="M2 8h16" strokeDasharray="2 2" />
      <path d="M5 8v4.5M14 8v4.5" />
    </>
  ),
  // a line crossing a mark, acting on another pool
  "price-trigger": (
    <>
      <path d="M1 7h8" strokeDasharray="2 2" strokeOpacity={0.55} />
      <path d="M1 11c2 0 3-6 5-8" />
      <path d="M11 7h7M15.5 4.5L18 7l-2.5 2.5" />
    </>
  ),
  order: (
    <>
      <path d="M1 10.5h18" strokeDasharray="2 2" strokeOpacity={0.55} />
      <path d="M1 3c4 0 5 3 8 4s5 2 6 4.5" />
      <circle cx="15.6" cy="10.6" r="1.6" fill="currentColor" stroke="none" />
    </>
  ),
  // the same, rising to its level
  "order-rises": (
    <>
      <path d="M1 3.5h18" strokeDasharray="2 2" strokeOpacity={0.55} />
      <path d="M1 11c4 0 5-3 8-4s5-2 6-4.5" />
      <circle cx="15.6" cy="3.4" r="1.6" fill="currentColor" stroke="none" />
    </>
  ),
  // copy trading: the leader's swap (faint), then the same swap in your wallet a beat later
  "copy-swap": (
    <>
      <path d="M1 4h8.5M7 1.5 9.5 4 7 6.5" strokeOpacity={0.45} />
      <path d="M8 10h11M16.5 7.5 19 10l-2.5 2.5" />
    </>
  ),
  // the leader's range (faint), then the same range in your wallet
  "copy-lp": (
    <>
      <path d="M1.5 2h7v5h-7z" strokeOpacity={0.45} />
      <path d="M8.5 7l3 0.5" strokeDasharray="1.5 1.5" strokeOpacity={0.55} />
      <path d="M11.5 7h7v5h-7z" />
    </>
  ),
};

/** `size` is the width (the height follows at 0.7); a larger glyph in a 40 px disc reads better a little heavier. */
export function RuleGlyph({ kind, className, title, size = 20, weight = 1.4 }: { kind: GlyphKind; className?: string; title?: string; size?: number; weight?: number }) {
  return (
    <svg
      viewBox="0 0 20 14"
      width={size}
      height={size * 0.7}
      fill="none"
      stroke="currentColor"
      strokeWidth={weight}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("shrink-0 text-signal-ink", className)}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {paths[kind]}
    </svg>
  );
}
