"use client";
// The landing's one-tap live loop (Testnet): one press, no wallet. The server moves a test pool's price on Base
// Sepolia; the Watcher on Reactive Lasna sees that swap and calls back the Executor, which re-ranges the demo wallet's
// position there. The card lights each leg as its transaction lands (swap, Reactive, callback), with a running clock,
// then the measured latency from the blocks. Limits live on the server (one at a time, a cooldown, daily and per-IP
// caps, a floor on the Watcher's fuel); the card only says which one applies.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLinkIcon, Loader2Icon, PlayIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Stopwatch } from "@/components/marks/stopwatch";
import { Button } from "@/components/ui/button";
import { latency, shortHash } from "@/lib/format";
import { IS_TESTNET, explorerTx, testnet } from "@/modes/testnet";
import type { LoopRow, LoopState } from "@/server/loop";

type Fire = { ok: true; loop: LoopRow } | { ok: false; condition: string; error?: string };

const words: Record<string, string> = {
  cooldown: "Someone just fired one. The next press opens in a moment.",
  capped: "Today's live loops are used. Every one is on Status, and Try on Testnet fires one on your own position.",
  "ip-capped": "That's today's loops from your network. Try on Testnet fires one on your own position.",
  "low-fuel": "Paused to keep the Watcher's fuel for everyone's rules. Status shows its balance.",
  off: "The live loop is off right now. Every recorded loop is on Status.",
};

