"use client";
// The landing below the hero (the app spec "Landing"): how the loop works, the latency measured live from the
// blocks beside a polling bot, and why the position stays yours. Every number comes from the indexer.

import { useQuery } from "@tanstack/react-query";
import { ArrowRightIcon, BlocksIcon, RadarIcon, ShieldCheckIcon, WalletIcon, ZapIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Stopwatch } from "@/components/marks/stopwatch";
import { Skeleton } from "@/components/ui/skeleton";
import { indexer } from "@/lib/indexer";
import { latency, versusBot } from "@/lib/format";
import { DOCS_URL, testnet } from "@/modes/testnet";
import replay from "@tsuneni/shared/latency/price-replay.json";
import { LiveLoop } from "./live-loop";

const STEPS = [
  {
    icon: BlocksIcon,
    title: "A swap crosses your trigger",
    line: "Anyone's swap on a Uniswap v4 pool on Base or Unichain moves the price past a level one of your rules watches.",
  },
  {
    icon: RadarIcon,
    title: "Reactive's Watcher sees it",
    line: "Our Watcher contract on Reactive Network reads that swap's event, checks your rule, and calls back. No bot polls anything.",
  },
  {
    icon: ZapIcon,
    title: "Your Executor acts",
    line: "On the position's chain, the Executor re-checks everything and acts: re-range, exit, trade or move. Charged to your own gas budget.",
  },
];

const SAFE = [
  { icon: WalletIcon, title: "Positions stay in your wallet", line: "You approve the Executor to act on them; nothing is deposited, and you can revoke or leave in one flow." },
  { icon: ShieldCheckIcon, title: "No calldata anyone can steer", line: "Each action is fixed in the contract: no caller picks the router, the route or the amounts. Every callback re-checks the owner, the rule's version, the price drift and your budget." },
  { icon: BlocksIcon, title: "Verified, and open to check", line: "Every contract is verified on Sourcify and listed on Status; every action links its three transactions. Testnet, unaudited." },
];

export function LandingSections() {
  const q = useQuery({ queryKey: ["latency"], queryFn: indexer.latency, refetchInterval: 60_000 });
  const paired = q.data?.pairedWithBot;
  const base = q.data?.indexed.find((r) => r.pair.startsWith("84532->84532") && r.pair.includes("swap"));
  return (
    <div className="flex flex-col gap-16 pb-10">
      <LiveLoop />
      <section aria-labelledby="how" className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="label-micro">How it works</p>
            <h2 id="how" className="mt-1 text-2xl font-semibold tracking-tight">From the swap to your position, in about a second</h2>
          </div>
          <a href={`${DOCS_URL}/docs/how-it-works`} className="inline-flex items-center gap-1 text-sm text-signal hover:underline">
            The loop in detail <ArrowRightIcon className="size-3.5" />
          </a>
        </div>
        <ol className="grid gap-3 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex flex-col gap-2 rounded-xl border bg-card p-5">
              <span className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-md bg-signal-soft text-xs font-semibold text-signal num">{i + 1}</span>
                <s.icon className="size-4 text-ink-3" aria-hidden />
              </span>
              <span className="font-medium">{s.title}</span>
              <span className="text-sm text-ink-2">{s.line}</span>
            </li>
          ))}
        </ol>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-3">
          <Image src="/logos/reactive-mark.svg" alt="" width={14} height={14} /> {testnet.reactive.name}
          <span aria-hidden>·</span>
          <Image src="/logos/uniswap.svg" alt="" width={14} height={14} /> Uniswap v4
          <span aria-hidden>·</span>
          <Image src="/logos/base.svg" alt="" width={14} height={14} /> {testnet.chains.base.name}
          <span aria-hidden>·</span>
          <Image src="/logos/unichain.svg" alt="" width={14} height={14} /> {testnet.chains.unichain.name}
        </p>
      </section>

      <section aria-labelledby="speed" className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="label-micro">Measured, from the blocks</p>
            <h2 id="speed" className="mt-1 text-2xl font-semibold tracking-tight">About as fast as a bot that checks every second, with no bot</h2>
            {paired && <p className="mt-1 text-sm text-ink-2">{versusBot(paired.reactive, paired.bot)} against a bot polling every {paired.botPollMs / 1000} s.</p>}
          </div>
          <Link href="/status" className="inline-flex items-center gap-1 text-sm text-signal hover:underline">
            Every loop on Status <ArrowRightIcon className="size-3.5" />
          </Link>
        </div>
        {paired ? (
          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-xl border bg-card p-5">
              <p className="label-micro">Reactive · median</p>
              <Stopwatch ms={paired.reactive.medianMs} precision="ms" legs={[true, true, true]} names={["swap", "Reactive", "callback"]} size="lg" />
              <p className="mt-2 text-sm text-ink-2 num">p90 {latency(paired.reactive.p90Ms, "ms")}</p>
            </div>
            <div className="rounded-xl border bg-card p-5">
              <p className="label-micro">A bot polling every {paired.botPollMs / 1000} s · median</p>
              <Stopwatch ms={paired.bot.medianMs} precision="ms" legs={[true, false, true]} names={["swap", "bot", "action"]} size="lg" />
              <p className="mt-2 text-sm text-ink-2 num">p90 {latency(paired.bot.p90Ms, "ms")}</p>
            </div>
            <div className="rounded-xl border bg-card p-5 text-sm text-ink-2">
              <p className="label-micro">How it&apos;s timed</p>
              <p className="mt-2">
                The swap&apos;s block time to the callback&apos;s block time, in milliseconds on Base Sepolia. {paired.reactive.samples} swaps each set off one Reactive order and one bot order on its own Executor
                {base ? `; ${base.samples} loops of every kind so far, median ${latency(base.medianMs, base.precision)}.` : "."}
              </p>
            </div>
          </div>
        ) : q.isError ? (
          <p className="rounded-xl border bg-card p-5 text-sm text-ink-2">
            The numbers can&apos;t be read right now. They&apos;re on{" "}
            <a href={`${DOCS_URL}/docs/how-it-works/latency`} className="text-signal hover:underline">
              the latency page
            </a>
            , with every hash.
          </p>
        ) : (
          <Skeleton className="h-36 w-full" />
        )}
      </section>

      <WhatASecondBuys />

      <section aria-labelledby="safe" className="flex flex-col gap-6">
        <div>
          <p className="label-micro">Security</p>
          <h2 id="safe" className="mt-1 text-2xl font-semibold tracking-tight">Nobody holds your position, and no server can be broken into</h2>
        </div>
        <ul className="grid gap-3 md:grid-cols-3">
          {SAFE.map((s) => (
            <li key={s.title} className="flex flex-col gap-2 rounded-xl border bg-card p-5">
              <s.icon className="size-5 text-signal" aria-hidden />
              <span className="font-medium">{s.title}</span>
              <span className="text-sm text-ink-2">{s.line}</span>
            </li>
          ))}
        </ul>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href="/demo" className="text-signal hover:underline">
            Watch the demo
          </Link>
          <a href={DOCS_URL} className="text-signal hover:underline">
            Read the docs
          </a>
          <a href={`${DOCS_URL}/docs/how-it-works/safety`} className="text-signal hover:underline">
            Every check, in order
          </a>
          <Link href="/status" className="text-signal hover:underline">
            Contracts and their sources
          </Link>
        </p>
      </section>
    </div>
  );
}

