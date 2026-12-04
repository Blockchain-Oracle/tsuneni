"use client";
// The dead ends (404, a page that broke, a position that isn't there) in the product's own picture: a position's range
// on a loop, the one job Tsuneni does. The price drifts out of the band, the three legs light (swap · Reactive ·
// callback) at the measured median's pace, and the band re-ranges around the price. Out of range is the state that holds
// longest, because that is what a dead link is (and what a still frame or a screenshot should catch); re-ranged is brief.
// With reduced motion it stays on the out-of-range frame. The footnote is a real loop, with its proof.
import { XIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { legNames } from "@/components/marks/stopwatch";
import { ago } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import { ACTION, OUTCOME } from "@/lib/rules";
import { cn } from "@/lib/utils";
import { chainById, testnet } from "@/modes/testnet";

type Phase = "out" | "react" | "in";
type Frame = { phase: Phase; band: number; price: number; legs: number };

/** band width and the needle's overshoot past an edge, in % of the track */
const WIDTH = 34;
const PAST = 10;
/** the needle stays between these, so a band centred on it never meets the track's ends */
const LOW = 21;
const HIGH = 79;
const FIRST: Frame = { phase: "out", band: 16, price: 16 + WIDTH + PAST + 4, legs: 0 };
/** out of range holds the longest; re-ranged is brief */
const HOLD_OUT = 2600;
const HOLD_IN = 900;
/** the band's glide (its CSS duration): it turns green and the chip says "Re-ranged" only once it covers the price */
const GLIDE = 600;
/** the needle's 900 ms move (ease-in-out) crosses the band's edge about this far in: the chip flips then, not before */
const CROSS = 400;

/** Runs the loop: hold out of range → legs light over the median → band re-ranges → price drifts out the other side. */
function useLoop(medianMs: number, run: boolean) {
  const [f, setF] = useState<Frame>(FIRST);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    if (!run) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let alive = true;
    const at = (ms: number, fn: () => void) => timers.current.push(setTimeout(() => alive && fn(), ms));
    const leg = Math.max(medianMs, 600) / 2;
    const cycle = (from: Frame) => {
      // out of range: hold, then the three legs at the measured pace
      at(HOLD_OUT, () => setF((x) => ({ ...x, phase: "react", legs: 1 })));
      at(HOLD_OUT + leg, () => setF((x) => ({ ...x, legs: 2 })));
      at(HOLD_OUT + 2 * leg, () => setF((x) => ({ ...x, legs: 3 })));
      // the callback lands: the band glides around the price, and only once it covers it is the position re-ranged
      const band = Math.min(Math.max(from.price - WIDTH / 2, 4), 96 - WIDTH);
      const landed = HOLD_OUT + 2 * leg + 120;
      at(landed, () => setF((x) => ({ ...x, band })));
      at(landed + GLIDE, () => setF((x) => ({ ...x, phase: "in" })));
      // re-ranged briefly, then the price drifts out again, on whichever side keeps it between LOW and HIGH
      const price = band + WIDTH + PAST <= HIGH ? band + WIDTH + PAST : Math.max(band - PAST, LOW);
      const drift = landed + GLIDE + HOLD_IN;
      at(drift, () => setF((x) => ({ ...x, legs: 0, price })));
      at(drift + CROSS, () => {
        const next: Frame = { phase: "out", band, price, legs: 0 };
        setF(next);
        cycle(next);
      });
    };
    cycle(FIRST);
    const list = timers.current;
    return () => {
      alive = false;
      list.forEach(clearTimeout);
      timers.current = [];
    };
  }, [medianMs, run]);
  return f;
}

/**
 * The bar and its legs. `broke`: no loop. The picture says which layer failed: the chain and Reactive are lit and the
 * band is green (positions untouched), only the page has the cross. Never "callback" here: a crossed callback is a failed
 * action on someone's position everywhere else in Tsuneni.
 */
