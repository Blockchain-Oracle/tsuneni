// Status chips for rules, ranges and actions. Indigo only for "the rules are on it"; green/red only for range and
// gains; amber for waiting, mirroring and skips (context/design/look.md).
import { cn } from "@/lib/utils";

export type Tone = "signal" | "up" | "down" | "wait" | "muted";

const tones: Record<Tone, string> = {
  signal: "bg-signal-soft text-signal",
  up: "bg-up-soft text-up",
  down: "bg-down-soft text-down",
  wait: "bg-wait-soft text-wait",
  muted: "bg-muted text-ink-2",
};

export function LiveDot({ tone = "signal", className }: { tone?: Tone; className?: string }) {
  return (
    <span className={cn("relative inline-flex size-1.5 shrink-0", className)} aria-hidden>
      <span className={cn("absolute inset-0 rounded-full animate-breathe", tone === "signal" ? "bg-signal" : tone === "up" ? "bg-up" : tone === "down" ? "bg-down" : tone === "wait" ? "bg-wait" : "bg-ink-3")} />
    </span>
  );
}

export function StatusChip({ tone, live, children, className }: { tone: Tone; live?: boolean; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-sm px-2 text-xs font-medium whitespace-nowrap", tones[tone], className)}>
      {live && <LiveDot tone={tone} />}
      {children}
    </span>
  );
}