/** What the seconds are worth to a stop-loss, from a replay of 30 days of real one-second ETH prices
 *  (apps/baseline/src/replay.ts): in a fast drop, how much lower one stop in ten sold for acting that much later. */
const DELAYS = [
  { s: 1, who: "this loop (median 1.0 s)" },
  { s: 7, who: "a block every seven seconds" },
  { s: 12, who: "a keeper checking every 12 s" },
  { s: 60, who: "a job that runs every minute" },
] as const;

function WhatASecondBuys() {
  const per = replay.fastDrops.perL as unknown as Record<string, { p90Bps: number; p99Bps: number }>;
  const max = Math.max(...DELAYS.map((d) => per[d.s]?.p90Bps ?? 0));
  return (
    <section aria-labelledby="second" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label-micro">Why it needs Omni</p>
          <h2 id="second" className="mt-1 text-2xl font-semibold tracking-tight">What a second is worth to a stop-loss</h2>
          <p className="mt-1 max-w-[70ch] text-sm text-ink-2">
            30 days of real one-second ETH prices. Each time ETH fell through a level while already falling fast ({replay.fastDrops.n} times), how much lower one stop in ten sold for acting that much later, per $10,000.
          </p>
        </div>
        <a href={`${DOCS_URL}/docs/reactive/why-omni`} className="inline-flex items-center gap-1 text-sm text-signal hover:underline">
          The method and every number <ArrowRightIcon className="size-3.5" />
        </a>
      </div>
      <ul className="flex flex-col gap-2.5 rounded-xl border bg-card p-5">
        {DELAYS.map((d) => {
          const bps = per[d.s]?.p90Bps ?? 0;
          return (
            <li key={d.s} className="grid grid-cols-[4.5rem_minmax(0,1fr)_5rem] items-center gap-3 text-sm">
              <span className="num font-medium">after {d.s} s</span>
              <span className="flex min-w-0 flex-col gap-1">
                <span className="h-2.5 rounded-full bg-muted">
                  <span className={d.s === 1 ? "block h-full rounded-full bg-signal" : "block h-full rounded-full bg-down/70"} style={{ width: `${Math.max(4, (bps / max) * 100)}%` }} />
                </span>
                <span className="truncate text-xs text-ink-3">{d.who}</span>
              </span>
              <span className="num text-right">${Math.round(bps)}</span>
            </li>
          );
        })}
        <li className="pt-1 text-xs text-ink-3">
          The average is close to zero at every delay: the price comes back about as often as it keeps falling. The cost of a slow loop is the bad tail, which is what a stop-loss is for. A spot-price replay, not a modelled pool exit.
        </li>
      </ul>
    </section>
  );
}