function LoopCard({ f, broke }: { f: Frame; broke?: boolean }) {
  const out = !broke && f.phase !== "in";
  const names = broke ? ["chain", "Reactive", "page"] : legNames("swap");
  const chip = broke
    ? { text: "Page failed", cls: "bg-down-soft text-down" }
    : f.phase === "out"
      ? { text: "Out of range", cls: "bg-wait-soft text-wait" }
      : f.phase === "react"
        ? { text: "Re-ranging", cls: "bg-signal-soft text-signal-ink" }
        : { text: "Re-ranged", cls: "bg-up-soft text-up" }; // the real time is the footnote's, with its proof
  return (
    <div className="w-full rounded-xl border bg-card px-5 pt-4 pb-4 sm:px-7" aria-hidden>
      <div className="relative h-16">
        {/* track */}
        <div className="absolute inset-x-0 bottom-4 h-px bg-line-strong" />
        {/* band */}
        <div
          className={cn(
            "absolute bottom-[11px] h-[11px] rounded-[3px] border transition-[left,background-color,border-color] duration-600 ease-in-out",
            out ? "border-wait/60 bg-wait-soft" : "border-up/50 bg-up-soft",
          )}
          style={{ left: `${broke ? 30 : f.band}%`, width: `${WIDTH}%` }}
        />
        {/* needle: the price */}
        <div className="absolute top-0 bottom-0 -translate-x-1/2 transition-[left] duration-[900ms] ease-in-out" style={{ left: `${broke ? 47 : f.price}%` }}>
          <div className="absolute bottom-[7px] left-1/2 h-[30px] w-[2px] -translate-x-1/2 bg-foreground" />
          <div className={cn("absolute bottom-[34px] left-1/2 size-[11px] -translate-x-1/2 rounded-full border-2 border-card transition-colors duration-300", out ? "bg-wait" : "bg-foreground")} />
        </div>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="flex items-center gap-x-3 text-xs text-ink-3">
          {names.map((name, i) => {
            const failed = broke && i === 2;
            const lit = broke ? i < 2 : f.legs > i;
            return (
              <span key={name} className="inline-flex items-center gap-1">
                {failed ? (
                  // a failed leg is a cross, not a dot: raspberry beside vermilion reads as the same colour at 8 px
                  <XIcon className="size-3 text-down" strokeWidth={3} />
                ) : (
                  <span className={cn("size-2 rounded-full transition-colors duration-200", lit ? "bg-signal" : "border border-ink-3")} />
                )}
                {name}
              </span>
            );
          })}
        </span>
        <span className={cn("num rounded-sm px-1.5 py-0.5 text-xs font-medium transition-colors duration-300", chip.cls)}>{chip.text}</span>
      </div>
    </div>
  );
}

/** The newest real re-range anyone's rule made, with its proof: the loop above is this, for real. */
function RealLoop() {
  const recent = useQuery({ queryKey: ["recent"], queryFn: indexer.recent, refetchInterval: 60_000 });
  const a = recent.data?.find((x) => x.rule?.action === ACTION.RERANGE && x.status === OUTCOME.DONE && x.proof?.latencyMs);
  if (!a?.proof?.latencyMs) return null;
  const chain = chainById(a.chainId);
  return (
    <p className="text-balance text-xs text-ink-3">
      Last real re-range: <span className="num text-ink-2">{(Number(a.proof.latencyMs) / 1000).toFixed(1)} s</span>
      {chain && (
        <>
          {" "}
          <span className="whitespace-nowrap">on {chain.name}</span>
        </>
      )}
      {a.callbackTimeMs && `, ${ago(Number(a.callbackTimeMs))}`}{" "}
      {/* the link never wraps away from its dot */}
      <span className="whitespace-nowrap">
        ·{" "}
        <Link href={`/portfolio/${a.owner ?? testnet.demoWallet}?action=${a.id}`} className="text-signal-ink underline-offset-2 hover:underline">
          See its proof
        </Link>
      </span>
    </p>
  );
}

/**
 * A dead end, drawn as the product's loop. `code` is the big numeral ("404"; its middle digit is the price: amber while
 * out of range, ink once re-ranged), `label` the mono line above it, `title` and `line` say what happened, `actions`
 * the way on.
 */
export function OffRange({
  code,
  label,
  title,
  line,
  actions,
  broke,
}: {
  code?: string;
  label: ReactNode;
  title: ReactNode;
  line?: ReactNode;
  actions: ReactNode;
  broke?: boolean;
}) {
  const lat = useQuery({ queryKey: ["latency"], queryFn: indexer.latency, refetchInterval: 60_000 });
  const median = lat.data?.indexed.find((r) => r.pair.startsWith("84532->84532") && r.pair.includes("swap"))?.medianMs ?? 1000;
  const f = useLoop(median, !broke);
  const out = !broke && f.phase !== "in";
  return (
    <section className="mx-auto flex w-full max-w-xl flex-col items-center gap-6 px-4 py-16 text-center md:py-24">
      <p className="label-micro num max-w-full truncate">{label}</p>
      {code && (
        <p className="num-display -my-2 text-[clamp(88px,22vw,168px)] leading-none font-medium tracking-[-0.05em] select-none" aria-hidden>
          {code[0]}
          {/* its colour turns with the needle's dot (300 ms); only the drop takes the needle's 900 ms */}
          <span
            className={cn("inline-block", broke ? "text-down" : out ? "translate-y-[0.06em] text-wait" : "text-foreground")}
            style={{ transition: "color 300ms ease-in-out, transform 900ms ease-in-out" }}
          >
            {code[1]}
          </span>
          {code.slice(2)}
        </p>
      )}
      <LoopCard f={f} broke={broke} />
      <div className="flex flex-col items-center gap-2">
        <h1 className="display text-2xl md:text-[28px]">{title}</h1>
        {line && <p className="max-w-[52ch] text-balance text-ink-2">{line}</p>}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">{actions}</div>
      {!broke && <RealLoop />}
    </section>
  );
}
