"use client";
// "Make it trade" (Testnet): Tsuneni's demo trader swaps a little WETH in the demo pool on Base Sepolia, and a wallet
// that follows it watches its own copy land: the trader's swap, the Copier's reaction on Lasna, the copy in the
// follower's wallet, each lit as it lands, then the measured time. A visitor who doesn't follow it yet watches the demo
// wallet's copy (the demo wallet follows the demo trader), so every press ends in a real copy. The server presses (one at a time, a cooldown,
// daily and per-IP caps, a floor on the Copier's fuel); the copy itself runs on-chain with no server.

import { useQuery } from "@tanstack/react-query";
import { ArrowRightIcon, Loader2Icon, PlayIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Seal } from "@/components/brand/seal";
import { LiveDot } from "@/components/marks/status-chip";
import { Button } from "@/components/ui/button";
import { useAccountIndex } from "@/features/data/hooks";
import { Leg, fmtSeconds } from "@/features/home/live-loop";
import { ago } from "@/lib/format";
import { reasonText } from "@/lib/rules";
import { cn } from "@/lib/utils";
import { IS_TESTNET, explorerTx, testnet } from "@/modes/testnet";
import type { CopyOf, TradeRow, TradeState } from "@/server/demo-trade";

type Fire = { ok: true; trade: TradeRow } | { ok: false; condition: string; error?: string };
type Watch = { trade: TradeRow; reactiveTx: `0x${string}` | null; copy: CopyOf };

const WAIT_MS = 60_000;

function useTicking(on: boolean) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const first = requestAnimationFrame(() => setNow(Date.now()));
    const t = on ? setInterval(() => setNow(Date.now()), 100) : undefined;
    return () => {
      cancelAnimationFrame(first);
      if (t) clearInterval(t);
    };
  }, [on]);
  return now;
}

