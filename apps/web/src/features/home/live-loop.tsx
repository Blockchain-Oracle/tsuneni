"use client";
// The landing's one-tap live loop (Testnet): one press, no wallet. The server moves a test pool's price on Base
// Sepolia; the Watcher on Reactive Lasna sees that swap and calls back the Executor, which re-ranges the demo wallet's
// position there. The card lights each leg as its transaction lands (swap, Reactive, callback), counts the time since
// the press while it waits, then shows the latency measured between the swap's and the callback's blocks. Limits live
// on the server (one at a time, a cooldown, daily and per-IP caps, a floor on the Watcher's fuel); the card says which
// one applies and what to do instead. `LiveLoopView` draws any state from plain data (the /dev gallery uses it).

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLinkIcon, Loader2Icon, PlayIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { NetworkLogo } from "@/components/marks/token-pair";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useWayIn } from "@/features/try/way-in";
import { ago, latency, shortHash } from "@/lib/format";
import { IS_TESTNET, explorerTx, testnet } from "@/modes/testnet";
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
    refetchInterval: (q) => (q.state.data?.status === "done" || q.state.data?.status === "failed" ? false : q.state.data?.status === "slow" ? 3_000 : 600),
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
      loading={state.isPending}
      unreachable={state.isError}
      shown={shown}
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

