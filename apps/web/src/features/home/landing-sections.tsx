"use client";
// The landing below the hero: live numbers, the rules you can set, what a second is worth against a bot, and why the
// position stays yours. A title and at most one line per section; every number comes from the indexer or the recorded
// replay, and every claim links to its evidence. How one loop runs lives in the hero's card (the three legs, each with
// its transaction), not in a section of its own.

import { useQuery } from "@tanstack/react-query";
import { ArrowRightIcon, ArrowUpRightIcon, FlaskConicalIcon, WalletIcon } from "lucide-react";
import type { ReactNode } from "react";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useWayIn } from "@/features/try/way-in";
import { NetworkOrbit } from "./network-orbit";
import { indexer } from "@/lib/indexer";
import type { GlyphKind } from "@/lib/rules";
import { cn } from "@/lib/utils";
import { DOCS_URL, IS_TESTNET, OTHER_MODE_URL, explorerAddress, testnet, testnetConfig } from "@/modes/testnet";
import type { LatencyData } from "@/lib/indexer";
import replay from "@tsuneni/shared/latency/price-replay.json";

/** The headline figures from one index: swap → callback on Base (where blocks stamp milliseconds), and how many loops. */
function figures(data: LatencyData | undefined, b: number) {
  const base = data?.indexed.find((r) => r.pair.startsWith(`${b}->${b}`) && r.pair.includes("swap"));
  const swaps = data?.indexed.filter((r) => r.pair.includes("swap"));
  const crosses = swaps?.filter((r) => r.pair.split(" ")[0].split("->")[0] !== r.pair.split(" ")[0].split("->")[1]);
  return {
    medianMs: base?.medianMs ?? null,
    p90Ms: base?.p90Ms ?? null,
    loops: swaps ? swaps.reduce((n, r) => n + r.samples, 0) : null,
    cross: crosses ? crosses.reduce((n, r) => n + r.samples, 0) : null,
  };
}

/** Testnet's index, read from the Mainnet app until Mainnet has a loop of its own (the same contracts). */
async function latencyOnTestnet(): Promise<LatencyData> {
  const res = await fetch(`${testnetConfig.indexer}/latency`, { cache: "no-store" });
  if (!res.ok) throw new Error(`indexer ${res.status}`);
  return res.json() as Promise<LatencyData>;
}

export function LandingSections() {
  const q = useQuery({ queryKey: ["latency"], queryFn: indexer.latency, refetchInterval: 60_000 });
  const own = figures(q.data, testnet.chains.base.id);
  // Mainnet before its first loop shows Testnet's measured figures, said to be Testnet's, rather than four dashes
  const needTestnet = !IS_TESTNET && !!q.data && own.medianMs == null;
  const t = useQuery({ queryKey: ["latency-testnet"], queryFn: latencyOnTestnet, refetchInterval: 60_000, enabled: needTestnet });
  const borrowed = needTestnet && t.data ? figures(t.data, testnetConfig.chains.base.id) : null;
  const f = borrowed ?? own;
  return (
    <div className="flex flex-col gap-24 pt-16 pb-8">
      <Stats {...f} onTestnet={!!borrowed} loading={q.isPending || (needTestnet && t.isPending)} down={q.isError && !q.data} />
      <NetworkOrbit />
      <RuleMenu />
      <AgainstTheClock />
      <Trust />
      <Closing />
    </div>
  );
}

/** A section's head: a mono label, a title, at most one line, and the page that has the rest. */
function Head({ label, title, line, more }: { label: string; title: ReactNode; line?: ReactNode; more?: { href: string; text: string } }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-[60ch]">
        <p className="label-micro">{label}</p>
        <h2 className="display mt-3 text-[26px] md:text-[32px]">{title}</h2>
        {line && <p className="mt-3 text-ink-2">{line}</p>}
      </div>
      {more && (
        <a href={more.href} className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-signal-ink">
          {more.text} <ArrowRightIcon className="size-3.5" />
        </a>
      )}
    </div>
  );
}

/* ── Live numbers ─────────────────────────────────────────────────────────────────────────────────────────────── */

