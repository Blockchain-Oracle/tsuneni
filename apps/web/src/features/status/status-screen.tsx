"use client";
import { TapTip } from "@/components/marks/info-tip";
import { LReact } from "@/components/marks/lreact";
// Status (S06 core; S07 completes it): everything that runs the rules, read live. The Watcher and its fuel, how
// fast the loop is against a polling bot on the same swaps, Try's reserve, and every contract with its verified
// source. Conditions that say "See status" (faucet down, Watcher paused, mover refilling) land here.

import { useQueries, useQuery } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { clientFor } from "@/lib/chain";
import { ChevronRightIcon, ExternalLinkIcon } from "lucide-react";
import { LiveDot, StatusChip } from "@/components/marks/status-chip";
import { Stopwatch } from "@/components/marks/stopwatch";
import { ChainLogo, NetworkLogo, Unit } from "@/components/marks/token-pair";
import { type Address, erc20Abi, getAddress, parseAbi } from "viem";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { FaucetHelp } from "@/features/try/faucet-help";
import { useNow } from "@/hooks/use-now";
import { ago, amount as fmt, latency, shortHash, units, versusBot } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import Link from "next/link";
import { glyphOf } from "@/lib/rules";
import { actionTitle, backLine, swapLine } from "@/features/activity/activity-list";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { cn } from "@/lib/utils";
import { chainById, chainList, DOCS_URL, explorerAddress, IS_TESTNET, MODE_NAME, poolOn, testnet, WATCHER_LOW } from "@/modes/testnet";
import book from "@tsuneni/shared/addresses/testnet.json";
import mainBook from "@tsuneni/shared/addresses/mainnet.json";

type Reserve = { chainId: number; eth: string; weth: string; usdc: string; operatorEth: string | null; wallets: number; openWallets: number; perDay: number; limitedBy: "eth" | "weth" | "usdc" };