/** `me`: the viewer's wallet, whose copy the card waits for (it reads whether that wallet follows the demo trader). */
export function DemoTrade({ me }: { me?: string }) {
  const base = testnet.chains.base;
  const mine = useAccountIndex(me ?? "");
  const leader = testnet.demoLeader?.toLowerCase();
  const following = !!leader && (mine.data?.follows ?? []).some((f) => f.leader.toLowerCase() === leader && f.chainId === base.id && f.action === 9 && f.status === 1);
  // whose copy the card waits for: yours once you follow it, else the demo wallet's
  const watcher = following && me ? me : testnet.demoWallet;
  const state = useQuery<TradeState>({
    queryKey: ["demo-trade"],
    queryFn: async () => {
      const r = await fetch("/api/demo-trade", { cache: "no-store" });
      if (!r.ok) throw new Error(`trade ${r.status}`);
      return r.json();
    },
    refetchInterval: (q) => (q.state.data?.state === "busy" ? 2_000 : 15_000),
    enabled: IS_TESTNET,
  });
  const [pressing, setPressing] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [watchId, setWatchId] = useState<number | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  // before a press the card shows the last trade that went out (anyone's), with its copy and proof: a visitor sees a
  // real result on arrival instead of an empty timer
  const lastId = state.data?.last?.status === "sent" ? state.data.last.id : null;
  const showId = watchId ?? lastId;
  const watch = useQuery<Watch>({
    queryKey: ["demo-trade", showId, watcher.toLowerCase()],
    queryFn: async () => {
      const r = await fetch(`/api/demo-trade?id=${showId}&owner=${watcher}`, { cache: "no-store" });
      if (!r.ok) throw new Error(`trade ${r.status}`);
      return r.json();
    },
    enabled: showId != null,
    // poll until the copy lands and Reactive's leg is readable too (Lasna's logs can trail the copy), for at most a minute
    refetchInterval: (q) => {
      const d = q.state.data;
      const settled = d && ((d.copy && d.reactiveTx) || d.trade.status === "failed");
      if (settled) return false;
      // a landed copy whose reaction isn't readable yet: keep looking a while (the leg says it's finding it)
      if (d?.copy && !d.reactiveTx) return q.state.dataUpdateCount < 40 ? 3_000 : false;
      if (watchId == null) return d && Date.now() - d.trade.at < WAIT_MS ? 2_000 : false;
      return startedAt && Date.now() - startedAt > WAIT_MS ? false : 1_000;
    },
  });
  const w = watch.data;
  const settled = !!w && (!!w.copy || w.trade.status === "failed");
  const now = useTicking((watchId != null && !settled) || pressing);
  const timedOut = startedAt != null && now > 0 && now - startedAt > WAIT_MS;
  const running = watchId != null && !settled && !timedOut;

  const fire = async () => {
    setRefused(null);
    setPressing(true);
    setStartedAt(Date.now());
    try {
      const r = await fetch("/api/demo-trade", { method: "POST", cache: "no-store" });
      const f = (await r.json()) as Fire;
      if (f.ok) setWatchId(f.trade.id);
      else setRefused(f.condition === "failed" ? (f.error ?? "The trade didn't go out.") : f.condition);
    } catch {
      setRefused("The trade didn't go out. Try again in a moment.");
    } finally {
      setPressing(false);
      void state.refetch();
    }
  };

  const st = state.data?.state;
  const left = state.data ? Math.max(0, state.data.cap - state.data.usedToday) : null;
  const waitS = st === "cooldown" && state.data?.nextAt ? Math.max(0, Math.ceil((state.data.nextAt - now) / 1000)) : 0;
  const ready = st === "ready" || (st === "cooldown" && waitS === 0);
  const copy = w?.copy ?? null;
  const sinceS = running && startedAt && now ? Math.max(0, (now - startedAt) / 1000) : null;
  const side = w?.trade.side;
  const condition = refused ?? (st && st !== "ready" ? st : null);
  const late = watchId != null && timedOut && !copy && w?.trade.status !== "failed";
  const whose = following ? "your" : "the demo wallet's";
  // the footer at rest: one line (the legs above already say what a press does)
  const IDLE = following ? "One real swap on Base Sepolia; your copy lands at your size." : "One real swap on Base Sepolia; the demo wallet copies it. Press Copy trades to get yours.";

  if (!IS_TESTNET || st === "off") return null;
  return (
    <section aria-labelledby="demo-trade" className="flex flex-col rounded-lg border bg-card">
      <header className="flex items-center justify-between gap-3 border-b px-5 py-3">
        <span id="demo-trade" className="label-micro flex items-center gap-2 text-foreground">
          <LiveDot /> Make it trade · {base.name}
        </span>
        {left != null && <span className="font-mono text-xs text-ink-3 num">{left} left today</span>}
      </header>
      {/* phones: time, legs, button; wider: the legs beside the time and the button (the legs say what happens) */}
      <div className="grid gap-5 p-5 md:grid-cols-2 md:gap-x-10">
        <div className="flex items-end justify-between gap-4 md:col-start-1">
          {copy?.latencyMs != null ? (
            <Link href={`/portfolio/${watcher}?action=copy:${copy.id}`} className="num-display text-[40px] leading-none whitespace-nowrap hover:text-signal-ink sm:text-[48px]" title={`Open ${whose} copy's proof`}>
              {fmtSeconds(copy.latencyMs)}
            </Link>
          ) : (
            <span className={cn("num-display text-[40px] leading-none whitespace-nowrap sm:text-[48px]", sinceS == null && "text-ink-3")}>{sinceS != null ? `${sinceS.toFixed(1)} s` : pressing ? "0.0 s" : "–.– s"}</span>
          )}
          <span className="pb-1 text-right text-xs text-balance text-ink-3">
            {running || pressing ? "since you pressed" : `their swap to ${whose} copy`}
            {watchId == null && w?.trade.at ? <span className="block num">last trade · {ago(w.trade.at)}</span> : null}
          </span>
        </div>
        <div className="flex flex-col gap-2 md:col-start-2 md:row-span-2 md:row-start-1 md:self-center">
        <ol className="flex flex-col rounded-lg bg-sunken px-3 py-1.5">
          <Leg
            mark={<Image src="/logos/uniswap.svg" alt="" width={14} height={14} className="size-3.5" />}
            label={side ? `They ${side === "buy" ? "bought" : "sold"} WETH` : "Their trade"}
            where={base.name}
            href={w?.trade.tx ? explorerTx(base.id, w.trade.tx) : null}
            hash={w?.trade.tx ?? null}
            running={pressing}
            market
          />
          <Leg
            mark={<Image src="/logos/reactive-mark.svg" alt="" width={14} height={14} className="size-3.5" />}
            label="Copier reacts"
            where={testnet.reactive.name.replace("Reactive ", "")}
            href={w?.reactiveTx ? `${testnet.reactive.explorer}/tx/${w.reactiveTx}` : null}
            hash={w?.reactiveTx ?? null}
            running={watchId != null && !timedOut && !!w?.trade.tx && !w?.reactiveTx && w?.trade.status !== "failed"}
            landed={!!copy}
          />
          <Leg
            mark={<Seal size={14} />}
            label={following ? "Your copy" : "Demo wallet's copy"}
            where={base.name}
            href={copy ? explorerTx(base.id, copy.callbackTx) : null}
            hash={copy?.callbackTx ?? null}
            running={running && !!w?.reactiveTx && !copy}
            last
          />
        </ol>
        {copy && copy.status !== 0 && <p className="text-xs text-wait">Not copied: {reasonText[copy.reason] ?? `reason ${copy.reason}`}</p>}
        </div>
        <div className="flex flex-col gap-3 md:col-start-1">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="xl" className="flex-1" onClick={fire} disabled={!ready || pressing || running}>
            {pressing || running ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
            {pressing ? "Trading…" : running ? `Watching ${whose} copy land…` : "Make it trade"}
          </Button>
          {copy && (
            <Button variant="ghost" size="xl" asChild>
              <Link href={`/portfolio/${watcher}?action=copy:${copy.id}`}>
                Proof <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Button>
          )}
        </div>
        <p className="text-xs text-ink-3">
          {late
            ? `${following ? "Your" : "The demo wallet's"} copy hasn't landed yet: it shows in Activity when it does.`
            : condition === "cooldown"
              ? waitS > 0
                ? <span className="num">{watchId != null ? "Next trade" : "Someone just traded · next"} in {waitS} s</span>
                : IDLE
              : condition === "busy"
                ? "A trade is going out now."
                : condition === "capped"
                  ? "Today's trades are used (more at 00:00 UTC)."
                  : condition === "ip-capped"
                    ? "That's today's trades from your network."
                    : condition === "low-fuel"
                      ? (
                          <>
                            Paused: the Copier&apos;s fuel on Lasna is low, and trades resume once it&apos;s topped up.{" "}
                            <Link href="/status" className="text-signal-ink hover:underline">
                              See its fuel
                            </Link>
                          </>
                        )
                      : condition === "empty"
                        ? (
                            <>
                              Paused: the demo trader is out of tokens until it&apos;s refilled.{" "}
                              <Link href="/status" className="text-signal-ink hover:underline">
                                Status
                              </Link>
                            </>
                          )
                        : condition && condition.includes(" ")
                          ? condition
                          : IDLE}
        </p>
        </div>
      </div>
    </section>
  );
}