export type LiveLoopViewProps = {
  state: LoopState | null;
  loading: boolean;
  unreachable: boolean;
  /** the press on show: this visitor's, the one in flight, or the latest */
  shown: LoopRow | null;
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
  const s = p.shown;
  const done = s?.status === "done";
  const proofHref = done && s?.callbackTx ? `/account/${testnet.demoWallet}?action=${testnet.chains.base.id}-${s.callbackTx}` : null;
  // while it runs: seconds since the press (the measured figure replaces it once the callback lands)
  const sinceS = p.running && p.startedAt && p.now ? Math.max(0, (p.now - p.startedAt) / 1000) : null;

  // why the button is off, and what to do instead
  const condition = p.refused && !p.refused.includes(" ") ? p.refused : p.refused ? null : st !== "ready" ? (st ?? null) : null;
  const note = p.refused?.includes(" ") ? <span>{p.refused}</span> : condition ? <ConditionLine condition={condition} waitS={waitS} mine={p.mine} onTry={p.onTry} /> : null;

  return (
    <section aria-labelledby="live-loop" className="grid gap-5 rounded-2xl border bg-card p-5 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:p-7">
      <div className="flex flex-col gap-3">
        <p className="label-micro">Live, on Testnet</p>
        <h2 id="live-loop" className="text-2xl font-semibold tracking-tight">
          Fire one loop now
        </h2>
        <p className="text-sm text-ink-2">One press moves a test pool&apos;s price on Base Sepolia. Watch Reactive answer. No wallet needed.</p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          {/* a refusal that holds for the rest of the day (or until the Watcher is funded) keeps the button off too */}
          <Button size="lg" onClick={p.onFire} disabled={!ready || p.pressing || p.running || ["ip-capped", "capped", "low-fuel", "off"].includes(p.refused ?? "")}>
            {p.pressing ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
            {p.pressing ? "Moving the price…" : p.running ? "Waiting for the callback…" : "Fire a live loop"}
          </Button>
          {p.loading ? <Skeleton className="h-4 w-24" /> : left != null && <span className="text-xs text-ink-3 num">{left} left today</span>}
        </div>
        {note && <p className="text-sm text-ink-2">{note}</p>}
      </div>

      <div className="flex flex-col justify-between gap-4 rounded-xl bg-muted/40 p-4">
        {p.pressing || s ? (
          <>
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
              {done && s?.latencyMs != null ? (
                <span className="flex flex-col gap-1">
                  {proofHref ? (
                    <Link href={proofHref} className="num-display text-display font-medium leading-none hover:text-signal" title="Open this loop's proof">
                      {latency(s.latencyMs, "ms")}
                    </Link>
                  ) : (
                    <span className="num-display text-display font-medium leading-none">{latency(s.latencyMs, "ms")}</span>
                  )}
                  <span className="text-xs text-ink-3">from the swap&apos;s block to the callback&apos;s block</span>
                </span>
              ) : (
                <span className="flex flex-col gap-1">
                  <span className="num-display text-display font-medium leading-none text-ink-3">{sinceS != null ? `${sinceS.toFixed(1)} s` : "—"}</span>
                  <span className="text-xs text-ink-3">{sinceS != null ? "since you pressed; the measured time shows when the callback lands" : s?.status === "failed" ? "this press didn't fire" : ""}</span>
                </span>
              )}
              <span className="text-xs text-ink-3">
                {done ? (s?.outcome === 0 ? "Re-ranged the demo position" : "The Executor skipped it, and says why on Status") : ""}
                {!p.running && s ? `${done ? " · " : ""}${ago(s.at, p.now || undefined)}` : ""}
              </span>
            </div>
            <ol className="grid gap-1.5 text-sm">
              <Leg label="Swap on Base Sepolia" short="Swap · Base" chain="base" hash={s?.tx ?? null} />
              <Leg label="Reaction on Reactive Lasna" short="Reaction · Lasna" chain="reactive" hash={s?.reactiveTx ?? null} />
              <Leg
                label="Callback on Base Sepolia"
                short="Callback · Base"
                chain="base"
                hash={s?.callbackTx ?? null}
                after={done && s?.latencyMs != null ? `+${latency(s.latencyMs, "ms")}` : null}
              />
            </ol>
            <p className="text-xs text-ink-3">
              {s?.status === "slow"
                ? "The callback hasn't landed yet; it shows here when it does. "
                : s?.status === "failed"
                  ? `The move didn't go through${s.error ? ` (${s.error})` : ""}. Nothing fired, and nothing was charged. `
                  : ""}
              {proofHref && (
                <Link href={proofHref} className="text-signal hover:underline">
                  Open the proof
                </Link>
              )}
              {proofHref && " · "}
              <Link href={`/account/${testnet.demoWallet}?tab=activity`} className="text-signal hover:underline">
                The demo wallet
              </Link>
            </p>
          </>
        ) : p.loading ? (
          <Skeleton className="h-28 w-full" />
        ) : p.unreachable ? (
          <p className="text-sm text-ink-2">
            The live loop can&apos;t be reached right now. Every recorded loop is on{" "}
            <Link href="/status" className="text-signal hover:underline">
              Status
            </Link>
            .
          </p>
        ) : (
          <p className="text-sm text-ink-2">The three transactions show here as they land: the swap, the Watcher&apos;s reaction, the callback.</p>
        )}
      </div>
    </section>
  );
}

/** Why the button is off, with the way forward. */
function ConditionLine({ condition, waitS, mine, onTry }: { condition: string; waitS: number; mine: boolean; onTry: () => void }) {
  const status = (
    <Link href="/status" className="text-signal hover:underline">
      Status
    </Link>
  );
  const tryIt = (
    <button type="button" onClick={onTry} className="text-signal hover:underline">
      Try on Testnet
    </button>
  );
  switch (condition) {
    case "cooldown":
      return waitS > 0 ? <span className="num">{mine ? `The next press opens in ${waitS} s.` : `Someone just fired one. The next press opens in ${waitS} s.`}</span> : null;
    case "busy":
      return <span>A loop is running now; watch it land here.</span>;
    case "capped":
      return (
        <span>
          Today&apos;s live loops are used; more open at 00:00 UTC. Every loop is on {status}, and {tryIt} fires one on your own position.
        </span>
      );
    case "ip-capped":
      return <span>That&apos;s today&apos;s loops from your network. {tryIt} fires one on your own position.</span>;
    case "low-fuel":
      return <span>Paused to keep the Watcher&apos;s fuel for everyone&apos;s rules; {status} shows its balance. {tryIt} still works.</span>;
    case "off":
      return <span>The live loop is off right now (its rule isn&apos;t being watched, or the server&apos;s key isn&apos;t set). Every recorded loop is on {status}.</span>;
    default:
      return null;
  }
}

function Leg({ label, short, chain, hash, after }: { label: string; short: string; chain: "base" | "reactive"; hash: string | null; after?: string | null }) {
  const c = chain === "base" ? testnet.chains.base : undefined;
  const href = hash ? (chain === "reactive" ? `${testnet.reactive.explorer}/tx/${hash}` : explorerTx(testnet.chains.base.id, hash as `0x${string}`)) : null;
  return (
    <li className="flex items-center gap-2">
      <span className={hash ? "shrink-0" : "shrink-0 opacity-40"}>
        <NetworkLogo chain={c} size={16} />
      </span>
      <span className={hash ? "min-w-0 truncate" : "min-w-0 truncate text-ink-3"}>
        <span className="sm:hidden">{short}</span>
        <span className="hidden sm:inline">{label}</span>
      </span>
      {after && <span className="shrink-0 text-xs text-signal num">{after}</span>}
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-mono text-xs text-signal hover:underline">
          {shortHash(hash!)} <ExternalLinkIcon className="size-3" aria-hidden />
        </a>
      ) : (
        <span className="ml-auto text-xs text-ink-3">…</span>
      )}
    </li>
  );
}
