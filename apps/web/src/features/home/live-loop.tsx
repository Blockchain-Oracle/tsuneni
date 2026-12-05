"use client";
// The landing's one-tap live loop (Testnet): one press, no wallet. The server moves a test pool's price on Base
// Sepolia; the Watcher on Reactive Lasna sees that swap and calls back the Executor, which re-ranges the demo wallet's
// position there. The card lights each leg as its transaction lands (swap, Reactive, callback), counts the time since
// the press while it waits, then shows the latency measured between the swap's and the callback's blocks. Limits live
// on the server (one at a time, a cooldown, daily and per-IP caps, a floor on the Watcher's fuel); the card says which
// one applies and what to do instead. With no press to show (the loop off, or nobody pressed yet) the card shows the
// latest real loop any rule ran, from the indexer, so it is never a blank form. `LiveLoopView` draws any state from
// plain data (the /dev gallery uses it).

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightIcon, CheckIcon, ExternalLinkIcon, Loader2Icon, PlayIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Seal } from "@/components/brand/seal";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { LiveDot } from "@/components/marks/status-chip";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { actionTitle } from "@/features/activity/activity-list";
import { useWayIn } from "@/features/try/way-in";
import { TestPrice } from "@/features/ticket/test-price";
import { ago, keepUnits, shortHash } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import { frameFor } from "@/lib/price";
import { describe, type GlyphKind, glyphOf } from "@/lib/rules";
import { cn } from "@/lib/utils";
import { DOCS_URL, IS_TESTNET, chainById, explorerTx, poolOn, testnet } from "@/modes/testnet";
import type { LoopRow, LoopState } from "@/server/loop";

type Fire = { ok: true; loop: LoopRow } | { ok: false; condition: string; error?: string };

/** The clock, ticking while `on` (0 until mounted: the page prerenders without one). */
function useNow(on: boolean) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    // first reading on the next frame (a set inside the effect body would cascade a render)
    const first = requestAnimationFrame(() => setNow(Date.now()));
    const t = on ? setInterval(() => setNow(Date.now()), 100) : undefined;
    return () => {
      cancelAnimationFrame(first);
      if (t) clearInterval(t);
    };
  }, [on]);
  return now;
}