function Card({ title, line, children }: { title: string; line?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-4 rounded-lg border bg-card p-5">
      <div>
        <h2 className="font-medium">{title}</h2>
        {line && <p className="mt-0.5 text-xs text-ink-3">{line}</p>}
      </div>
      {children}
    </section>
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

function Watcher() {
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
  return (
    <Card title="The Watcher on Reactive" line="Reacts to swaps and calls your Executor back.">
      {!d && w.isError ? (
        <p className="rounded-md bg-muted px-4 py-3 text-sm text-ink-2">
          Can&apos;t read the Watcher right now (our index didn&apos;t answer).{" "}
          <button type="button" onClick={() => void w.refetch()} className="text-signal underline-offset-2 hover:underline">
            Try again
          </button>
        </p>
      ) : !d ? (
        <Skeleton className="h-16 w-full" />
      ) : (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <StatusChip tone={tone} live={d.state === "active" && !empty}>
            {d.state === "active" ? (empty ? "Waiting for fuel" : "Active") : d.state === "paused" ? "Paused · reactions stopped" : d.state === "in-debt" ? "In debt · reactions stopped" : "Status unknown"}
          </StatusChip>
          {d.balance != null && (
            <div>
              <div className="label-micro">Fuel</div>
              {/* the figure that matters first: how many reactions it still pays for (≈ 0.05 lREACT each on Lasna) */}
              <div className={cn("num-display text-xl font-medium", BigInt(d.balance) < WATCHER_LOW && "text-wait")}>≈ {Math.floor(Number(d.balance) / 5e16)} reactions left</div>
              <div className="flex items-baseline gap-1 text-xs text-ink-3 num">
                {units(d.balance, 18, 3)} <LReact />
              </div>
              {/* empty: the chip and the line on top of the page say it; low: said here */}
              {BigInt(d.balance) < WATCHER_LOW && !empty && <p className="text-xs text-wait">Low: reactions stop for everyone at zero. The team tops it up.</p>}
            </div>
          )}
          {d.debt != null && d.debt !== "0" && (
            <div>
              <div className="label-micro">Debt</div>
              <div className="flex items-baseline gap-1.5 text-down">
                <span className="num-display text-xl font-medium">{units(d.debt, 18, 3)}</span>
                <span className="text-sm">
                  <LReact />
                </span>
              </div>
            </div>
          )}
          <div>
            <div className="label-micro" title="The guardian can pause actions; withdrawals, claims and leaving always work">Executors</div>
            <div className="flex flex-wrap items-baseline gap-x-3 text-sm">
              {chainList.map((c, i) => (
                <span key={c.id} className={`inline-flex items-center gap-1 ${paused[i]?.data ? "text-down" : ""}`}>
                  <NetworkLogo chain={c} size={12} /> {c.name.replace(" Sepolia", "")} · {paused[i]?.data == null ? "…" : paused[i]!.data ? "Paused" : "Active"}
                </span>
              ))}
            </div>
          </div>
          <div>
            <TapTip className="label-micro block w-fit cursor-help text-left underline decoration-dotted underline-offset-4" tip="Our ETH that pays for callbacks no user can be charged for">
              House float
            </TapTip>
            <div className="flex flex-wrap items-baseline gap-x-3 text-sm num">
              {chainList.map((c, i) => (
                <span key={c.id} className={`inline-flex items-center gap-1 ${floats[i]?.data === 0n || (debts[i]?.data ?? 0n) > 0n ? "text-down" : ""}`}>
                  <NetworkLogo chain={c} size={12} /> {floats[i]?.data != null ? <>{units(floats[i]!.data!, 18, 4)} <Unit symbol="ETH" size={12} /></> : "…"}
                  <span className="text-xs text-ink-3">{debts[i]?.data == null ? "" : debts[i]!.data! > 0n ? <>· owes {units(debts[i]!.data!, 18, 4)} <Unit symbol="ETH" size={11} /></> : "· no debt"}</span>
                </span>
              ))}
            </div>
          </div>
          {d.copier && (
            // the Copier sends follows' copies: its own fuel, so copy traffic never spends the rules' reactions
            <div>
              <TapTip className="label-micro block w-fit cursor-help text-left underline decoration-dotted underline-offset-4" tip="Hears followed wallets and calls back each follower's copy; under its floor it stops sending copies and rules keep running">
                Copier
              </TapTip>
              <div className={cn("flex flex-wrap items-baseline gap-x-2 text-sm num", d.copier.state !== "active" && "text-wait", d.copier.state === "in-debt" && "text-down")}>
                {d.copier.state === "active" ? "Copying" : d.copier.state === "fuel-low" ? (BigInt(d.copier.balance) === 0n ? "Waiting for fuel · copies wait" : "Fuel low · copies wait") : d.copier.state === "paused" ? "Paused" : "In debt · copies stopped"}
                <span className="text-xs text-ink-3">
                  {Number(d.copier.balance) > Number(d.copier.fuelFloor) && <>≈ {Math.floor((Number(d.copier.balance) - Number(d.copier.fuelFloor)) / 7e16)} trades&apos; copies left · </>}
                  {units(d.copier.balance, 18, 3)} <LReact />
                </span>
              </div>
            </div>
          )}
          <a href={`${testnet.reactive.explorer}/address/${d.watcher}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs text-ink-2 hover:text-signal">
            <NetworkLogo size={14} />
            <span className="font-mono">{shortHash(getAddress(d.watcher))}</span> on {testnet.reactive.name} <ExternalLinkIcon className="size-3" />
          </a>
        </div>
      )}
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-2">
        {heads.data
          ? Object.values(heads.data).map((c) => {
              const lag = now ? Math.max(0, Math.round(now / 1000 - c.block.timestamp)) : 0;
              const chain = chainById(c.id);
              return (
                <li key={c.id} className="num inline-flex items-center gap-1.5">
                  <LiveDot tone={lag > 120 ? "wait" : "up"} />
                  <NetworkLogo chain={chain} size={12} />
                  {chain?.name ?? testnet.reactive.name} · block {c.block.number.toLocaleString("en-US")} · indexed {lag < 5 ? "now" : ago(c.block.timestamp * 1000, now)}
                </li>
              );
            })
          : heads.isError
            ? <li className="text-down">Can’t reach the index right now · retrying</li>
            : <li><Skeleton className="h-4 w-80" /></li>}
      </ul>
    </Card>
  );
}

/** One unit for the whole table: seconds, one decimal where the chain stamps milliseconds, "≈" where it stamps seconds. */
const secs = (ms: number, precision: string | null | undefined) => (precision === "s" ? `≈ ${(ms / 1000).toFixed(0)} s` : `${(ms / 1000).toFixed(1)} s`);

/** The pools the Watcher watches: every pool a live rule triggers on, with how many rules it checks there per swap. */
function Watched() {
  const q = useQuery({ queryKey: ["pools"], queryFn: indexer.pools, refetchInterval: 60_000 });
  const watched = (q.data?.pools ?? []).filter((p) => (p.rulesWatching ?? 0) > 0);
  return (
    <Card title="What it watches" line="The pools it subscribes to, and the rules it checks on each swap">
      {q.data ? (
        watched.length ? (
          <ul className="grid gap-y-1.5 text-sm">
            {watched.map((p) => {
              const chain = chainById(p.chainId);
              const pool = chain ? poolOn(chain, p.poolId) : undefined;
              return (
                <li key={`${p.chainId}-${p.poolId}`} className="flex items-center justify-between gap-3">
                  <Link href={chain ? `/pool/${chain.key}/${p.poolId}` : "/pools"} className="inline-flex items-center gap-1.5 hover:underline">
                    {chain && <NetworkLogo chain={chain} size={12} />} {chain?.name.replace(" Sepolia", "")} · {pool?.label ?? "pool"}
                  </Link>
                  <span className="num text-ink-2">
                    {p.rulesWatching} rule{p.rulesWatching === 1 ? "" : "s"}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-ink-2">No rule is watching a pool right now.</p>
        )
      ) : q.isError ? (
        <p className="text-sm text-ink-2">Can&apos;t reach the index right now · retrying</p>
      ) : (
        <Skeleton className="h-14 w-full" />
      )}
    </Card>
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

function Latency() {
  const q = useQuery({ queryKey: ["latency"], queryFn: indexer.latency, refetchInterval: 60_000 });
  const paired = q.data?.pairedWithBot;
  const label = (pair: string) => {
    const [route, kind] = pair.split(" · ");
    const [from, to] = (route ?? "").split("->").map((x) => chainById(Number(x))?.name.replace(" Sepolia", "") ?? x);
    return { route: `${from} → ${to}`, kind: kind === "rule-saved" ? "saved with the price already past it" : kind === "swap" ? "swap" : kind };
  };
  return (
    <Card
      title="How fast"
      line={
        <>
          Swap to action, timed by the blocks ·{" "}
          <a href={`${DOCS_URL}/docs/how-it-works/latency`} className="text-signal hover:underline">
            the method
          </a>
        </>
      }
    >
      {paired ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <p className="text-sm font-medium sm:col-span-2">
            {paired.reactive.samples} paired swaps · {IS_TESTNET ? "Base Sepolia" : "measured on Testnet (Base Sepolia), the same contracts"}
          </p>
          <div className="rounded-lg border p-4">
            <div className="label-micro">Reactive · no bot, no server</div>
            <div className="mt-2 flex items-end gap-6">
              <div>
                <div className="text-xs text-ink-3">median</div>
                <Stopwatch ms={paired.reactive.medianMs} precision="ms" legs={[true, true, true]} names={["swap", "Reactive", "callback"]} size="lg" />
              </div>
              <div>
                <div className="text-xs text-ink-3">p90</div>
                <div className="num-display text-xl font-medium">{latency(paired.reactive.p90Ms, "ms")}</div>
              </div>
            </div>
          </div>
          <div className="rounded-lg border p-4">
            <div className="label-micro">A bot polling every {paired.botPollMs / 1000} s</div>
            <div className="mt-2 flex items-end gap-6">
              <div>
                <div className="text-xs text-ink-3">median</div>
                <Stopwatch ms={paired.bot.medianMs} precision="ms" legs={[true, false, true]} names={["swap", "bot", "action"]} size="lg" />
              </div>
              <div>
                <div className="text-xs text-ink-3">p90</div>
                <div className="num-display text-xl font-medium">{latency(paired.bot.p90Ms, "ms")}</div>
              </div>
            </div>
          </div>
          <p className="text-xs text-ink-3 sm:col-span-2">
            Each swap set off one Reactive order and one bot order: {versusBot(paired.reactive, paired.bot)}.
          </p>
        </div>
      ) : q.isError ? (
        <p className="text-sm text-ink-2">Can’t reach the index right now · retrying</p>
      ) : (
        <Skeleton className="h-28 w-full" />
      )}
      {q.data && q.data.indexed.length > 0 && (
        <div>
          <ul className="flex flex-col divide-y text-sm sm:hidden">
            <li className="pb-1.5 text-[11px] uppercase tracking-wide text-ink-3">Every loop</li>
            {q.data.indexed.map((r) => (
              <li key={r.pair} className="flex flex-col gap-0.5 py-2">
                <span>
                  {label(r.pair).route} <span className="text-ink-3">· {label(r.pair).kind}</span>
                </span>
                <span className="num text-ink-2">
                  {r.samples} loops · median {secs(r.medianMs, r.precision)} · p90 {secs(r.p90Ms, r.precision)}
                </span>
                <Spread buckets={r.buckets} />
              </li>
            ))}
          </ul>
          <table className="hidden w-full text-sm sm:table">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-ink-3">
                <th className="py-1.5 pr-4 font-normal">Every loop</th>
                <th className="py-1.5 pr-4 text-right font-normal">Loops</th>
                <th className="py-1.5 pr-4 text-right font-normal">Median</th>
                <th className="py-1.5 pr-4 text-right font-normal">p90</th>
                <th className="py-1.5 text-right font-normal">0 → 5 s</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {q.data.indexed.map((r) => (
                <tr key={r.pair}>
                  <td className="py-2 pr-4">
                    <span className="whitespace-nowrap">{label(r.pair).route}</span> <span className="text-ink-3">· {label(r.pair).kind}</span>
                  </td>
                  <td className="num py-2 pr-4 text-right">{r.samples}</td>
                  <td className="num py-2 pr-4 text-right whitespace-nowrap">{secs(r.medianMs, r.precision)}</td>
                  <td className="num py-2 pr-4 text-right whitespace-nowrap">{secs(r.p90Ms, r.precision)}</td>
                  <td className="py-2 text-right">
                    <Spread buckets={r.buckets} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-ink-3">Unichain and {IS_TESTNET ? "Lasna" : "Reactive"} stamp whole seconds (≈). Each bar is half a second of loops; the last is 5 s or slower.</p>
        </div>
      )}
    </Card>
  );
}

function TryReserve() {
  const q = useQuery({
    queryKey: ["try-reserve"],
    queryFn: async () => {
      const r = await fetch("/api/try/reserve", { cache: "no-store" });
      if (!r.ok) throw new Error(`reserve ${r.status}`);
      return ((await r.json()) as { chains: Reserve[] }).chains;
    },
    refetchInterval: 60_000,
  });
  const low = q.data?.some((r) => r.openWallets < 2);
  return (
    <Card title="Try’s reserve" line="Funds test wallets with test tokens · never acts on your rules">
      {q.data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          {q.data.map((r) => {
            const chain = chainById(r.chainId)!;
            return (
              <div key={r.chainId} className="rounded-md bg-sunken p-4">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <ChainLogo chain={chain} size={14} /> {chain.name}
                </div>
                <div className="num-display mt-2 text-xl font-medium">
                  ≈ {r.openWallets} <span className="text-sm font-normal text-ink-3">test wallet{r.openWallets === 1 ? "" : "s"} left</span>
                </div>
                <div className="num mt-1 text-xs text-ink-2">
                  {r.perDay > 0
                    ? `${fmt(r.perDay, 2)} grants a day this week · ≈ ${Math.floor(r.openWallets / r.perDay)} day${Math.floor(r.openWallets / r.perDay) === 1 ? "" : "s"} at that pace`
                    : "No grants sent this week"}
                </div>
                <div className="num mt-1 text-xs text-ink-3">
                  {units(r.eth, 18, 3)} <Unit symbol="ETH" size={12} /> · {units(r.weth, 18, 3)} <Unit symbol="WETH" size={12} /> · {units(r.usdc, 6, 3)} <Unit symbol="USDC" size={12} /> · limited by {r.limitedBy.toUpperCase()}
                </div>
                {r.operatorEth != null && (
                  <div className={cn("num mt-1 text-xs", BigInt(r.operatorEth) < OPERATOR_LOW ? "text-down" : "text-ink-3")}>
                    Sending gas {units(r.operatorEth, 18, 4)} <Unit symbol="ETH" size={12} />{BigInt(r.operatorEth) < OPERATOR_LOW ? " · low: grants may fail until it's refilled" : ""}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : q.isError ? (
        <p className="text-sm text-ink-2">Our faucet’s reserve can’t be read right now.</p>
      ) : (
        <Skeleton className="h-20 w-full" />
      )}
      {low && (
        <div className="rounded-md bg-wait-soft px-3 py-2.5 text-sm">
          <p className="mb-2">Test funds are refilling · new visitors can fund a wallet themselves meanwhile:</p>
          <FaucetHelp addressQr={false} />
        </div>
      )}
    </Card>
  );
}

function Contracts() {
  const sourcify = (chainId: number, a: string) => `https://repo.sourcify.dev/${chainId}/${a}`;
  const rows: { chainId: number; name: string; address: string }[] = [
    ...chainList.flatMap((c) => [
      { chainId: c.id, name: "Executor", address: c.executor },
      ...(c.priceMover ? [{ chainId: c.id, name: "Price mover", address: c.priceMover }] : []),
      ...(c.funder ? [{ chainId: c.id, name: "Test-wallet funder", address: c.funder }] : []),
      ...(c.copyExecutor ? [{ chainId: c.id, name: "CopyExecutor", address: c.copyExecutor }] : []),
    ]),
    { chainId: testnet.reactive.id, name: "Watcher", address: testnet.reactive.watcher },
    ...(testnet.reactive.copier ? [{ chainId: testnet.reactive.id, name: "Copier", address: testnet.reactive.copier }] : []),
    ...(IS_TESTNET && (book.lasna as { demoMover?: string }).demoMover ? [{ chainId: testnet.reactive.id, name: "Demo mover", address: (book.lasna as { demoMover: string }).demoMover }] : []),
  ];
  return (
    <Card title="Contracts" line="Every contract the loop runs through, verified on Sourcify">
      <ul className="divide-y text-sm">
        {rows.map((r) => {
          const chain = chainById(r.chainId);
          return (
            <li key={`${r.chainId}-${r.name}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="flex min-w-40 items-center gap-2">
                <NetworkLogo chain={chain} size={14} />
                {r.name}
              </span>
              <a href={explorerAddress(r.chainId, r.address)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-ink-2 hover:text-signal">
                {shortHash(r.address)} <ExternalLinkIcon className="size-3" />
              </a>
              <a href={sourcify(r.chainId, r.address)} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs text-ink-2 underline decoration-dotted underline-offset-2 hover:text-foreground">
                Source <ExternalLinkIcon className="size-3" />
              </a>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** The latest reactions anyone's rules got, each opening its proof: the loop, live. */
function Recent() {
  const q = useQuery({ queryKey: ["recent"], queryFn: indexer.recent, refetchInterval: 30_000 });
  const [all, setAll] = useState(false);
  const now = useNow();
  return (
    <Card title="Latest reactions" line="Anyone's rules, newest first">
      {q.data ? (
        q.data.length ? (
          <ul className="divide-y rounded-lg border">
            {q.data.slice(0, all ? undefined : 8).map((a) => {
              const chain = chainById(a.chainId);
              const rule = a.rule ?? undefined;
              const p = a.proof;
              return (
                <li key={a.id}>
                  <Link href={`/account/${a.owner ?? testnet.demoWallet}?action=${a.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40">
                    <RuleGlyph kind={rule ? glyphOf(rule) : "keep"} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">
                        {actionTitle(a, rule)}
                        {swapLine(a, rule) ? <span className="text-ink-2"> · {swapLine(a, rule)}</span> : backLine(a, rule) ? <span className="text-ink-2"> · {backLine(a, rule)}</span> : null}
                      </span>
                      <span className="block text-xs text-ink-3 num">
                        {[chain?.name, rule?.actionPool && chain ? poolOn(chain, rule.actionPool)?.label : null, a.owner ? shortHash(a.owner) : null, a.callbackTimeMs && now ? ago(Number(a.callbackTimeMs), now) : null].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {p?.latencyMs ? <Stopwatch ms={Number(p.latencyMs)} precision={p.precision} legs={[true, true, true]} className="items-end" /> : null}
                    <ChevronRightIcon className="size-4 shrink-0 text-ink-3" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-ink-2">No reactions yet.</p>
        )
      ) : null}
      {q.data && q.data.length > 8 && !all && (
        <Button variant="ghost" size="sm" className="w-fit" onClick={() => setAll(true)}>
          Show {q.data.length - 8} more
        </Button>
      )}
      {q.data ? null : q.isError ? (
        <p className="text-sm text-ink-2">Can&apos;t reach the index right now · retrying</p>
      ) : (
        <Skeleton className="h-40 w-full" />
      )}
    </Card>
  );
}
/** Below this the key that sends Try's grants can pay for only a few more. */
const OPERATOR_LOW = 200_000_000_000_000n; // 0.0002 ETH

/** The PriceMover's reserve: Move the price swaps against it, so a move stops short ("refilling") when one side
 * runs low. Read straight from each chain. */
function MoverReserve() {
  const q = useQueries({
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
  return (
    <section id="mover" className="scroll-mt-24">
      <Card title="The price mover" line="What Move the price swaps from, on our test pools only · a move stops short when one side runs low">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          {chainList.map((c, i) => {
            const d = q[i]?.data;
            return (
              <div key={c.id} className="rounded-md bg-sunken p-4">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <ChainLogo chain={c} size={14} /> {c.name}
                </div>
                {d ? (
                  <div className="num mt-2 flex flex-col gap-0.5 text-sm">
                    {d.map(({ token, amount }) => (
                      <span key={token.address}>
                        {units(amount, token.decimals, token.stable ? 2 : 4)} <span className="text-ink-3">{token.symbol}</span>
                      </span>
                    ))}
                  </div>
                ) : q[i]?.isError ? (
                  <p className="mt-2 text-sm text-ink-2">Can&apos;t read it right now.</p>
                ) : (
                  <Skeleton className="mt-2 h-10 w-full" />
                )}
                <a href={explorerAddress(c.id, c.priceMover!)} target="_blank" rel="noreferrer" className="mt-2 inline-block font-mono text-xs text-ink-2 hover:text-signal">
                  {shortHash(c.priceMover!)}
                </a>
              </div>
            );
          })}
        </div>
      </Card>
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
  return (
    <div className="flex w-full flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Status</h1>
        <p className="mt-1 text-sm text-ink-2">What runs your rules on {MODE_NAME}, read from the chains.</p>
      </div>
      <NoFuel />
      {/* the wide column: how fast, and what just happened; beside it, what runs it and what it costs */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          <Latency />
          <Recent />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Watcher />
          <Watched />
          {/* Try's faucet and the price mover are Testnet tools */}
          {IS_TESTNET && <TryReserve />}
          {IS_TESTNET && <MoverReserve />}
          <section id="contracts" className="scroll-mt-24">
            <Contracts />
          </section>
        </div>
      </div>
    </div>
  );
}
