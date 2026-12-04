"use client";
// /pitch (the app spec): the case for Tsuneni in ten short sections, each a screen tall, with live numbers from the
// indexer and links to the proof. Arrow keys and Page Up/Down move between sections.

import { ModeLink } from "@/modes/mode-link";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownIcon, ArrowRightIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { legNames, Stopwatch } from "@/components/marks/stopwatch";
import { Seal } from "@/components/brand/seal";
import { Button } from "@/components/ui/button";
import { indexer } from "@/lib/indexer";
import { ago, latency, versusBot } from "@/lib/format";
import { actionTitle, backLine, swapLine } from "@/features/activity/activity-list";
import { useNow } from "@/hooks/use-now";
import { chainById, chainList, DOCS_URL, IS_TESTNET, OTHER_MODE_URL, testnet } from "@/modes/testnet";

function Slide({ kicker, title, children }: { kicker: string; title: string; children?: React.ReactNode }) {
  return (
    <section data-slide className="flex min-h-[calc(100dvh-7rem)] snap-start flex-col justify-center gap-6 border-b py-14 last:border-b-0">
      <p className="label-micro">{kicker}</p>
      <h2 className="max-w-[24ch] text-3xl font-semibold tracking-tight md:text-5xl">{title}</h2>
      {children}
    </section>
  );
}