function Stats({ medianMs, p90Ms, loops, cross, loading, down, onTestnet }: { medianMs: number | null; p90Ms: number | null; loops: number | null; cross: number | null; loading: boolean; down: boolean; onTestnet: boolean }) {
  const testnetFigures = IS_TESTNET || onTestnet;
  const sec = (ms: number | null) => (ms != null ? `${(ms / 1000).toFixed(1)} s` : "—");
  // each cell opens where its number comes from: the latency on Status, the loops in the docs' proof list
  // a figure that has nothing behind it yet says when it will (Mainnet before its first loop)
  const pending = !testnetFigures && !loading && !down && medianMs == null;
  // the index down: every figure says the same why
  const why = (has: boolean) => (down ? "the index isn't answering" : pending && !has ? "after the first Mainnet loop" : undefined);
  const cell = (label: string, value: ReactNode, href: string, note?: string) => (
    <a href={href} className="group flex flex-col gap-3 bg-card p-5 hover:bg-muted/40 md:px-6">
      <span className="label-micro flex items-center justify-between gap-2">
        {label} <ArrowUpRightIcon className="size-3 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </span>
      <span className="num-display text-[26px] leading-none md:text-[30px]">{loading ? <Skeleton className="h-8 w-20" /> : value}</span>
      {note && <span className="-mt-1 text-xs text-ink-3">{note}</span>}
    </a>
  );
  return (
    <section aria-label={testnetFigures ? "Measured on Testnet" : "Measured on Mainnet"} className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-4">
      {cell("Median loop", sec(medianMs), onTestnet ? `${OTHER_MODE_URL}/status` : "/status", onTestnet && !down ? "on Testnet, until Mainnet's first loop" : why(medianMs != null))}
      {cell("9 in 10 within", sec(p90Ms), onTestnet ? `${OTHER_MODE_URL}/status` : "/status", onTestnet ? undefined : why(p90Ms != null))}
      {cell(testnetFigures ? "Loops on Testnet" : "Loops on Mainnet", loops ?? "—", `${DOCS_URL}/docs/build/${testnetFigures ? "proof" : "mainnet"}`, down ? why(false) : undefined)}
      {cell("Cross-chain loops", cross ?? "—", `${DOCS_URL}/docs/build/${testnetFigures ? "proof" : "mainnet"}`, down ? why(false) : undefined)}
    </section>
  );
}

/* ── What you can set ─────────────────────────────────────────────────────────────────────────────────────────── */

const menu = (): { group: string; rules: { kind: GlyphKind; name: string; hint: string; doc: string }[] }[] => [
  {
    group: "Protect",
    rules: [
      { kind: "exit-falls", name: "Close at a price", hint: "if it falls, rises, or whichever first", doc: "rules" },
      { kind: "trailing", name: "Trailing close", hint: "closes on a turn from its best", doc: "rules" },
      // Mainnet's alone: the landing names it in either mode; the Testnet app never offers it
      { kind: "hedge", name: "Hedge on Hyperliquid", hint: IS_TESTNET ? "on Mainnet: short the ETH your position holds" : "short the ETH your position holds", doc: "hedge" },
    ],
  },
  {
    group: "Earn",
    rules: [
      { kind: "keep", name: "Follow the price", hint: "re-ranges when the price leaves", doc: "rules" },
      { kind: "fees", name: "Collect fees", hint: "or compound them, on a schedule", doc: "rules" },
    ],
  },
  {
    group: "Trade",
    rules: [
      { kind: "order", name: "Orders", hint: "buy or sell at a price", doc: "orders" },
      { kind: "rebalance", name: "Keep a mix", hint: "back to your split", doc: "orders" },
    ],
  },
  {
    group: "Move",
    rules: [
      { kind: "move", name: "Move it", hint: "to another pool or chain", doc: "move" },
      { kind: "price-trigger", name: "Another pool's price", hint: "act on another chain's price", doc: "price-triggers" },
    ],
  },
];

