"use client";
// Status: is it working, and how fast. Health first (the index, the Watcher's fuel, the Executors, the loop's median),
// then How fast (the verdict against a polling bot, every route a page at a time) and one tabbed table (the latest
// reactions, the pools it watches, every contract) beside a rail with the parts (Watcher · Executors · Index) and, on
// Testnet, the test tools a chain at a time. Nothing here grows with the data: every list is a few rows a page, a
// chain at a time, so ten thousand watched pools read as well as ten. `#contracts` opens the Contracts tab and
// `#mover` lands on the test tools (conditions that say "See status" link there).

import { useInfiniteQuery, useQueries, useQuery } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { ChevronRightIcon, ExternalLinkIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { type Address, erc20Abi, getAddress, parseAbi } from "viem";
import { TapTip } from "@/components/marks/info-tip";
import { LReact } from "@/components/marks/lreact";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { LiveDot, StatusChip } from "@/components/marks/status-chip";
import { Stopwatch } from "@/components/marks/stopwatch";
import { ChainLogo, NetworkLogo, PairLogo, Unit } from "@/components/marks/token-pair";
import { DotParts } from "@/components/marks/dot-parts";
import { useHealth } from "@/components/shell/company-menu";
import { Pager, usePaged } from "@/components/ui/pager";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { actionTitle, backLine, swapLine } from "@/features/activity/activity-list";
import { FaucetHelp } from "@/features/try/faucet-help";
import { useMounted } from "@/hooks/use-mounted";
import { useNow } from "@/hooks/use-now";
import { clientFor } from "@/lib/chain";
import { ago, amount as fmt, keepUnits, latency, shortHash, units } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import { frameFor } from "@/lib/price";
import { glyphOf } from "@/lib/rules";
import { cn } from "@/lib/utils";
import { chainById, chainList, DOCS_URL, explorerAddress, IS_TESTNET, MODE_NAME, poolOn, testnet, WATCHER_LOW } from "@/modes/testnet";
import book from "@tsuneni/shared/addresses/testnet.json";
import mainBook from "@tsuneni/shared/addresses/mainnet.json";

type Reserve = { chainId: number; eth: string; weth: string; usdc: string; operatorEth: string | null; wallets: number; openWallets: number; perDay: number; limitedBy: "eth" | "weth" | "usdc" };

/** Rows a page in the main table and in How fast's routes. */
const ROWS = 6;
const ROUTES = 5;

function Card({ title, line, children, className, aside }: { title: string; line?: React.ReactNode; children: React.ReactNode; className?: string; aside?: React.ReactNode }) {
  return (
    <section aria-label={title} className={cn("flex flex-col gap-4 rounded-2xl border border-surface3 p-5", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <h2 className="text-lg leading-6">{title}</h2>
          {line && <p className="mt-0.5 text-sm text-neutral2">{line}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Small text tabs inside a card (the rail's cards). */
function MiniTabs<T extends string>({ tabs, value, onChange, label }: { tabs: { key: T; label: React.ReactNode }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-4 border-b border-surface3">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={t.key === value}
          onClick={() => onChange(t.key)}
          className={cn(
            "-mb-px flex items-center gap-1.5 border-b-2 pb-2 text-sm outline-none focus-visible:text-neutral1",
            t.key === value ? "border-neutral1 text-neutral1" : "border-transparent text-neutral2 hover:text-neutral1",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** A chain at a time: All, each action chain, and (for contracts) Reactive's. */
function ChainPick({ value, onChange, reactive = false, all = true }: { value: string; onChange: (v: string) => void; reactive?: boolean; all?: boolean }) {
  return (
    <ToggleGroup type="single" size="sm" variant="outline" spacing={0} value={value} onValueChange={(v) => v && onChange(v)} aria-label="Chain">
      {all && (
        <ToggleGroupItem value="all" className="px-2.5 text-xs">
          All
        </ToggleGroupItem>
      )}
      {chainList.map((c) => (
        <ToggleGroupItem key={c.key} value={c.key} className="gap-1.5 px-2.5 text-xs" aria-label={c.name}>
          <ChainLogo chain={c} size={12} /> {c.name.replace(" Sepolia", "")}
        </ToggleGroupItem>
      ))}
      {reactive && (
        <ToggleGroupItem value="reactive" className="gap-1.5 px-2.5 text-xs" aria-label={testnet.reactive.name}>
          <NetworkLogo size={12} /> {testnet.reactive.name}
        </ToggleGroupItem>
      )}
    </ToggleGroup>
  );
}

/** Each Executor's house float: the ETH beyond users' budgets that pays callbacks no user can be charged for. If it
 *  and a user's budget were both empty, the Executor would fall into debt at Reactive's proxy and stop. */
const debtAbi = parseAbi(["function debt(address) view returns (uint256)"]);
const PROXY: Record<number, Address> = {
  [book.baseSepolia.chainId ?? 84532]: book.baseSepolia.callbackProxy as Address,
  [book.unichainSepolia.chainId ?? 1301]: book.unichainSepolia.callbackProxy as Address,
  [mainBook.base.chainId]: mainBook.base.callbackProxy as Address,
  [mainBook.unichain.chainId]: mainBook.unichain.callbackProxy as Address,
};

/** What each Executor owes Reactive's callback proxy: any debt stops its callbacks. */
function useExecutorDebts() {
  return useQueries({
    queries: chainList.map((c) => ({
      queryKey: ["executor-debt", c.id],
      queryFn: () => clientFor(c.id).readContract({ address: PROXY[c.id]!, abi: debtAbi, functionName: "debt", args: [c.executor] }) as Promise<bigint>,
      enabled: !!PROXY[c.id],
      refetchInterval: 60_000,
    })),
  });
}

/** Each Executor's guardian pause (actions stop; withdrawals, claims and leaving always work). */
function usePaused() {
  return useQueries({
    queries: chainList.map((c) => ({
      queryKey: ["executor-paused", c.id],
      queryFn: () => clientFor(c.id).readContract({ address: c.executor, abi: executorAbi, functionName: "paused" }) as Promise<boolean>,
      refetchInterval: 60_000,
    })),
  });
}

function useFloats() {
  return useQueries({
    queries: chainList.map((c) => ({
      queryKey: ["float", c.id],
      queryFn: () => clientFor(c.id).readContract({ address: c.executor, abi: executorAbi, functionName: "float" }) as Promise<bigint>,
      refetchInterval: 60_000,
    })),
  });
}

/** One row of a rail card: a name on the left, its figure on the right. */
function Row({ name, children, tone }: { name: React.ReactNode; children: React.ReactNode; tone?: "wait" | "down" }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 text-sm">
      <span className="flex min-w-0 items-center gap-1.5 text-neutral2">{name}</span>
      <span className={cn("text-right num", tone === "down" ? "text-critical" : tone === "wait" ? "text-warning" : "text-neutral1")}>{children}</span>
    </div>
  );
}

/** The parts the loop runs through, a tab each: the Watcher (and the Copier) on Reactive, the Executors, the index. */
function Parts() {
  const [tab, setTab] = useState<"watcher" | "executors" | "index">("watcher");
  const w = useQuery({ queryKey: ["watcher"], queryFn: indexer.watcher, refetchInterval: 30_000 });
  const floats = useFloats();
  const paused = usePaused();
  const debts = useExecutorDebts();
  const heads = useQuery({ queryKey: ["indexer-status"], queryFn: indexer.status, refetchInterval: 10_000 });
  const now = useNow();
  const d = w.data;
  // an active Watcher with no fuel can't react yet (Mainnet before its first top-up): never shown as healthy
  const empty = d?.balance != null && BigInt(d.balance) === 0n;
  const tone = d?.state === "active" ? (empty ? "wait" : "up") : d?.state === "unknown" || !d ? "muted" : "down";
  const low = d?.balance != null && BigInt(d.balance) < WATCHER_LOW;
  return (
    <Card title="The parts">
      <MiniTabs
        label="Parts"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "watcher", label: <><NetworkLogo size={14} /> Watcher</> },
          {
            key: "executors",
            label: (
              <>
                <span className="flex -space-x-1">
                  {chainList.map((c) => (
                    <ChainLogo key={c.id} chain={c} size={14} />
                  ))}
                </span>
                Executors
              </>
            ),
          },
          { key: "index", label: "Index" },
        ]}
      />
      {tab === "watcher" &&
        (!d && w.isError ? (
          <p className="text-sm text-neutral2">
            Can&apos;t read the Watcher right now.{" "}
            <button type="button" onClick={() => void w.refetch()} className="text-accent1-ink underline-offset-2 hover:underline">
              Try again
            </button>
          </p>
        ) : !d ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <div className="flex flex-col divide-y divide-surface3">
            <Row name="State">
              <StatusChip tone={tone} live={d.state === "active" && !empty}>
                {d.state === "active" ? (empty ? "Waiting for fuel" : "Reacting") : d.state === "paused" ? "Paused" : d.state === "in-debt" ? "In debt" : "Unknown"}
              </StatusChip>
            </Row>
            {d.balance != null && (
              <Row name="Fuel" tone={low ? "wait" : undefined}>
                ≈ {Math.floor(Number(d.balance) / 5e16).toLocaleString("en-US")} reactions
                <span className="ml-1.5 text-xs text-neutral2">
                  {units(d.balance, 18, 3)} <LReact />
                </span>
              </Row>
            )}
            {d.debt != null && d.debt !== "0" && (
              <Row name="Debt" tone="down">
                {units(d.debt, 18, 3)} <LReact />
              </Row>
            )}
            {d.copier && (
              <Row
                name={
                  <TapTip className="cursor-help underline decoration-dotted underline-offset-4" tip="Hears copied wallets and calls back each copy; under its floor it stops sending copies and rules keep running">
                    Copier
                  </TapTip>
                }
                tone={d.copier.state === "in-debt" ? "down" : d.copier.state !== "active" ? "wait" : undefined}
              >
                {d.copier.state === "active" ? "Copying" : d.copier.state === "fuel-low" ? "Fuel low · copies wait" : d.copier.state === "paused" ? "Paused" : "In debt"}
                <span className="ml-1.5 text-xs text-neutral2">
                  {units(d.copier.balance, 18, 3)} <LReact />
                </span>
              </Row>
            )}
            <Row name={<><NetworkLogo size={14} /> {testnet.reactive.name}</>}>
              <a href={`${testnet.reactive.explorer}/address/${d.watcher}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-neutral2 hover:text-neutral1">
                {shortHash(getAddress(d.watcher))} <ExternalLinkIcon className="size-3" />
              </a>
            </Row>
            {low && !empty && <p className="pt-2 text-xs text-warning">Low: reactions stop for everyone at zero. The team tops it up.</p>}
          </div>
        ))}
      {tab === "executors" && (
        <div className="flex flex-col divide-y divide-surface3">
          {chainList.map((c, i) => {
            const p = paused[i]?.data;
            const f = floats[i]?.data;
            const debt = debts[i]?.data;
            return (
              <div key={c.id} className="flex flex-col py-2.5 text-sm">
                <span className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5">
                    <ChainLogo chain={c} size={14} /> {c.name}
                  </span>
                  <span className={cn(p ? "text-critical" : "text-neutral1")}>{p == null ? "…" : p ? "Paused" : "Acting"}</span>
                </span>
                <span className="mt-1 flex items-baseline justify-between gap-3 text-xs text-neutral2 num">
                  <TapTip className="cursor-help underline decoration-dotted underline-offset-4" tip="Our ETH that pays for callbacks no user can be charged for">
                    House float
                  </TapTip>
                  <span className={cn((f === 0n || (debt ?? 0n) > 0n) && "text-critical")}>
                    {f != null ? (
                      <>
                        {units(f, 18, 4)} <Unit symbol="ETH" size={11} />
                      </>
                    ) : (
                      "…"
                    )}
                    {debt != null && (debt > 0n ? <> · owes {units(debt, 18, 4)}</> : " · no debt")}
                  </span>
                </span>
              </div>
            );
          })}
          <p className="pt-2 text-xs text-neutral2">A guardian can pause actions; withdrawals, claims and leaving always work.</p>
        </div>
      )}
      {tab === "index" && (
        <div className="flex flex-col divide-y divide-surface3">
          {heads.data ? (
            Object.values(heads.data).map((c) => {
              const lag = now ? Math.max(0, Math.round(now / 1000 - c.block.timestamp)) : 0;
              const chain = chainById(c.id);
              return (
                <Row
                  key={c.id}
                  name={
                    <>
                      <LiveDot tone={lag > 120 ? "wait" : "up"} /> <NetworkLogo chain={chain} size={14} /> {chain?.name ?? testnet.reactive.name}
                    </>
                  }
                  tone={lag > 120 ? "wait" : undefined}
                >
                  {c.block.number.toLocaleString("en-US")}
                  <span className="ml-1.5 text-xs text-neutral2">{lag < 5 ? "now" : ago(c.block.timestamp * 1000, now)}</span>
                </Row>
              );
            })
          ) : heads.isError ? (
            <p className="py-2 text-sm text-critical">Can&apos;t reach the index right now · retrying</p>
          ) : (
            <Skeleton className="h-24 w-full" />
          )}
        </div>
      )}
    </Card>
  );
}

/** One unit for the whole table: seconds, one decimal where the chain stamps milliseconds, "≈" where it stamps seconds (its tip says why). */
function Secs({ ms, precision }: { ms: number; precision: string | null | undefined }) {
  if (precision !== "s") return <>{(ms / 1000).toFixed(1)}&nbsp;s</>;
  return (
    <>
      <TapTip label="To the nearest second" className="cursor-help underline decoration-dotted underline-offset-4" tip={`Unichain and ${IS_TESTNET ? "Lasna" : "Reactive"} stamp whole seconds, so this route reads to the nearest second`}>
        ≈
      </TapTip>
      &nbsp;{(ms / 1000).toFixed(0)}&nbsp;s
    </>
  );
}

/** One path's loops per half second, 0–5 s (the last bar is 5 s and slower): where its median and p90 come from. */
function Spread({ buckets }: { buckets?: number[] }) {
  if (!buckets?.some((n) => n > 0)) return null;
  const top = Math.max(...buckets);
  const span = (i: number) => (i === 10 ? "5 s or more" : `${(i / 2).toFixed(1)}–${((i + 1) / 2).toFixed(1)} s`);
  return (
    <span className="inline-flex h-5 items-end gap-px" role="img" aria-label={buckets.map((n, i) => (n ? `${span(i)}: ${n}` : "")).filter(Boolean).join(", ")}>
      {buckets.map((n, i) => (
        <span key={i} title={`${span(i)} · ${n} loop${n === 1 ? "" : "s"}`} className={cn("w-1.5 rounded-[1px]", n ? "bg-signal" : "bg-border")} style={{ height: n ? `${Math.max(12, (n / top) * 100)}%` : "2px" }} />
      ))}
    </span>
  );
}

/** "0.2 s behind it at the median" / "0.4 s ahead at 9 in 10" */
const gap = (d: number, where: string) => (Math.abs(d) < 50 ? `level ${where}` : `${(Math.abs(d) / 1000).toFixed(1)} s ${d > 0 ? "behind" : "ahead"} ${where}`);

function Latency() {
  const q = useQuery({ queryKey: ["latency"], queryFn: indexer.latency, refetchInterval: 60_000 });
  const paired = q.data?.pairedWithBot;
  const routes = q.data?.indexed ?? [];
  const page = usePaged(routes, ROUTES);
  const label = (pair: string) => {
    const [route, kind] = pair.split(" · ");
    // each end with its chain's logo, so a route reads at a glance
    const [from, to] = (route ?? "").split("->").map((x) => {
      const c = chainById(Number(x));
      return c ? (
        <span className="inline-flex items-center gap-1.5">
          <ChainLogo chain={c} size={14} />
          {c.name.replace(" Sepolia", "")}
        </span>
      ) : (
        x
      );
    });
    return {
      // the arrow stays with its start, so a narrow phone breaks the route after it
      route: (
        <>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            {from} <span className="text-neutral3">→</span>
          </span>
          {to}
        </>
      ),
      kind: kind === "rule-saved" ? "saved past its price" : kind === "swap" ? "swap" : kind,
    };
  };
  const th = "py-1.5 pr-4 text-right font-normal whitespace-nowrap";
  return (
    <Card
      title="How fast"
      line={
        <DotParts
          parts={["Swap to action, timed by the blocks", "the method"]}
          render={(p) =>
            p === "the method" ? (
              <a href={`${DOCS_URL}/docs/how-it-works/latency`} className="text-accent1-ink hover:underline">
                the method
              </a>
            ) : (
              p
            )
          }
        />
      }
    >
      {paired ? (
        <div className="flex flex-col gap-3">
          {/* the verdict first, in words: what the two medians mean together */}
          <p className="text-xl leading-7">
            A bot&apos;s speed, with no server to run.{" "}
            <span className="text-neutral2">
              {gap(paired.reactive.medianMs - paired.bot.medianMs, "at the median")}, {gap(paired.reactive.p90Ms - paired.bot.p90Ms, "at 9\u00a0in\u00a010")}.
            </span>
          </p>
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm sm:min-w-[460px]">
              <thead>
                <tr className="text-left text-neutral2">
                  <th className="py-1.5 pr-4 font-normal">
                    <TapTip className="cursor-help text-left underline decoration-dotted underline-offset-4" tip="Each swap set off one Reactive order and one bot order, on the same contracts">
                      Same {paired.reactive.samples} swaps on {IS_TESTNET ? "Base\u00a0Sepolia" : "Testnet (Base\u00a0Sepolia)"}
                    </TapTip>
                  </th>
                  <th className={th}>Median</th>
                  <th className={cn(th, "max-sm:pr-0")}>
                    9 in 10<span className="max-sm:hidden"> within</span>
                  </th>
                  <th className="py-1.5 text-right font-normal max-sm:hidden">Runs on</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface3">
                <tr>
                  <td className="py-2.5 pr-4">Tsuneni</td>
                  <td className="py-2.5 pr-4 text-right">
                    <Stopwatch ms={paired.reactive.medianMs} precision="ms" legs={[true, true, true]} names={["swap", "Reactive", "callback"]} className="items-end" />
                  </td>
                  <td className="num py-2.5 pr-4 text-right max-sm:pr-0">{latency(paired.reactive.p90Ms, "ms")}</td>
                  <td className="py-2.5 text-right text-neutral2 max-sm:hidden">Reactive Network</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-neutral2">A bot checking every {paired.botPollMs / 1000}&nbsp;s</td>
                  <td className="py-2.5 pr-4 text-right">
                    <Stopwatch ms={paired.bot.medianMs} precision="ms" legs={[true, false, true]} names={["swap", "bot", "action"]} className="items-end" />
                  </td>
                  <td className="num py-2.5 pr-4 text-right max-sm:pr-0">{latency(paired.bot.p90Ms, "ms")}</td>
                  <td className="py-2.5 text-right text-neutral2 max-sm:hidden">a server kept on</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      ) : q.isError ? (
        <p className="text-sm text-neutral2">Can’t reach the index right now · retrying</p>
      ) : (
        <Skeleton className="h-28 w-full" />
      )}
      {routes.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-surface3 pt-3">
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm sm:min-w-[520px]">
              <thead>
                <tr className="text-left text-neutral2">
                  <th className="py-1.5 pr-4 font-normal">Every route</th>
                  <th className={cn(th, "max-sm:hidden")}>Loops</th>
                  <th className={th}>Median</th>
                  <th className={th}>9 in 10</th>
                  <th className="py-1.5 text-right font-normal max-sm:hidden">
                    <TapTip className="cursor-help underline decoration-dotted underline-offset-4" tip="Each bar is half a second of loops; the last one is 5 s or more">
                      0 → 5 s
                    </TapTip>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface3">
                {page.rows.map((r) => (
                  <tr key={r.pair}>
                    <td className="py-2 pr-4">
                      {/* on a phone the kind sits under the route, so the figures keep their columns */}
                      <span className="flex flex-wrap items-center gap-x-1.5">
                        <span className="flex flex-wrap items-center gap-x-1.5 sm:flex-nowrap sm:whitespace-nowrap">{label(r.pair).route}</span>
                        <span className="whitespace-nowrap text-neutral2 max-sm:hidden">· {label(r.pair).kind}</span>
                        <DotParts className="basis-full text-neutral2 sm:hidden" parts={[label(r.pair).kind, `${r.samples}\u00a0${r.samples === 1 ? "loop" : "loops"}`]} />
                      </span>
                    </td>
                    <td className="num py-2 pr-4 text-right max-sm:hidden">{r.samples}</td>
                    <td className="num py-2 pr-4 text-right whitespace-nowrap">
                      <Secs ms={r.medianMs} precision={r.precision} />
                    </td>
                    <td className="num py-2 pr-4 text-right whitespace-nowrap max-sm:pr-0">
                      <Secs ms={r.p90Ms} precision={r.precision} />
                    </td>
                    <td className="py-2 text-right max-sm:hidden">
                      <Spread buckets={r.buckets} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end">
            <Pager p={page} noun="routes" />
          </div>
        </div>
      )}
    </Card>
  );
}

type Tab = "reactions" | "watching" | "contracts";

/** The latest reactions, the pools it watches and every contract: one table, a chain and a page at a time. */
function Tables() {
  const [tab, setTab] = useState<Tab>("reactions");
  const [net, setNet] = useState("all");
  // a link to #contracts opens that tab (Settings links there)
  useEffect(() => {
    const sync = () => {
      if (window.location.hash === "#contracts") setTab("contracts");
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const chain = chainList.find((c) => c.key === net);
  // Reactive's own contracts only on Contracts: elsewhere that pick reads as All
  const pick = tab !== "contracts" && net === "reactive" ? "all" : net;

  const pools = useQuery({ queryKey: ["pools"], queryFn: indexer.pools, refetchInterval: 60_000 });
  const watched = (pools.data?.pools ?? [])
    .filter((p) => (p.rulesWatching ?? 0) > 0 && (pick === "all" || p.chainId === chain?.id))
    .sort((a, b) => (b.rulesWatching ?? 0) - (a.rulesWatching ?? 0));
  const ruleCount = watched.reduce((n, p) => n + (p.rulesWatching ?? 0), 0);

  const tabs: { key: Tab; label: React.ReactNode }[] = [
    // a phone's row keeps all three on one line
    {
      key: "reactions",
      label: (
        <>
          <span className="below-451:hidden">Latest reactions</span>
          <span className="from-451:hidden">Reactions</span>
        </>
      ),
    },
    { key: "watching", label: "What it watches" },
    { key: "contracts", label: "Contracts" },
  ];
  return (
    <section id="contracts" className="flex scroll-mt-24 flex-col gap-4" aria-label="Reactions, watched pools and contracts">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div role="tablist" className="flex gap-x-4 whitespace-nowrap">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={t.key === tab}
              onClick={() => setTab(t.key)}
              className={cn("text-xl leading-7 outline-none focus-visible:underline below-451:text-base", t.key === tab ? "text-neutral1" : "text-neutral2 hover:text-neutral1")}
            >
              {t.label}
            </button>
          ))}
        </div>
        <ChainPick value={pick} onChange={setNet} reactive={tab === "contracts"} />
      </div>
      {tab === "reactions" && <Reactions chainId={pick === "all" ? undefined : chain?.id} />}
      {tab === "watching" && <Watching rows={watched} rules={ruleCount} loading={pools.isPending} error={pools.isError && !pools.data} resetOn={pick} />}
      {tab === "contracts" && <Contracts net={pick} />}
    </section>
  );
}

/** Every reaction anyone's rules got, newest first, each opening its proof; six a page, older ones load as you page. */
function Reactions({ chainId }: { chainId?: number }) {
  const now = useNow();
  const q = useInfiniteQuery({
    queryKey: ["status-activity", chainId ?? 0],
    queryFn: ({ pageParam }) => indexer.activity({ chainId, before: pageParam, limit: 30 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
    refetchInterval: 15_000,
  });
  const rows = q.data?.pages.flatMap((p) => p.rows) ?? [];
  const page = usePaged(rows, ROWS, { more: { has: q.hasNextPage, loading: q.isFetchingNextPage, next: q.fetchNextPage } });
  if (q.isPending) return <Skeleton className="h-80 w-full rounded-2xl" />;
  if (q.isError && !q.data) return <p className="rounded-2xl border border-surface3 px-5 py-8 text-center text-sm text-neutral2">Can&apos;t reach the index right now · retrying</p>;
  if (!rows.length)
    return <p className="rounded-2xl border border-dashed border-surface3 px-5 py-10 text-center text-sm text-neutral2">No rule has acted on {MODE_NAME} {chainId ? `on ${chainById(chainId)?.name}` : ""} yet. The first reaction shows here about a second after its swap.</p>;
  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y divide-surface3 rounded-2xl border border-surface3">
        {page.rows.map((a) => {
          const chain = chainById(a.chainId);
          const rule = a.rule ?? undefined;
          const p = a.proof;
          const line = swapLine(a, rule) || backLine(a, rule);
          const pool = chain && rule?.actionPool ? poolOn(chain, rule.actionPool) : undefined;
          const frame = chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
          return (
            <li key={a.id} className={cn(now && a.callbackTimeMs && now - Number(a.callbackTimeMs) < 60_000 && "row-arrive")}>
              <Link href={`/portfolio/${a.owner ?? testnet.demoWallet}?action=${a.id}`} className="flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-surface2">
                {frame && chain ? <PairLogo base={frame.base} quote={frame.quote} chain={chain} size={32} /> : <NetworkLogo chain={chain} size={20} />}
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5 text-sm">
                    <RuleGlyph kind={rule ? glyphOf(rule) : "keep"} />
                    <span className="min-w-0 truncate max-sm:hidden">
                      {actionTitle(a, rule)}
                      {line ? <span className="text-neutral2"> · {line}</span> : null}
                    </span>
                    {/* a phone wraps between the title's parts, never inside one */}
                    <DotParts className="min-w-0 flex-1 sm:hidden" parts={actionTitle(a, rule).split(" · ").map(keepUnits)} />
                  </span>
                  {/* on a phone the amount gets its own line, so it's never cut mid-figure */}
                  {line ? <span className="block text-xs text-neutral1 num sm:hidden">{keepUnits(line)}</span> : null}
                  {(() => {
                    const meta = [chain?.name, rule?.actionPool && chain ? poolOn(chain, rule.actionPool)?.label : null, a.owner ? shortHash(a.owner) : null, a.callbackTimeMs && now ? ago(Number(a.callbackTimeMs), now) : null].filter((x): x is string => !!x);
                    return (
                      <>
                        <span className="block truncate text-xs text-neutral2 num max-sm:hidden">{meta.join(" · ")}</span>
                        <DotParts className="text-xs text-neutral2 num sm:hidden" parts={meta.map(keepUnits)} render={(p) => <span className="whitespace-nowrap">{p}</span>} />
                      </>
                    );
                  })()}
                </span>
                {p?.latencyMs ? <Stopwatch ms={Number(p.latencyMs)} precision={p.precision} legs={[true, true, true]} className="items-end" /> : null}
                <ChevronRightIcon className="size-4 shrink-0 text-neutral3" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/explore/activity" className="inline-flex items-center gap-1 text-sm text-accent1-ink hover:underline">
          Every action, with its three transactions <ChevronRightIcon className="size-4" />
        </Link>
        <Pager p={page} />
      </div>
    </div>
  );
}

type Pool = NonNullable<Awaited<ReturnType<typeof indexer.pools>>>["pools"][number];

/** The pools a live rule triggers on, busiest first, with how many rules each swap there checks. */
function Watching({ rows, rules, loading, error, resetOn }: { rows: Pool[]; rules: number; loading: boolean; error: boolean; resetOn: string }) {
  const page = usePaged(rows, ROWS, { resetOn });
  if (loading) return <Skeleton className="h-64 w-full rounded-2xl" />;
  if (error) return <p className="rounded-2xl border border-surface3 px-5 py-8 text-center text-sm text-neutral2">Can&apos;t reach the index right now · retrying</p>;
  if (!rows.length) return <p className="rounded-2xl border border-dashed border-surface3 px-5 py-10 text-center text-sm text-neutral2">No rule is watching a pool here right now.</p>;
  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y divide-surface3 rounded-2xl border border-surface3">
        {page.rows.map((p) => {
          const chain = chainById(p.chainId);
          const pool = chain ? poolOn(chain, p.poolId) : undefined;
          const frame = chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
          return (
            <li key={`${p.chainId}-${p.poolId}`}>
              <Link href={chain ? `/explore/pools/${chain.key}/${p.poolId}` : "/explore/pools"} className="flex h-14 items-center justify-between gap-3 px-4 text-sm hover:bg-surface2">
                <span className="flex min-w-0 items-center gap-2.5">
                  {frame && chain ? <PairLogo base={frame.base} quote={frame.quote} chain={chain} size={28} /> : chain && <ChainLogo chain={chain} size={16} />}
                  <span className="truncate">{pool?.label ?? shortHash(p.poolId)}</span>
                  <span className="text-neutral2">· {chain?.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 text-neutral2 num">
                  <span className="text-neutral1">{p.rulesWatching}</span> rule{p.rulesWatching === 1 ? "" : "s"} checked each swap
                  <ChevronRightIcon className="size-4 text-neutral3" aria-hidden />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-neutral2 num">
          {rows.length} pool{rows.length === 1 ? "" : "s"} · {rules} rule{rules === 1 ? "" : "s"} watching
        </span>
        <Pager p={page} noun="pools" />
      </div>
    </div>
  );
}

function Contracts({ net }: { net: string }) {
  const sourcify = (chainId: number, a: string) => `https://repo.sourcify.dev/${chainId}/${a}`;
  const all: { chainId: number; name: string; address: string }[] = [
    ...chainList.flatMap((c) => [
      { chainId: c.id, name: "Executor", address: c.executor },
      ...(c.copyExecutor ? [{ chainId: c.id, name: "CopyExecutor", address: c.copyExecutor }] : []),
      ...(c.priceMover ? [{ chainId: c.id, name: "Price mover", address: c.priceMover }] : []),
      ...(c.funder ? [{ chainId: c.id, name: "Test-wallet funder", address: c.funder }] : []),
    ]),
    { chainId: testnet.reactive.id, name: "Watcher", address: testnet.reactive.watcher },
    ...(testnet.reactive.copier ? [{ chainId: testnet.reactive.id, name: "Copier", address: testnet.reactive.copier }] : []),
    ...(IS_TESTNET && (book.lasna as { demoMover?: string }).demoMover ? [{ chainId: testnet.reactive.id, name: "Demo mover", address: (book.lasna as { demoMover: string }).demoMover }] : []),
  ];
  const id = net === "reactive" ? testnet.reactive.id : chainList.find((c) => c.key === net)?.id;
  const rows = net === "all" ? all : all.filter((r) => r.chainId === id);
  const page = usePaged(rows, ROWS, { resetOn: net });
  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y divide-surface3 rounded-2xl border border-surface3">
        {page.rows.map((r) => {
          const chain = chainById(r.chainId);
          return (
            <li key={`${r.chainId}-${r.name}`} className="flex h-14 items-center gap-3 px-4 text-sm">
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <NetworkLogo chain={chain} size={16} />
                {r.name}
                <span className="truncate text-neutral2">· {chain?.name ?? testnet.reactive.name}</span>
              </span>
              <a href={explorerAddress(r.chainId, r.address)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-neutral2 hover:text-neutral1">
                {shortHash(r.address)} <ExternalLinkIcon className="size-3" />
              </a>
              <a href={sourcify(r.chainId, r.address)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-neutral2 hover:text-neutral1">
                Source <ExternalLinkIcon className="size-3" />
              </a>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-neutral2">Every contract the loop runs through, verified on Sourcify</span>
        <Pager p={page} noun="contracts" />
      </div>
    </div>
  );
}

/** Below this the key that sends Try's grants can pay for only a few more. */
const OPERATOR_LOW = 200_000_000_000_000n; // 0.0002 ETH

/** Testnet's two tools, a chain at a time: how many more test wallets the faucet can fund (and what it holds), and
 *  what Move the price swaps from (a move stops short when one side runs low). Neither acts on rules. */
function TestTools() {
  const [net, setNet] = useState<string>(chainList[0]!.key);
  const reserve = useQuery({
    queryKey: ["try-reserve"],
    queryFn: async () => {
      const r = await fetch("/api/try/reserve", { cache: "no-store" });
      if (!r.ok) throw new Error(`reserve ${r.status}`);
      return ((await r.json()) as { chains: Reserve[] }).chains;
    },
    refetchInterval: 60_000,
  });
  const mover = useQueries({
    queries: chainList.map((c) => ({
      queryKey: ["mover-reserve", c.id],
      queryFn: async () => {
        const client = clientFor(c.id);
        const bal = (t: Address) => client.readContract({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [c.priceMover!] }) as Promise<bigint>;
        return Promise.all(c.tokens.map(async (t) => ({ token: t, amount: await bal(t.address) })));
      },
      refetchInterval: 60_000,
    })),
  });
  const i = Math.max(0, chainList.findIndex((c) => c.key === net));
  const c = chainList[i]!;
  const r = reserve.data?.find((x) => x.chainId === c.id);
  const m = mover[i]?.data;
  const low = r ? r.openWallets < 2 : false;
  return (
    <section id="mover" className="scroll-mt-24">
      <Card title="Test tools">
        <ChainPick value={net} onChange={setNet} all={false} />
        <div className="flex flex-col divide-y divide-surface3">
          <Row name="Test wallets it can still fund" tone={low ? "wait" : undefined}>
            {r ? `≈ ${r.openWallets}` : reserve.isError ? "Can't read it" : <Skeleton className="h-4 w-10" />}
          </Row>
          {r && (
            <Row name="Sent this week">
              {r.perDay > 0 ? `${fmt(r.perDay, 2)} a day` : "none"}
            </Row>
          )}
          {r && (
            <Row name="Faucet holds" tone={r.operatorEth != null && BigInt(r.operatorEth) < OPERATOR_LOW ? "down" : undefined}>
              <span className="flex flex-col items-end">
                <span>{units(r.eth, 18, 3)} ETH</span>
                <span className="text-xs text-neutral2">
                  {units(r.weth, 18, 4)} WETH · {units(r.usdc, 6, 2)} USDC
                </span>
              </span>
            </Row>
          )}
          <Row name="Price mover holds">
            {m ? (
              <a href={explorerAddress(c.id, c.priceMover!)} target="_blank" rel="noreferrer" className="flex flex-col items-end hover:text-neutral2">
                {m.map(({ token, amount }) => (
                  <span key={token.address}>
                    {units(amount, token.decimals, token.stable ? 2 : 4)} {token.symbol}
                  </span>
                ))}
              </a>
            ) : mover[i]?.isError ? (
              "Can't read it"
            ) : (
              <Skeleton className="h-4 w-20" />
            )}
          </Row>
        </div>
        {low && r && (
          <div className="flex flex-col gap-2 rounded-xl bg-surface2 p-3 text-sm">
            <span>
              Refilling: short of {r.limitedBy.toUpperCase()}. Meanwhile a wallet can be funded from:
            </span>
            <FaucetHelp addressQr={false} />
          </div>
        )}
      </Card>
    </section>
  );
}

/**
 * Health and speed first, as figures in Explore's strip: is the index in step with the chains, does the Watcher have
 * fuel, are the Executors clear of debt and pause, and how fast the loop runs (median and p90 over every loop;
 * the bot run it was timed against is How fast). The cards below say why when a figure is off.
 */
function HealthStrip() {
  const health = useHealth();
  const w = useQuery({ queryKey: ["watcher"], queryFn: indexer.watcher, refetchInterval: 30_000 });
  const heads = useQuery({ queryKey: ["indexer-status"], queryFn: indexer.status, refetchInterval: 10_000 });
  const act = useQuery({ queryKey: ["activity-head"], queryFn: () => indexer.activity({ limit: 1 }), refetchInterval: 15_000, staleTime: 10_000 });
  const paused = usePaused();
  const debts = useExecutorDebts();
  const now = useNow();
  const d = w.data;
  const lag = heads.data && now ? Math.max(0, ...Object.values(heads.data).map((c) => Math.round(now / 1000 - c.block.timestamp))) : null;
  const fuel = d?.balance != null ? BigInt(d.balance) : null;
  const stopped = paused.filter((q) => q.data === true).length;
  const owing = debts.filter((q) => (q.data ?? 0n) > 0n).length;
  const execRead = paused.every((q) => q.data != null);
  const stats = act.data?.stats;
  const items: { key: string; label: React.ReactNode; value: React.ReactNode; sub: React.ReactNode; tone?: "wait" | "down" }[] = [
    {
      key: "index",
      label: "Index",
      value: lag == null ? "—" : lag <= 60 ? "In step" : `${lag < 3600 ? `${Math.round(lag / 60)} min` : `${Math.round(lag / 3600)} h`} behind`,
      sub: lag == null ? (heads.isError ? "not answering" : "reading…") : `${lag} s from the newest block`,
      tone: heads.isError ? "down" : lag != null && lag > 120 ? "wait" : undefined,
    },
    {
      key: "watcher",
      label: (
        <>
          <NetworkLogo size={12} /> Watcher
        </>
      ),
      value: !d ? "—" : d.state === "active" ? (fuel === 0n ? "No fuel" : "Reacting") : d.state === "paused" ? "Paused" : d.state === "in-debt" ? "In debt" : "Unknown",
      sub: fuel != null ? `≈ ${Math.floor(Number(fuel) / 5e16).toLocaleString("en-US")} reactions of fuel left` : w.isError ? "not answering" : "reading…",
      tone: d && d.state !== "active" ? "down" : fuel != null && fuel < WATCHER_LOW ? "wait" : undefined,
    },
    {
      key: "executors",
      label: (
        <>
          <span className="flex -space-x-1">
            {chainList.map((c) => (
              <ChainLogo key={c.id} chain={c} size={12} />
            ))}
          </span>
          Executors
        </>
      ),
      value: !execRead ? "—" : stopped ? `${stopped} paused` : owing ? `${owing} in debt` : "Clear",
      sub: stopped || owing ? "their actions wait · see Executors under The parts" : "no pause, no debt",
      tone: stopped || owing ? "down" : undefined,
    },
    {
      key: "median",
      label: "Median, every loop",
      value: stats?.medianMs != null ? latency(stats.medianMs, "ms") : "—",
      sub: stats?.p90Ms != null ? `9 in 10 within ${latency(stats.p90Ms, "ms")}` : stats ? "no loop yet" : "reading…",
    },
  ];
  return (
    <section aria-label="Health and speed" className="flex flex-col gap-5">
      <p className="flex items-center gap-2.5 text-lg">
        <LiveDot tone={health.tone} className="size-2.5" />
        {health.text}
        <span className="text-sm text-neutral2">· {MODE_NAME}</span>
      </p>
      <div className="grid grid-cols-2 gap-y-5 md:grid-cols-3 lg:flex">
        {items.map((s, i) => (
          <div key={s.key} className={cn("flex min-w-0 flex-1 flex-col gap-1 pr-4", i > 0 && "lg:border-l lg:border-surface3 lg:pl-6")}>
            <span className="flex items-center gap-1.5 text-xs text-neutral2">{s.label}</span>
            <span className={cn("truncate text-lg leading-6 num", s.tone === "down" ? "text-critical" : s.tone === "wait" ? "text-warning" : "text-neutral1")}>{s.value}</span>
            <span className="text-xs text-neutral2">{s.sub}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The one fact that outranks the rest, on top at every width: a Watcher with no fuel acts on no rule (Mainnet
 *  before its first top-up). Low fuel stays in the Watcher's card. */
function NoFuel() {
  const w = useQuery({ queryKey: ["watcher"], queryFn: indexer.watcher, refetchInterval: 30_000 });
  if (w.data?.balance == null || BigInt(w.data.balance) !== 0n) return null;
  return (
    <p className="flex items-center gap-2 rounded-md border border-wait/30 bg-wait-soft px-4 py-3 text-sm">
      <LiveDot tone="wait" />
      The Watcher has no fuel yet: no rule can act, and no copy is sent, until the team funds it.
    </p>
  );
}

export function StatusScreen() {
  // the header's queries can land before this page hydrates: until it has, draw what the server drew (no data yet)
  const mounted = useMounted();
  return (
    <div className="flex w-full flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Status</h1>
        <p className="mt-1 text-sm text-neutral2">What runs your rules on {MODE_NAME}, read live from the chains.</p>
      </div>
      {mounted ? <Body /> : <Skeleton className="h-[640px] w-full rounded-2xl" />}
    </div>
  );
}

function Body() {
  return (
    <>
      <NoFuel />
      <HealthStrip />
      {/* the main column reads top to bottom (speed, then what happened); the rail holds the parts, each a tab */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-10">
        <div className="flex min-w-0 flex-col gap-10">
          <Latency />
          <Tables />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Parts />
          {IS_TESTNET && <TestTools />}
        </div>
      </div>
    </>
  );
}