export function LiveLoop() {
  const qc = useQueryClient();
  const state = useQuery<LoopState>({
    queryKey: ["live-loop"],
    queryFn: async () => {
      const r = await fetch("/api/loop", { cache: "no-store" });
      if (!r.ok) throw new Error(`loop ${r.status}`);
      return r.json();
    },
    refetchInterval: (q) => (q.state.data?.state === "busy" ? 2_000 : 15_000),
    enabled: IS_TESTNET,
  });
  // the latest loop any rule ran (indexer), for when there's no press to show
  const recent = useQuery({ queryKey: ["recent"], queryFn: indexer.recent, refetchInterval: 30_000, enabled: IS_TESTNET });
  const latest = useMemo<LatestLoop | null>(() => {
    const a = recent.data?.find((x) => x.kind === "reactive" && x.status === 0 && x.proof?.latencyMs && x.proof.originTx && x.proof.reactiveTx && x.callbackTx);
    if (!a?.proof) return null;
    const p = a.proof;
    // the rule in words, read against its own pool's price frame
    const r = a.rule ?? undefined;
    const chain = r ? chainById(r.chainId) : undefined;
    const pool = chain && r?.actionPool ? poolOn(chain, r.actionPool) : undefined;
    const frame = chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
    return {
      title: actionTitle(a, r),
      pair: frame ? `${frame.base.symbol}/${frame.quote.symbol}` : undefined,
      rule: r ? describe(r, frame) : undefined,
      glyph: a.rule ? glyphOf(a.rule) : "keep",
      latencyMs: Number(p.latencyMs),
      at: Number(a.callbackTimeMs ?? p.callbackTimeMs ?? 0),
      originChainId: p.originChainId ?? a.chainId,
      originTx: p.originTx!,
      reactiveTx: p.reactiveTx!,
      chainId: a.chainId,
      callbackTx: a.callbackTx,
      href: `/portfolio/${a.owner ?? testnet.demoWallet}?action=${a.id}`,
    };
  }, [recent.data]);
  // the press being watched: this visitor's own, or the one in flight when they arrived
  const [mine, setMine] = useState<{ id: number | null; startedAt: number } | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const watchId = mine?.id ?? (state.data?.last && ["sent", "slow"].includes(state.data.last.status) ? state.data.last.id : null);
  const press = useQuery<LoopRow>({
    queryKey: ["live-loop", watchId],
    queryFn: async () => {
      const r = await fetch(`/api/loop?id=${watchId}`, { cache: "no-store" });
      if (!r.ok) throw new Error(`loop ${r.status}`);
      return r.json();
    },
    enabled: !!watchId,
    // a done press can still lack its Lasna reaction (Lasna's logs trail the callback by a moment): keep asking for a
    // minute so the middle leg lights on its own
    refetchInterval: (q) => {
      const d = q.state.data;
      if (d?.status === "failed") return false;
      if (d?.status === "done") return !d.reactiveTx && Date.now() - d.at < 60_000 ? 1_500 : false;
      return d?.status === "slow" ? 3_000 : 600;
    },
  });
  const pressing = !!mine && mine.id == null;
  const shown: LoopRow | null = pressing ? null : ((watchId ? press.data : null) ?? state.data?.last ?? null);
  const running = pressing || (!!shown && (shown.status === "sending" || shown.status === "sent" || shown.status === "slow"));
  const now = useNow(running || state.data?.state === "cooldown");
  useEffect(() => {
    if (press.data?.status === "done") void qc.invalidateQueries({ queryKey: ["live-loop"], exact: true });
  }, [press.data?.status, qc]);
  const way = useWayIn();

  if (!IS_TESTNET) return null;

  const fire = async () => {
    setRefused(null);
    setMine({ id: null, startedAt: Date.now() });
    try {
      const r = await fetch("/api/loop", { method: "POST", cache: "no-store" });
      const body = (await r.json()) as Fire;
      if (body.ok) {
        qc.setQueryData(["live-loop", body.loop.id], body.loop);
        setMine((m) => ({ id: body.loop.id, startedAt: m?.startedAt ?? Date.now() }));
      } else {
        setMine(null);
        setRefused(body.condition === "failed" ? `The move didn't go through${body.error ? ` (${body.error})` : ""}. Nothing fired, and nothing was charged.` : body.condition);
      }
    } catch {
      setMine(null);
      setRefused("Couldn't reach the server. Nothing fired.");
    } finally {
      void state.refetch();
    }
  };

  return (
    <LiveLoopView
      state={state.data ?? null}
      loading={state.isPending || (!state.data?.last && recent.isPending)}
      unreachable={state.isError && recent.isError}
      shown={shown}
      latest={latest}
      mine={!!mine && (mine.id == null || mine.id === shown?.id)}
      startedAt={mine?.startedAt ?? null}
      pressing={pressing}
      running={running}
      refused={refused}
      now={now}
      onFire={fire}
      onTry={() => way.open({ action: "fire a loop on your own position" })}
    />
  );
}

/** A loop that already ran (any rule's, from the indexer): what the card shows when there's no press. */
export type LatestLoop = {
  title: string;
  /** the position's pair, base first ("WETH/USDC") */
  pair?: string;
  /** the rule that fired, in words */
  rule?: string;
  glyph: GlyphKind;
  latencyMs: number;
  at: number;
  originChainId: number;
  originTx: string;
  reactiveTx: string;
  /** the chain the rule acted on */
  chainId: number;
  callbackTx: string;
  href: string;
};

export type LiveLoopViewProps = {
  state: LoopState | null;
  loading: boolean;
  unreachable: boolean;
  /** the press on show: this visitor's, the one in flight, or the latest */
  shown: LoopRow | null;
  /** the latest loop any rule ran, shown when there's no press */
  latest?: LatestLoop | null;
  /** the press on show is this visitor's own */
  mine: boolean;
  /** when this visitor pressed (their clock) */
  startedAt: number | null;
  pressing: boolean;
  running: boolean;
  /** a refused press: a condition name, or a sentence */
  refused: string | null;
  now: number;
  onFire: () => void;
  onTry: () => void;
};

