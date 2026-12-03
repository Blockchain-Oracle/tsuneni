"use client";
// Status (S06 core; S07 completes it): everything that runs the rules, read live. The Watcher and its fuel, how
// fast the loop is against a polling bot on the same swaps, Try's reserve, and every contract with its verified
// source. Conditions that say "See status" (faucet down, Watcher paused, mover refilling) land here.

import { useQuery } from "@tanstack/react-query";
import { ExternalLinkIcon } from "lucide-react";
import { LiveDot, StatusChip } from "@/components/marks/status-chip";
import { Stopwatch } from "@/components/marks/stopwatch";
import { ChainLogo } from "@/components/marks/token-pair";
import { Skeleton } from "@/components/ui/skeleton";
import { FaucetHelp } from "@/features/try/faucet-help";
import { useNow } from "@/hooks/use-now";
import { latency, shortHash, units } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import { chainById, chainList, explorerAddress, testnet } from "@/modes/testnet";
import book from "@tsuneni/shared/addresses/testnet.json";

type Reserve = { chainId: number; eth: string; weth: string; usdc: string; wallets: number; openWallets: number; limitedBy: "eth" | "weth" | "usdc" };

function Card({ title, line, children }: { title: string; line?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <div>
        <h2 className="font-medium">{title}</h2>
        {line && <p className="mt-0.5 text-sm text-ink-2">{line}</p>}
      </div>
      {children}
    </section>
  );
}