/** The clock, ticking while `on` (0 until mounted: the page prerenders without one). */
function useNow(on: boolean) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    setNow(Date.now());
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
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
  const [mine, setMine] = useState<{ id: number; startedAt: number } | null>(null);
  const [pressing, setPressing] = useState(false);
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
  const shown: LoopRow | null = (watchId ? press.data : null) ?? state.data?.last ?? null;
  const running = !!shown && (shown.status === "sending" || shown.status === "sent" || shown.status === "slow");
  const now = useNow(running || state.data?.state === "cooldown");
  useEffect(() => {
    if (press.data?.status === "done") void qc.invalidateQueries({ queryKey: ["live-loop"], exact: true });
  }, [press.data?.status, qc]);

  if (!IS_TESTNET) return null;

  const fire = async () => {
    setPressing(true);
    setRefused(null);
    const startedAt = Date.now();
    try {
      const r = await fetch("/api/loop", { method: "POST", cache: "no-store" });
      const body = (await r.json()) as Fire;
      if (body.ok) {
        setMine({ id: body.loop.id, startedAt });
        qc.setQueryData(["live-loop", body.loop.id], body.loop);
      } else {
        setRefused(body.condition === "failed" ? `The move didn't go through${body.error ? `: ${body.error}` : ""}. Nothing fired, and nothing was charged.` : (words[body.condition] ?? "Not right now."));
      }
    } catch {
      setRefused("Couldn't reach the server. Nothing fired.");
    } finally {
      setPressing(false);
      void state.refetch();
    }
  };

  const st = state.data?.state;
  const legs: [boolean, boolean, boolean] = [!!shown?.tx, !!shown?.reactiveTx || !!shown?.callbackTx, !!shown?.callbackTx];
  // while it runs: the clock from the swap's block (or the press) to now; once done, the measured time between blocks
  const since = shown?.originMs ?? mine?.startedAt ?? null;
  const ms = shown?.status === "done" ? shown.latencyMs : running && since ? Math.max(0, now - since) : (shown?.latencyMs ?? null);
  const waitS = st === "cooldown" && state.data?.nextAt ? Math.max(0, Math.ceil((state.data.nextAt - now) / 1000)) : 0;
  const ready = st === "ready" || (st === "cooldown" && waitS === 0);

  return (
    <section aria-labelledby="live-loop" className="grid gap-5 rounded-2xl border bg-card p-5 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:p-7">
      <div className="flex flex-col gap-3">
        <p className="label-micro">Live, on Testnet</p>
        <h2 id="live-loop" className="text-2xl font-semibold tracking-tight">
          Fire one loop now
        </h2>
        <p className="text-sm text-ink-2">
          One press moves a test pool&apos;s price on Base Sepolia. Reactive&apos;s Watcher on Lasna sees that swap and calls back the Executor, which re-ranges a position in our demo wallet. No wallet needed: the press is ours, the rule it sets off runs on-chain.
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <Button size="lg" onClick={fire} disabled={!ready || pressing || running}>
            {pressing ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
            {pressing ? "Moving the price…" : running ? "Running…" : "Fire a live loop"}
          </Button>
          {state.data && (
            <span className="text-xs text-ink-3 num">
              {st === "cooldown" && waitS > 0 ? `Next press in ${waitS} s · ` : ""}
              {state.data.usedToday} of {state.data.cap} today
            </span>
          )}
        </div>
        {(refused || (st && words[st] && !running)) && <p className="text-sm text-ink-2">{refused ?? words[st!]}</p>}
      </div>

      <div className="flex flex-col justify-between gap-4 rounded-xl bg-muted/40 p-4">
        {shown ? (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <Stopwatch ms={ms} precision="ms" legs={legs} names={["swap", "Reactive", "callback"]} size="lg" />
              <span className="text-xs text-ink-3">
                {shown.status === "done"
                  ? shown.outcome === 0
                    ? "Re-ranged · swap block to callback block"
                    : "Acted, and the Executor skipped it (it says why on Status)"
                  : shown.status === "slow"
                    ? "Reactive is slower than usual right now; the callback shows here when it lands"
                    : shown.status === "failed"
                      ? "Didn't fire"
                      : "Waiting for the callback…"}
              </span>
            </div>
            <ol className="grid gap-1.5 text-sm">
              <Leg n={1} label="Swap on Base Sepolia" short="Swap · Base" chainId={testnet.chains.base.id} hash={shown.tx} />
              <Leg n={2} label="Reaction on Reactive Lasna" short="Reaction · Lasna" chainId={testnet.reactive.id} hash={shown.reactiveTx} />
              <Leg n={3} label="Callback on Base Sepolia" short="Callback · Base" chainId={testnet.chains.base.id} hash={shown.callbackTx} />
            </ol>
            <p className="text-xs text-ink-3">
              {shown.status === "done" && shown.latencyMs != null ? `${latency(shown.latencyMs, "ms")} from the swap's block to the callback's block, as Base Sepolia stamps them. ` : ""}
              <Link href={`/account/${testnet.demoWallet}?tab=activity`} className="text-signal hover:underline">
                See it in the demo wallet
              </Link>
            </p>
          </>
        ) : state.isError ? (
          <p className="text-sm text-ink-2">The live loop can&apos;t be reached right now. Every recorded loop is on Status.</p>
        ) : (
          <p className="text-sm text-ink-2">The three transactions show here as they land: the swap, the Watcher&apos;s reaction, the callback.</p>
        )}
      </div>
    </section>
  );
}

function Leg({ n, label, short, chainId, hash }: { n: number; label: string; short: string; chainId: number; hash: string | null }) {
  return (
    <li className="flex items-center gap-2">
      <span className={`flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold num ${hash ? "bg-signal text-white" : "border text-ink-3"}`}>{n}</span>
      <span className={hash ? "min-w-0 truncate" : "min-w-0 truncate text-ink-3"}>
        <span className="sm:hidden">{short}</span>
        <span className="hidden sm:inline">{label}</span>
      </span>
      {hash ? (
        <a href={chainId === testnet.reactive.id ? `${testnet.reactive.explorer}/tx/${hash}` : explorerTx(chainId, hash as `0x${string}`)} target="_blank" rel="noreferrer" className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-mono text-xs text-signal hover:underline">
          {shortHash(hash)} <ExternalLinkIcon className="size-3" aria-hidden />
        </a>
      ) : (
        <span className="ml-auto text-xs text-ink-3">…</span>
      )}
    </li>
  );
}