export function LiveLoopView(p: LiveLoopViewProps) {
  const st = p.state?.state;
  const left = p.state ? Math.max(0, p.state.cap - p.state.usedToday) : null;
  const waitS = st === "cooldown" && p.state?.nextAt ? Math.max(0, Math.ceil((p.state.nextAt - p.now) / 1000)) : 0;
  const ready = st === "ready" || (st === "cooldown" && waitS === 0);
  // the button exists while presses are possible at all; off, capped or out of fuel it gives way to a line
  const pressable = st === "ready" || st === "cooldown" || st === "busy" || p.pressing || p.running;
  const s = p.shown;
  // no press to show: the latest loop any rule ran
  const l = !s && !p.pressing ? (p.latest ?? null) : null;
  const done = s?.status === "done";
  const base = testnet.chains.base;
  const proofHref = done && s?.callbackTx ? `/portfolio/${testnet.demoWallet}?action=${base.id}-${s.callbackTx}` : (l?.href ?? null);
  // while it runs: seconds since the press (the measured figure replaces it once the callback lands)
  const sinceS = p.running && p.startedAt && p.now ? Math.max(0, (p.now - p.startedAt) / 1000) : null;
  const latencyMs = done ? s?.latencyMs : l?.latencyMs;

  // why the button is off, and what to do instead
  const condition = p.refused && !p.refused.includes(" ") ? p.refused : p.refused ? null : st !== "ready" ? (st ?? null) : null;
  // with no button on the card (presses off, capped, out of fuel) there is nothing to explain, unless this visitor
  // just pressed and was refused
  const note = p.refused?.includes(" ") ? (
    <span>{p.refused}</span>
  ) : condition && (pressable || p.refused) ? (
    <ConditionLine condition={condition} waitS={waitS} mine={p.mine} onTry={p.onTry} />
  ) : null;
  const off = !ready || p.pressing || p.running || ["ip-capped", "capped", "low-fuel", "off"].includes(p.refused ?? "");

  const originChain = l ? chainById(l.originChainId) : base;
  const actChain = l ? chainById(l.chainId) : base;
  // a cross-chain loop names both chains: the legs drop theirs on a phone
  const route = originChain && actChain && originChain.id !== actChain.id ? `${originChain.name.replace(" Sepolia", "")} → ${actChain.name}` : actChain?.name;
  const txHref = (chainId: number | undefined, h: string | null | undefined) => (h && chainId ? explorerTx(chainId, h as `0x${string}`) : null);

  return (
    <section aria-labelledby="live-loop" className="flex flex-col rounded-lg border bg-card">
      <header className="flex items-center justify-between gap-3 border-b px-5 py-3">
        <span id="live-loop" className="label-micro flex items-center gap-2 text-foreground">
          {l ? (
            <>Latest loop · {route}</>
          ) : (
            <>
              <LiveDot /> Live loop · {base.name}
            </>
          )}
        </span>
        {p.loading ? <Skeleton className="h-3.5 w-20" /> : pressable && left != null && <span className="font-mono text-xs text-ink-3 num">{left} left today</span>}
      </header>

      {p.loading && !s && !l ? (
        <div className="flex flex-col gap-4 p-5">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-12 w-32" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : p.unreachable && !s && !l ? (
        <p className="p-5 text-sm text-ink-2">
          The loop can&apos;t be read right now ·{" "}
          <a href={`${DOCS_URL}/docs/build/proof`} className="text-signal-ink hover:underline">
            every recorded loop
          </a>
        </p>
      ) : (
        <div className="flex flex-col gap-5 p-5">
          {/* the rule that fired (or fires on a press): what it did, on which pair, and the rule in words */}
          <div className="flex items-start gap-2.5">
            <RuleGlyph kind={l?.glyph ?? "keep"} className="mt-0.5" />
            <div className="min-w-0 text-sm">
              <p className="truncate">
                <span className="font-medium">{l ? l.title : "Follow the price"}</span>
                {(l ? l.pair : "WETH/USDC") && <span className="text-ink-2"> · {l ? l.pair : "WETH/USDC"}</span>}
              </p>
              <p className="mt-0.5 text-xs text-pretty text-ink-3">
                {keepUnits((l ? l.rule : undefined) ?? "Re-ranges the demo wallet's position when the price leaves it")}{" "}
                {/* the levels are the test pool's own price, not ETH's market price */}
                <TestPrice className="ml-0.5 inline-flex align-middle" />
              </p>
            </div>
          </div>

          {/* the clock: counting while it runs, the measured time once the callback lands */}
          <div className="flex items-end justify-between gap-4">
            {latencyMs != null ? (
              proofHref ? (
                <Link href={proofHref} className="num-display text-[48px] leading-none whitespace-nowrap hover:text-signal-ink" title="Open this loop's proof">
                  {fmtSeconds(latencyMs)}
                </Link>
              ) : (
                <span className="num-display text-[48px] leading-none whitespace-nowrap">{fmtSeconds(latencyMs)}</span>
              )
            ) : (
              <span className={cn("num-display text-[48px] leading-none whitespace-nowrap", sinceS == null && "text-ink-3")}>{sinceS != null ? `${sinceS.toFixed(1)} s` : "–.– s"}</span>
            )}
            <span className="pb-1 text-right text-xs text-ink-3">
              {p.running
                ? "since you pressed"
                : done
                  ? `swap to action · ${ago(s!.at, p.now || undefined)}`
                  : l
                    ? `swap to action · ${l.at ? ago(l.at, p.now || undefined) : "recorded"}`
                    : s?.status === "failed"
                      ? "didn't fire, nothing charged"
                      : "swap to action"}
            </span>
          </div>

          {/* the three legs, lit as each lands: what happens, where, and its transaction */}
          <ol className="flex flex-col rounded-lg bg-sunken px-3 py-1.5">
            <Leg
              mark={<Image src="/logos/uniswap.svg" alt="" width={14} height={14} className="size-3.5" />}
              label="Swap on Uniswap v4"
              where={originChain?.name}
              href={l ? txHref(l.originChainId, l.originTx) : txHref(base.id, s?.tx)}
              hash={l ? l.originTx : (s?.tx ?? null)}
              running={p.pressing || (p.running && !s?.tx)}
              market
            />
            <Leg
              mark={<Image src="/logos/reactive-mark.svg" alt="" width={14} height={14} className="size-3.5" />}
              label="Reactive reacts"
              where={testnet.reactive.name.replace("Reactive ", "")}
              href={(l?.reactiveTx ?? s?.reactiveTx) ? `${testnet.reactive.explorer}/tx/${l?.reactiveTx ?? s?.reactiveTx}` : null}
              hash={l ? l.reactiveTx : (s?.reactiveTx ?? null)}
              running={p.running && !!s?.tx && !s?.reactiveTx}
              landed={!!(l ? l.callbackTx : s?.callbackTx)}
            />
            <Leg
              mark={<Seal size={14} />}
              label="Your rule acts"
              where={actChain?.name}
              href={l ? txHref(l.chainId, l.callbackTx) : txHref(base.id, s?.callbackTx)}
              hash={l ? l.callbackTx : (s?.callbackTx ?? null)}
              running={p.running && !!s?.reactiveTx && !s?.callbackTx}
              last
            />
          </ol>

          <div className="flex flex-wrap items-center gap-2">
            {pressable && (
              <Button variant="outline" size="xl" className="flex-1" onClick={p.onFire} disabled={off}>
                {p.pressing || p.running ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
                {p.pressing ? "Moving the price…" : p.running ? "Watching it land…" : "Run it now"}
              </Button>
            )}
            {proofHref &&
              (pressable ? (
                <Button variant="ghost" size="xl" asChild>
                  <Link href={proofHref}>
                    Proof <ArrowRightIcon data-icon="inline-end" />
                  </Link>
                </Button>
              ) : (
                <Link href={proofHref} className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-2 hover:text-signal-ink">
                  Open the proof <ArrowRightIcon className="size-4" />
                </Link>
              ))}
          </div>
          {(note || pressable) && <p className="-mt-2 text-xs text-ink-3">{note ?? "One press moves a test pool's price. Reactive does the rest."}</p>}
        </div>
      )}
    </section>
  );
}

/** 1,200 ms → "1.2 s" (the hero's clock). */
export function fmtSeconds(ms: number) {
  return `${(ms / 1000).toFixed(1)} s`;
}

/** Why the button is off, with the way forward: one line. */
function ConditionLine({ condition, waitS, mine, onTry }: { condition: string; waitS: number; mine: boolean; onTry: () => void }) {
  const tryIt = (
    <button type="button" onClick={onTry} className="text-ink-2 underline-offset-4 hover:text-signal-ink hover:underline">
      Try it on your own position
    </button>
  );
  switch (condition) {
    case "cooldown":
      return waitS > 0 ? <span className="num">{mine ? `Next press in ${waitS} s` : `Someone just ran one · next press in ${waitS} s`}</span> : null;
    case "busy":
      return <span>A loop is running now: watch it land</span>;
    case "capped":
      return <span>Today&apos;s presses are used (more at 00:00 UTC) · {tryIt}</span>;
    case "ip-capped":
      return <span>That&apos;s today&apos;s presses from your network · {tryIt}</span>;
    case "low-fuel":
      return <span>Presses are paused to save the Watcher&apos;s fuel · {tryIt}</span>;
    case "off":
      return <span>Presses are off right now · {tryIt}</span>;
    default:
      return null;
  }
}

/** One leg of the loop. `market`: the swap is the market's, so its check is ink; Reactive's and the rule's are vermilion.
 *  `landed`: a later leg is done, so this one happened even while its hash is still being looked up (never a dash). */
export function Leg({ mark, label, where, href, hash, running, last, market, landed }: { mark: ReactNode; label: string; where?: string; href: string | null; hash: string | null | undefined; running?: boolean; last?: boolean; market?: boolean; landed?: boolean }) {
  const done = !!hash || !!landed;
  return (
    <li className="relative flex items-center gap-3 py-2">
      {!last && <span className={cn("absolute top-1/2 left-[9px] h-full w-px", done && !market ? "bg-signal/50" : "bg-line-strong")} aria-hidden />}
      <span
        className={cn(
          "relative z-10 flex size-[19px] shrink-0 items-center justify-center rounded-full",
          done ? (market ? "bg-foreground text-background" : "bg-signal-fill text-signal-foreground") : running ? "border border-signal text-signal-ink" : "border bg-card",
        )}
        aria-hidden
      >
        {running && !done ? <Loader2Icon className="size-3 animate-spin" /> : done ? <CheckIcon className="size-3" strokeWidth={3} /> : null}
      </span>
      <span className={cn("flex min-w-0 flex-1 items-center gap-2 text-sm", !done && "text-ink-3")}>
        <span className={cn("flex shrink-0", !done && "opacity-50")}>{mark}</span>
        <span className="flex min-w-0 flex-col">
          <span className="leading-snug">{label}</span>
          {where && <span className="truncate text-xs text-ink-3">{where}</span>}
        </span>
      </span>
      {href && hash ? (
        <a href={href} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 font-mono text-xs text-ink-2 hover:text-signal-ink">
          {shortHash(hash)} <ExternalLinkIcon className="size-3" aria-hidden />
        </a>
      ) : (
        <span className="inline-flex items-center gap-1 text-xs text-ink-3">
          {landed ? (
            <>
              <Loader2Icon className="size-3 animate-spin" aria-hidden /> finding its hash
            </>
          ) : (
            <span className="font-mono">{running ? "…" : "—"}</span>
          )}
        </span>
      )}
    </li>
  );
}