function Watcher() {
  const w = useQuery({ queryKey: ["watcher"], queryFn: indexer.watcher, refetchInterval: 30_000 });
  const heads = useQuery({ queryKey: ["indexer-status"], queryFn: indexer.status, refetchInterval: 10_000 });
  const now = useNow();
  const d = w.data;
  const tone = d?.state === "active" ? "up" : d?.state === "unknown" || !d ? "muted" : "down";
  return (
    <Card title="The Watcher on Reactive" line="It reacts to swaps on the pools your rules watch and calls your Executor back. Each reaction is paid from its own balance.">
      {!d ? (
        <Skeleton className="h-16 w-full" />
      ) : (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <StatusChip tone={tone} live={d.state === "active"}>
            {d.state === "active" ? "Active" : d.state === "paused" ? "Paused · reactions stopped" : d.state === "in-debt" ? "In debt · reactions stopped" : "Status unknown"}
          </StatusChip>
          {d.balance != null && (
            <div>
              <div className="label-micro">Fuel</div>
              <div className="num-display text-xl font-medium">
                {units(d.balance, 18, 3)} <span className="text-sm font-normal text-ink-3">lREACT</span>
              </div>
            </div>
          )}
          {d.debt != null && d.debt !== "0" && (
            <div>
              <div className="label-micro">Debt</div>
              <div className="num-display text-xl font-medium text-down">{units(d.debt, 18, 3)} lREACT</div>
            </div>
          )}
          <a href={`${testnet.reactive.explorer}/address/${d.watcher}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-signal hover:underline">
            {shortHash(d.watcher)} <ExternalLinkIcon className="size-3" />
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
                  {chain ? <ChainLogo chain={chain} size={12} /> : null}
                  {chain?.name ?? testnet.reactive.name} · block {c.block.number.toLocaleString("en-US")} · indexed {lag < 5 ? "now" : `${lag} s ago`}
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

function Latency() {
  const q = useQuery({ queryKey: ["latency"], queryFn: indexer.latency, refetchInterval: 60_000 });
  const paired = q.data?.pairedWithBot;
  const label = (pair: string) => {
    const [route, kind] = pair.split(" · ");
    const [from, to] = (route ?? "").split("->").map((x) => chainById(Number(x))?.name.replace(" Sepolia", "") ?? x);
    return `${from} → ${to} · ${kind === "rule-saved" ? "a rule saved already past its trigger" : kind === "swap" ? "a swap" : kind}`;
  };
  return (
    <Card title="How fast" line="From the swap that crosses a trigger to the action, measured from the blocks themselves.">
      {paired ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border p-4">
            <div className="label-micro">Reactive · no bot, no server</div>
            <div className="mt-2 flex items-end gap-6">
              <div>
                <div className="text-xs text-ink-3">median</div>
                <Stopwatch ms={paired.reactive.medianMs} precision="ms" legs={[true, true, true]} size="lg" />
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
                <Stopwatch ms={paired.bot.medianMs} precision="ms" legs={[true, false, true]} names={["origin", "bot", "action"]} size="lg" />
              </div>
              <div>
                <div className="text-xs text-ink-3">p90</div>
                <div className="num-display text-xl font-medium">{latency(paired.bot.p90Ms, "ms")}</div>
              </div>
            </div>
          </div>
          <p className="text-xs text-ink-3 sm:col-span-2">
            The same {paired.reactive.samples} swaps on Base Sepolia set off one Reactive order and one bot order each. A bot that polls faster spends more and still needs a server running; Reactive needs neither.
          </p>
        </div>
      ) : q.isError ? (
        <p className="text-sm text-ink-2">Can’t reach the index right now · retrying</p>
      ) : (
        <Skeleton className="h-28 w-full" />
      )}
      {q.data && q.data.indexed.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-ink-3">
                <th className="py-1.5 pr-4 font-normal">Every loop on record</th>
                <th className="py-1.5 pr-4 text-right font-normal">Loops</th>
                <th className="py-1.5 pr-4 text-right font-normal">Median</th>
                <th className="py-1.5 text-right font-normal">p90</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {q.data.indexed.map((r) => (
                <tr key={r.pair}>
                  <td className="py-2 pr-4">{label(r.pair)}</td>
                  <td className="num py-2 pr-4 text-right">{r.samples}</td>
                  <td className="num py-2 pr-4 text-right whitespace-nowrap">{latency(r.medianMs, r.precision)}</td>
                  <td className="num py-2 text-right whitespace-nowrap">{latency(r.p90Ms, r.precision)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-ink-3">Unichain Sepolia and Lasna stamp whole seconds, so loops that touch them read in seconds (≈).</p>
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
    <Card title="Try’s reserve" line="What test wallets are funded from. Our faucet only sends test funds; it never acts on your rules.">
      {q.data ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {q.data.map((r) => {
            const chain = chainById(r.chainId)!;
            return (
              <div key={r.chainId} className="rounded-lg border p-4">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <ChainLogo chain={chain} size={14} /> {chain.name}
                </div>
                <div className="num-display mt-2 text-xl font-medium">
                  ≈ {r.openWallets} <span className="text-sm font-normal text-ink-3">test wallet{r.openWallets === 1 ? "" : "s"} left</span>
                </div>
                <div className="num mt-1 text-xs text-ink-3">
                  {units(r.eth, 18, 3)} ETH · {units(r.weth, 18, 3)} WETH · {units(r.usdc, 6, 3)} USDC · limited by {r.limitedBy.toUpperCase()}
                </div>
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
      { chainId: c.id, name: "Price mover", address: c.priceMover },
      ...(c.funder ? [{ chainId: c.id, name: "Test-wallet funder", address: c.funder }] : []),
    ]),
    { chainId: testnet.reactive.id, name: "Watcher", address: testnet.reactive.watcher },
    ...((book.lasna as { demoMover?: string }).demoMover ? [{ chainId: testnet.reactive.id, name: "Demo mover", address: (book.lasna as { demoMover: string }).demoMover }] : []),
  ];
  return (
    <Card title="Contracts" line="Every contract the loop runs through, with its source verified on Sourcify.">
      <ul className="divide-y text-sm">
        {rows.map((r) => {
          const chain = chainById(r.chainId);
          return (
            <li key={`${r.chainId}-${r.name}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="flex min-w-44 items-center gap-2">
                {chain ? <ChainLogo chain={chain} size={14} /> : <span className="size-3.5 rounded-full bg-signal" aria-hidden />}
                {r.name}
              </span>
              <a href={explorerAddress(r.chainId, r.address)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-signal hover:underline">
                {shortHash(r.address)} <ExternalLinkIcon className="size-3" />
              </a>
              <a href={sourcify(r.chainId, r.address)} target="_blank" rel="noreferrer" className="ml-auto text-xs text-ink-2 hover:text-foreground hover:underline">
                Verified source
              </a>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function StatusScreen() {
  return (
    <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Status</h1>
        <p className="mt-1 text-sm text-ink-2">Everything that runs your rules on Testnet, as our indexer reads it from the chains.</p>
      </div>
      <Watcher />
      <Latency />
      <TryReserve />
      <Contracts />
    </div>
  );
}