export function PitchScreen() {
  const box = useRef<HTMLDivElement>(null);
  const now = useNow();
  const lat = useQuery({ queryKey: ["latency"], queryFn: indexer.latency, refetchInterval: 60_000 });
  const recent = useQuery({ queryKey: ["recent"], queryFn: indexer.recent, refetchInterval: 60_000 });
  const paired = lat.data?.pairedWithBot;
  // Base stamps milliseconds: its latest reaction reads exactly (Unichain's whole seconds read ≈)
  const latest = recent.data?.find((a) => a.chainId === 84532 && a.proof?.latencyMs) ?? recent.data?.[0];
  const latestTitle = latest ? actionTitle(latest, latest.rule ?? undefined) : "";
  const loops = lat.data?.indexed.reduce((n, r) => n + r.samples, 0);

  // keys move a section at a time (a deck you can scroll)
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!["ArrowDown", "ArrowRight", "PageDown", "ArrowUp", "ArrowLeft", "PageUp"].includes(e.key) || (e.target as HTMLElement)?.closest("input,textarea")) return;
      const slides = [...(box.current?.querySelectorAll<HTMLElement>("[data-slide]") ?? [])];
      const at = slides.findIndex((s) => s.getBoundingClientRect().top > window.innerHeight * 0.3) - 1;
      const cur = at < 0 ? (window.scrollY > 10 ? slides.length - 1 : 0) : at;
      const next = ["ArrowUp", "ArrowLeft", "PageUp"].includes(e.key) ? Math.max(0, cur - 1) : Math.min(slides.length - 1, cur + 1);
      slides[next]?.scrollIntoView({ behavior: "smooth", block: "start" });
      e.preventDefault();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const next = () => {
    const slides = [...(box.current?.querySelectorAll<HTMLElement>("[data-slide]") ?? [])];
    const after = slides.find((el) => el.getBoundingClientRect().top > 80);
    (after ?? slides[0])?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div ref={box} className="mx-auto max-w-[1000px]">
      {/* touch has no keys: a quiet control to the next section */}
      <Button variant="outline" size="sm" className="fixed right-4 bottom-6 z-30 shadow-sm" onClick={next} aria-label="Next section">
        Next <ArrowDownIcon data-icon="inline-end" />
      </Button>
      <section data-slide className="grid min-h-[calc(100dvh-7rem)] snap-start items-center gap-10 border-b py-14 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex flex-col gap-6">
          <Seal size={44} />
          <h1 className="max-w-[22ch] text-4xl font-semibold tracking-tight text-balance md:text-5xl">
            Your own rules for your Uniswap positions, run <span className="whitespace-nowrap">on-chain</span> in about a second.
          </h1>
          <p className="max-w-[52ch] text-lg text-ink-2">Tsuneni (常に, &ldquo;always&rdquo;) · Reactive Omni Buildathon · Every Second Counts</p>
        </div>
        {/* the product, live: the latest reaction anyone's rule got, swap to callback */}
        {latest?.proof?.latencyMs && (
          <Link href="/status" className="flex flex-col gap-2 rounded-xl border bg-card p-6 hover:bg-muted/40">
            <span className="label-micro">Latest reaction{latest?.chainId && chainById(Number(latest.chainId)) ? ` on ${chainById(Number(latest.chainId))!.name}` : ""} · live</span>
            <Stopwatch ms={Number(latest.proof.latencyMs)} precision={latest.proof.precision} legs={[true, true, true]} names={legNames(latest.proof.originKind)} size="lg" />
            <span className="text-sm text-ink-2">
              {[latestTitle, latest.rule ? (swapLine(latest, latest.rule) ?? backLine(latest, latest.rule)) : null, latest.callbackTimeMs && now ? ago(Number(latest.callbackTimeMs), now) : null].filter(Boolean).join(" · ")}
            </span>
            <span className="text-xs text-ink-3">swap → Reactive → callback, timed by the blocks</span>
          </Link>
        )}
      </section>

      <Slide kicker="The problem" title="Who's watching your liquidity while you sleep?">
        <ul className="grid max-w-[70ch] gap-3 text-lg text-ink-2">
          <li>A concentrated position earns only while the price is inside its range, and loses to a falling token while it sits there.</li>
          <li>Today you watch it yourself, or hand it to an automation service: a bot on a server that polls the price and sends transactions with keys it holds.</li>
          <li>
            A server is a target. In November 2026, one LP automation service lost about $310k when its off-chain backend was breached and users&apos; orders were pointed at the attacker.
          </li>
        </ul>
      </Slide>

      <Slide kicker="The idea" title="You write the rule. The chain runs it.">
        <p className="max-w-[64ch] text-lg text-ink-2">
          A rule lives on the Executor of the chain your position is on. A Reactive contract watches every swap on the pools your rules depend on and calls the Executor back when one holds. No bot, no backend, and no one holding your position.
        </p>
      </Slide>

      <Slide kicker="How it works" title="Swap → Reactive → your position">
        <ol className="grid gap-3 md:grid-cols-3">
          {[
            ["A swap crosses your trigger", "on a Uniswap v4 pool on Base or Unichain"],
            ["Reactive's Watcher reacts", `on ${IS_TESTNET ? "Lasna" : "Reactive Network"}: it reads the swap's event, checks your rule and calls back`],
            ["The Executor acts", "re-checks owner, version, drift and budget, then acts in one atomic call"],
          ].map(([t, l], i) => (
            <li key={t} className="rounded-xl border bg-card p-5">
              <span className="num text-sm text-signal-ink">{i + 1}</span>
              <p className="mt-1 font-medium">{t}</p>
              <p className="mt-1 text-sm text-ink-2">{l}</p>
            </li>
          ))}
        </ol>
      </Slide>

      <Slide kicker="What you can set" title="Rules for the whole life of a position">
        <ul className="grid gap-2 text-lg text-ink-2 md:grid-cols-2">
          <li>Follow the price: re-range when it leaves</li>
          <li>Close at a price: below, above, or whichever comes first</li>
          <li>Trailing close from the best price</li>
          <li>Collect or compound fees on a schedule</li>
          <li>Move it to another pool, or to the other chain through Across</li>
          <li>A price on one chain acting on a position on the other</li>
          <li>Then: take profit, and buy back lower</li>
          <li>Token orders that fill from your wallet</li>
        </ul>
      </Slide>

      <Slide kicker="Measured from the blocks" title="About as fast as a bot that checks every second. With no bot.">
        {paired ? (
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border bg-card p-5">
              <p className="label-micro">Reactive · no bot</p>
              <div className="mt-2 flex items-end gap-8">
                <div>
                  <div className="text-xs text-ink-3">median</div>
                  <Stopwatch ms={paired.reactive.medianMs} precision="ms" legs={[true, true, true]} names={["swap", "Reactive", "callback"]} size="lg" />
                </div>
                <div>
                  <div className="text-xs text-ink-3">p90</div>
                  <div className="num-display text-3xl font-medium">{latency(paired.reactive.p90Ms, "ms")}</div>
                </div>
              </div>
            </div>
            <div className="rounded-xl border bg-card p-5">
              <p className="label-micro">A bot polling every {paired.botPollMs / 1000} s</p>
              <div className="mt-2 flex items-end gap-8">
                <div>
                  <div className="text-xs text-ink-3">median</div>
                  <Stopwatch ms={paired.bot.medianMs} precision="ms" legs={[true, false, true]} names={["swap", "bot", "action"]} size="lg" />
                </div>
                <div>
                  <div className="text-xs text-ink-3">p90</div>
                  <div className="num-display text-3xl font-medium">{latency(paired.bot.p90Ms, "ms")}</div>
                </div>
              </div>
            </div>
            <p className="text-sm text-ink-3 md:col-span-2">
              <span className="text-foreground">{versusBot(paired.reactive, paired.bot).replace(/^./, (c) => c.toUpperCase())}.</span> Swap block time to callback block time, in milliseconds on Base Sepolia; {paired.reactive.samples} swaps each set off one of each{loops ? `; ${loops} loops on record` : ""}.{" "}
              <Link href="/status" className="text-signal-ink hover:underline">
                Every loop
              </Link>
            </p>
          </div>
        ) : (
          <p className="text-ink-2">
            Read live from our indexer:{" "}
            <Link href="/status" className="text-signal-ink hover:underline">
              see Status
            </Link>
            .
          </p>
        )}
      </Slide>

      <Slide kicker="Proof, not claims" title="Every action is three transactions you can open">
        <p className="max-w-[64ch] text-lg text-ink-2">The swap that crossed the trigger, Reactive&apos;s reaction on {IS_TESTNET ? "Lasna" : "Reactive Network"}, and the callback that acted. Each opens on its own explorer.</p>
        {recent.data && recent.data.length > 0 && (
          <p className="text-sm text-ink-3">
            The latest: {recent.data.length} reactions, the newest {recent.data[0]?.proof?.latencyMs ? latency(Number(recent.data[0].proof.latencyMs), recent.data[0].proof.precision) : ""} after its swap.{" "}
            <Link href="/status" className="text-signal-ink hover:underline">
              Open them
            </Link>
          </p>
        )}
      </Slide>

      <Slide kicker="Why Reactive" title="Only an event-driven chain can do this without a server">
        <ul className="grid max-w-[70ch] gap-3 text-lg text-ink-2">
          <li>It subscribes to swap events on other chains and reacts in its own block, with no one polling.</li>
          <li>One Watcher serves both chains, so a price on Unichain can act on a position on Base.</li>
          <li>Its callbacks are paid from your own gas budget, charged per action, so no operator pays and no operator decides.</li>
        </ul>
      </Slide>

      <Slide kicker="Safety" title="Nobody holds your position">
        <ul className="grid max-w-[70ch] gap-3 text-lg text-ink-2">
          <li>Positions stay in your wallet; you approve the Executor, and Leave cleanly undoes everything in one flow.</li>
          <li>No caller picks the router, the route or the amounts; every callback re-checks the owner, the rule&apos;s version, the price drift and your budget.</li>
          <li>Every contract is verified on Sourcify; live on Testnet, and on Mainnet as a beta; unaudited.</li>
        </ul>
      </Slide>

      <Slide kicker="Built on" title="Reactive Network, Uniswap v4, Base and Unichain">
        <div className="flex flex-wrap items-center gap-6 text-lg">
          {[
            ["/logos/reactive-mark.svg", testnet.reactive.name],
            ["/logos/uniswap.svg", "Uniswap v4"],
            ...chainList.map((c) => [c.logo, c.name]),
          ].map(([src, name]) => (
            <span key={name} className="inline-flex items-center gap-2">
              <Image src={src!} alt="" width={24} height={24} /> {name}
            </span>
          ))}
        </div>
        <p className="text-ink-2">Across for cross-chain moves, Permit2 for orders, Ponder for the index.</p>
      </Slide>

      <section data-slide className="flex min-h-[calc(100dvh-7rem)] snap-start flex-col justify-center gap-6 py-14">
        <p className="label-micro">Try it</p>
        <h2 className="max-w-[22ch] text-3xl font-semibold tracking-tight md:text-5xl">
          {IS_TESTNET ? "Live on Testnet now. Nothing to install." : "Live on Mainnet as a beta. Real funds, small amounts."}
        </h2>
        <div className="flex flex-wrap gap-3">
          <Button size="lg" asChild>
            <Link href="/">
              {IS_TESTNET ? "Try it now" : "Open the app"} <ArrowRightIcon data-icon="inline-end" />
            </Link>
          </Button>
          {!IS_TESTNET && (
            <Button size="lg" variant="outline" asChild>
              <ModeLink to="testnet" href="/">Try it on Testnet</ModeLink>
            </Button>
          )}
          <Button size="lg" variant="outline" asChild>
            <Link href="/demo">Watch the demo</Link>
          </Button>
          <Button size="lg" variant="outline" asChild>
            <a href={DOCS_URL}>Read the docs</a>
          </Button>
        </div>
      </section>
    </div>
  );
}