function RuleMenu() {
  return (
    <section aria-labelledby="rules" className="flex flex-col gap-8">
      <Head label="What you can set" title={<span id="rules">Protect, earn, trade, move.</span>} />
      <div className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2 lg:grid-cols-4">
        {menu().map((g) => (
          <div key={g.group} className="bg-card py-2">
            <p className="label-micro px-5 pt-3 pb-1.5">{g.group}</p>
            <ul>
              {g.rules.map((r) => (
                <li key={r.name}>
                  <a href={`${DOCS_URL}/docs/guide/${r.doc}`} className="group flex items-center gap-3 px-5 py-2 hover:bg-muted/40">
                    <RuleGlyph kind={r.kind} className="text-ink-2 group-hover:text-signal-ink" />
                    <span className="min-w-0 text-sm">
                      <span className="block font-medium">{r.name}</span>
                      <span className="block text-xs text-ink-3">{r.hint}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ── What a second is worth ───────────────────────────────────────────────────────────────────────────────────── */

/** From a replay of 30 days of real one-second ETH prices (apps/baseline/src/replay.ts): in a fast drop, how much
 *  lower one stop in ten sold for acting that much later. Who acts that late is said in plain words. */
const DELAYS: { s: number; label: string; who: string; href?: string }[] = [
  // Tsuneni's 9 in 10 land within 1.8 s, so its row reads the replay at 2 s, never rounded down to 1
  { s: 2, label: "1–2 s", who: "Tsuneni" },
  { s: 7, label: "7 s", who: "Reactive before Omni", href: `${DOCS_URL}/docs/reactive/why-omni` },
  { s: 12, label: "12 s", who: "A bot checking every 12 s" },
  { s: 60, label: "60 s", who: "A script once a minute" },
];

/** One comparison, read in one look: the later a stop acts in a fast drop, the more it loses. Each row is who acts
 *  that late and what it costs on $10,000; ours is the short bar. The measured bot run lives on Status, where it
 *  has room to say what was compared. */
function AgainstTheClock() {
  const per = replay.fastDrops.perL as unknown as Record<string, { p90Bps: number; p99Bps: number }>;
  const max = Math.max(...DELAYS.map((d) => per[d.s]?.p90Bps ?? 0));
  return (
    <section aria-labelledby="clock" className="flex flex-col gap-8">
      <Head
        label="What a second is worth"
        title={<span id="clock">The longer a stop waits, the less you get.</span>}
        line="When ETH falls fast, a stop sells lower for every second it waits. Replayed on 30 days of ETH's real prices."
        more={{ href: `${DOCS_URL}/docs/reactive/why-omni`, text: "Method and every number" }}
      />
      <div className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3">
          <span className="label-micro">Your stop acts after</span>
          <span className="label-micro" title={`The worst 1 in 10 of ${replay.fastDrops.n} fast ETH drops in 30 days of 1-second prices`}>
            You lose, per $10,000
          </span>
        </div>
        <ul className="divide-y">
          {DELAYS.map((d) => {
            const bps = per[d.s]?.p90Bps ?? 0;
            const ours = d.who === "Tsuneni";
            const who = d.href ? (
              <a href={d.href} className="underline decoration-dotted underline-offset-4 hover:text-signal-ink" title="Reactive's callbacks before Omni waited for more blocks">
                {d.who}
              </a>
            ) : (
              d.who
            );
            return (
              <li key={d.s} className="grid grid-cols-[3.5rem_minmax(0,1fr)_3.5rem] items-center gap-4 px-5 py-3.5 text-sm md:grid-cols-[4rem_13rem_minmax(0,1fr)_4rem]">
                <span className="font-mono whitespace-nowrap num">{d.label}</span>
                <span className={cn("hidden md:block", ours ? "font-medium" : "text-ink-3")}>{who}</span>
                <span className="flex min-w-0 flex-col gap-1.5">
                  <span className="h-1.5 rounded-full bg-muted">
                    <span className={cn("block h-full rounded-full", ours ? "bg-signal" : "bg-ink-3/50")} style={{ width: `${Math.max(3, (bps / max) * 100)}%` }} />
                  </span>
                  <span className={cn("text-xs md:hidden", ours ? "text-foreground" : "text-ink-3")}>{who}</span>
                </span>
                <span className={cn("text-right font-mono whitespace-nowrap num", ours && "font-medium")}>−${Math.round(bps)}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/* ── Trust ────────────────────────────────────────────────────────────────────────────────────────────────────── */

function Trust() {
  const base = testnet.chains.base;
  const items = [
    { title: "Stays in your wallet", line: "you approve, nothing is deposited", link: { href: `${DOCS_URL}/docs/how-it-works/safety`, text: "How approval works" } },
    { title: "Fixed actions", line: "no caller's router or calldata, every swap price-bounded", link: { href: explorerAddress(base.id, base.executor), text: "Read the Executor" } },
    { title: "Open to check", line: "three transactions for every action", link: { href: `${DOCS_URL}/docs/build/proof`, text: "Every loop" } },
  ];
  return (
    <section aria-labelledby="trust" className="flex flex-col gap-8">
      <Head label="Why it's safe" title={<span id="trust">Nobody holds your position.</span>} />
      <ul className="flex flex-col gap-px overflow-hidden rounded-lg border bg-border">
        {items.map((it) => (
          <li key={it.title} className="flex flex-col gap-1 bg-card px-5 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <span>
              <span className="font-medium">{it.title}</span>
              <span className="text-ink-3"> · {it.line}</span>
            </span>
            <a href={it.link.href} className="inline-flex shrink-0 items-center gap-1 text-ink-2 hover:text-signal-ink">
              {it.link.text} <ArrowRightIcon className="size-3.5" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ── Closing ──────────────────────────────────────────────────────────────────────────────────────────────────── */

function Closing() {
  const wayIn = useWayIn();
  return (
    <section className="flex flex-col gap-6 border-t pt-16 sm:flex-row sm:items-center sm:justify-between">
      <h2 className="display text-[30px] md:text-[40px]">Set it once. It&apos;s always on.</h2>
      {IS_TESTNET ? (
        <Button variant="signal" size="xl" onClick={() => wayIn.open()}>
          <FlaskConicalIcon data-icon="inline-start" /> Try it on Testnet
        </Button>
      ) : (
        <Button variant="signal" size="xl" onClick={wayIn.connectOwn}>
          <WalletIcon data-icon="inline-start" /> Connect your wallet
        </Button>
      )}
    </section>
  );
}
