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
import { indexer } from "@/lib/indexer";
import type { GlyphKind } from "@/lib/rules";
import { cn } from "@/lib/utils";
import { DOCS_URL, IS_TESTNET, explorerAddress, testnet } from "@/modes/testnet";
import replay from "@tsuneni/shared/latency/price-replay.json";

export function LandingSections() {
  const q = useQuery({ queryKey: ["latency"], queryFn: indexer.latency, refetchInterval: 60_000 });
  // the headline figure: swap → callback on Base (this mode's Base: Sepolia on Testnet), where blocks stamp milliseconds
  const b = testnet.chains.base.id;
  const base = q.data?.indexed.find((r) => r.pair.startsWith(`${b}->${b}`) && r.pair.includes("swap"));
  const loops = q.data?.indexed.filter((r) => r.pair.includes("swap")).reduce((n, r) => n + r.samples, 0);
  const cross = q.data?.indexed.filter((r) => r.pair.includes("swap") && r.pair.split(" ")[0].split("->")[0] !== r.pair.split(" ")[0].split("->")[1]).reduce((n, r) => n + r.samples, 0);
  return (
    <div className="flex flex-col gap-24 pt-16 pb-8">
      <Stats medianMs={base?.medianMs ?? null} p90Ms={base?.p90Ms ?? null} loops={loops ?? null} cross={cross ?? null} loading={q.isPending} down={q.isError && !q.data} />
      <RuleMenu />
      <AgainstTheClock paired={q.data?.pairedWithBot ?? null} loading={q.isPending} />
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

function Stats({ medianMs, p90Ms, loops, cross, loading, down }: { medianMs: number | null; p90Ms: number | null; loops: number | null; cross: number | null; loading: boolean; down: boolean }) {
  const sec = (ms: number | null) => (ms != null ? `${(ms / 1000).toFixed(1)} s` : "—");
  // each cell opens where its number comes from: the latency on Status, the loops in the docs' proof list
  // a figure that has nothing behind it yet says when it will (Mainnet before its first loop)
  const pending = !IS_TESTNET && !loading && !down && medianMs == null;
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
    <section aria-label={IS_TESTNET ? "Measured on Testnet" : "Measured on Mainnet"} className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-4">
      {cell("Median loop", sec(medianMs), "/status", why(medianMs != null))}
      {cell("9 in 10 within", sec(p90Ms), "/status", why(p90Ms != null))}
      {cell(IS_TESTNET ? "Loops on Testnet" : "Loops on Mainnet", loops ?? "—", `${DOCS_URL}/docs/build/${IS_TESTNET ? "proof" : "mainnet"}`, down ? why(false) : undefined)}
      {cell("Cross-chain loops", cross ?? "—", `${DOCS_URL}/docs/build/${IS_TESTNET ? "proof" : "mainnet"}`, down ? why(false) : undefined)}
    </section>
  );
}

/* ── What you can set ─────────────────────────────────────────────────────────────────────────────────────────── */

const MENU: { group: string; rules: { kind: GlyphKind; name: string; hint: string; doc: string }[] }[] = [
  {
    group: "Protect",
    rules: [
      { kind: "exit-falls", name: "Close at a price", hint: "if it falls, rises, or whichever first", doc: "rules" },
      { kind: "trailing", name: "Trailing close", hint: "closes on a turn from its best", doc: "rules" },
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
        {MENU.map((g) => (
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
 *  lower one stop in ten sold for acting that much later. */
const DELAYS: { s: number; label: string; who: string; href?: string }[] = [
  // Tsuneni's 9 in 10 land within 1.8 s, so its row reads the replay at 2 s, never rounded down to 1
  { s: 2, label: "1–2 s", who: "Tsuneni" },
  { s: 7, label: "7 s", who: "Reactive before Omni", href: `${DOCS_URL}/docs/reactive/why-omni` },
  { s: 12, label: "12 s", who: "A keeper every 12 s" },
  { s: 60, label: "60 s", who: "A job every minute" },
];

type Paired = { botPollMs: number; reactive: { medianMs: number; p90Ms: number; samples: number }; bot: { medianMs: number; p90Ms: number } } | null;

/** One comparison: how much lower a stop sold for acting that much later (the replay), with what was measured on
 *  Testnet, ours and a polling bot's, as the footnote. */
function AgainstTheClock({ paired, loading }: { paired: Paired; loading: boolean }) {
  const per = replay.fastDrops.perL as unknown as Record<string, { p90Bps: number; p99Bps: number }>;
  const max = Math.max(...DELAYS.map((d) => per[d.s]?.p90Bps ?? 0));
  const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  return (
    <section aria-labelledby="clock" className="flex flex-col gap-8">
      <Head label="What a second is worth" title={<span id="clock">Bot speed, with no bot.</span>} more={{ href: `${DOCS_URL}/docs/reactive/why-omni`, text: "Method and every number" }} />
      <div className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3">
          <span className="label-micro">A stop that acts after</span>
          <span className="label-micro" title={`${replay.fastDrops.n} fast ETH drops in 30 days of 1-second prices`}>
            Sold lower per $10k · worst 1 in 10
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
              <li key={d.s} className="grid grid-cols-[3.5rem_minmax(0,1fr)_3.5rem] items-center gap-4 px-5 py-3.5 text-sm md:grid-cols-[4rem_12rem_minmax(0,1fr)_4rem]">
                <span className="font-mono whitespace-nowrap num">{d.label}</span>
                <span className={cn("hidden md:block", ours ? "font-medium" : "text-ink-3")}>{who}</span>
                <span className="flex min-w-0 flex-col gap-1.5">
                  <span className="h-1.5 rounded-full bg-muted">
                    <span className={cn("block h-full rounded-full", ours ? "bg-signal" : "bg-ink-3/50")} style={{ width: `${Math.max(3, (bps / max) * 100)}%` }} />
                  </span>
                  <span className={cn("text-xs md:hidden", ours ? "text-foreground" : "text-ink-3")}>{who}</span>
                </span>
                <span className={cn("text-right font-mono num", ours && "font-medium")}>${Math.round(bps)}</span>
              </li>
            );
          })}
        </ul>
        <div className="border-t px-5 py-3 text-xs text-ink-3 num">
          {loading ? (
            <Skeleton className="h-3.5 w-80" />
          ) : paired ? (
            <>
              A bot polling every {paired.botPollMs / 1000} s, measured beside it: {s(paired.bot.medianMs)} median, {s(paired.bot.p90Ms)} for 9 in 10
            </>
          ) : (
            <>
              <a href={`${DOCS_URL}/docs/how-it-works/latency`} className="text-ink-2 hover:text-signal-ink">
                Measured latency
              </a>
            </>
          )}
        </div>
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
