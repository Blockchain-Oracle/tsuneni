"use client";

import { InfoTip } from "@/components/marks/info-tip";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { copyExecutorAbi } from "@tsuneni/shared/abis/copyExecutor";
import { type Address, formatEther, zeroAddress } from "viem";
import { useReadContracts } from "wagmi";
import { AmountText, ChainLogo, TokenLogo, Unit } from "@/components/marks/token-pair";
import { ChevronDownIcon, LockIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { BudgetDialog } from "@/features/money/budget-dialog";
import type { BudgetLine, WalletLine } from "@/lib/chain";
import { ago, amount as fmt, quoteValue, shortHash, units } from "@/lib/format";
import { acrossWords, useAcrossStatus } from "@/features/data/across";
import type { MoveRow } from "@/lib/indexer";
import { type ChainConfig, chainById, chainList, explorerAddress, explorerTx, POOL_TAG, tokenOn } from "@/modes/testnet";

type Props = {
  /** a leader's page (followed, no position of its own): what it holds, without an LP's lines or rule budgets */
  leader?: boolean;
  mine: boolean;
  /** the wallet: its copy budgets on each chain's CopyExecutor are read here */
  address?: Address;
  positionsValue: number | null;
  positionsCount: number;
  unpriced: number;
  fees: number | null;
  /** per chain, in the mode's chain order: the read, undefined while loading, null when the chain can't be read */
  wallets: (WalletLine | null | undefined)[];
  budgets: (BudgetLine[] | null | undefined)[];
  perAction: Record<number, bigint | null>;
  moves: MoveRow[];
  loading: boolean;
  /** false with the index down: the actions left are unknown, not "none yet" */
  actionsKnown: boolean;
  /** "chainId:executor" where a live rule runs: a debt there holds back its next action (elsewhere it waits, harmless) */
  runsOn: Set<string>;
  /** Collect all: shown when you own the wallet and there are fees */
  onCollectAll?: () => void;
};

function Line({ label, value, sub }: { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2.5">
      <div className="min-w-0 text-sm text-ink-2">
        {label}
        {sub && <span className="ml-1.5 text-xs text-ink-3">{sub}</span>}
      </div>
      <div className="text-sm font-medium num">{value}</div>
    </div>
  );
}

/** A cross-chain Move on its way: what, where, since when, and what Across says, with the deposit's link. */
function TransitLine({ m }: { m: MoveRow }) {
  const from = m.fromChainId ? chainById(m.fromChainId) : undefined;
  const to = m.toChainId ? chainById(m.toChainId) : undefined;
  const tok = from && m.token ? tokenOn(from, m.token) : undefined;
  const across = useAcrossStatus(m.fromChainId, m.depositId);
  return (
    <div className="flex flex-col gap-0.5 pb-2.5 pl-3 text-xs">
      <span className="flex flex-wrap items-center gap-x-1.5">
        {from && <ChainLogo chain={from} size={11} />}
        <span className="num">{tok && m.amount ? <>{units(m.amount, tok.decimals, 4)} <Unit symbol={tok.symbol} logo={tok.logo} size={11} /></> : "A Move"}</span>
        <span className="text-ink-3">
          {from?.name.replace(" Sepolia", "") ?? "?"} → {to?.name.replace(" Sepolia", "") ?? "?"}
          {m.sentTimeMs ? ` · sent ${ago(Number(m.sentTimeMs))}` : ""}
        </span>
        {from && m.sentTx && (
          <a href={explorerTx(from.id, m.sentTx as `0x${string}`)} target="_blank" rel="noreferrer" className="ml-auto font-mono text-signal hover:underline">
            {shortHash(m.sentTx)}
          </a>
        )}
      </span>
      <span className="text-ink-3">{across.isError ? "Across can't be read right now; it arrives or comes back to your wallet" : acrossWords(across.data)}</span>
    </div>
  );
}

/** A way out that this viewer can't take: shown, disabled, with the reason. */
function Locked({ children }: { children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0}>{children}</span>
      </TooltipTrigger>
      <TooltipContent>Only this wallet&apos;s owner can top up or withdraw</TooltipContent>
    </Tooltip>
  );
}

/** A chain that didn't answer: named, never a blank box. */
function Unreadable({ chain }: { chain: ChainConfig }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-3">
      <ChainLogo chain={chain} size={12} /> {chain.name} can&apos;t be read right now · retrying
    </span>
  );
}

/** One row per chain, one column per token (ETH first), so the units sit once in the header. */
function WalletTable({ wallets, failed }: { wallets: WalletLine[]; failed: ChainConfig[] }) {
  // native ETH sits in Mainnet's token list as the zero address: it is the ETH column already, never a second one
  const columns = [...new Set(wallets.flatMap((w) => w.tokens.filter((t) => t.address !== zeroAddress).map((t) => tokenOn(w.chain, t.address)!.symbol)))];
  const first = (symbol: string) => {
    for (const w of wallets) {
      const t = w.tokens.find((x) => tokenOn(w.chain, x.address)?.symbol === symbol);
      if (t) return tokenOn(w.chain, t.address)!;
    }
  };
  return (
    <table className="w-full text-sm num">
      <thead>
        <tr className="text-[11px] text-ink-3">
          <th className="pb-1 text-left font-normal">Chain</th>
          <th className="pb-1 text-right font-normal">
            <span className="inline-flex items-center gap-1">
              <Image src="/logos/eth.png" alt="" width={12} height={12} className="rounded-full bg-white" /> ETH
            </span>
          </th>
          {columns.map((s) => (
            <th key={s} className="pb-1 text-right font-normal">
              <span className="inline-flex items-center gap-1">
                <TokenLogo token={first(s)!} size={12} /> {s}
              </span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {wallets.map((w) => (
          <tr key={w.chain.id}>
            <td className="py-0.5">
              <span className="inline-flex items-center gap-1.5 font-sans text-xs text-ink-2">
                <ChainLogo chain={w.chain} size={14} /> {w.chain.name.replace(" Sepolia", "")}
              </span>
            </td>
            <td className="py-0.5 text-right">{fmt(Number(formatEther(w.eth)), 4)}</td>
            {columns.map((s) => {
              const t = w.tokens.find((x) => x.address !== zeroAddress && tokenOn(w.chain, x.address)?.symbol === s);
              const tok = t ? tokenOn(w.chain, t.address)! : null;
              return (
                <td key={s} className="py-0.5 text-right">
                  {t && tok ? units(t.balance, tok.decimals, 4) : <span className="text-ink-3">—</span>}
                </td>
              );
            })}
          </tr>
        ))}
        {failed.map((c) => (
          <tr key={c.id}>
            <td colSpan={columns.length + 2} className="py-0.5">
              <Unreadable chain={c} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function MoneyPanel(p: Props) {
  const [dialog, setDialog] = useState<null | { kind: "top-up" | "withdraw"; chain: ChainConfig; executor: Address; balance: bigint; copy?: boolean; owed?: bigint }>(null);
  // follows pay for their copies from their own budget on each chain's CopyExecutor (generation 5)
  const copyChains = chainList.filter((c) => c.copyExecutor);
  const copyReads = useReadContracts({
    contracts: p.address
      ? copyChains.flatMap((c) => [
          { address: c.copyExecutor!, abi: copyExecutorAbi, functionName: "budget", args: [p.address!], chainId: c.id } as const,
          { address: c.copyExecutor!, abi: copyExecutorAbi, functionName: "owed", args: [p.address!], chainId: c.id } as const,
        ])
      : [],
    query: { enabled: !!p.address && copyChains.length > 0, refetchInterval: 30_000 },
  });
  const copyLines = copyChains
    .map((c, i) => ({ chain: c, executor: c.copyExecutor!, balance: (copyReads.data?.[i * 2]?.result as bigint | undefined) ?? 0n, owed: (copyReads.data?.[i * 2 + 1]?.result as bigint | undefined) ?? 0n }))
    .filter((l) => l.balance > 0n || l.owed > 0n);
  const lines = p.budgets.flatMap((b) => b ?? []);
  const approved = lines.filter((b) => b.approved);
  const older = p.budgets.flatMap((ls) => ls ?? []).filter((b) => !b.current && (b.balance > 0n || b.owed > 0n));
  /** one gas budget: its balance and what it buys, with Top up (current contracts only) and Withdraw */
  const budgetRow = (b: BudgetLine) => {
    const per = p.perAction[b.chain.id];
    const left = per && per > 0n ? Number(b.balance / per) : null;
    // a debt matters where a rule still runs; on a retired contract with none it holds nothing back
    const blocking = b.owed > 0n && (b.current || p.runsOn.has(`${b.chain.id}:${b.executor.toLowerCase()}`));
    const note = b.owed > 0n ? `${p.mine ? "you owe" : "owes"} ${fmt(Number(formatEther(b.owed)), 3)} ETH` : left != null ? `≈\u00a0${left.toLocaleString("en-US")}\u00a0actions` : b.current && p.actionsKnown ? "no actions yet" : "";
    const top = (
      <Button size="xs" variant="outline" disabled={!p.mine} onClick={() => setDialog({ kind: "top-up", chain: b.chain, executor: b.executor, balance: b.balance })}>
        Top up
      </Button>
    );
    const out = (
      <Button size="xs" variant="ghost" disabled={!p.mine || b.balance === 0n} onClick={() => setDialog({ kind: "withdraw", chain: b.chain, executor: b.executor, balance: b.balance })}>
        Withdraw
      </Button>
    );
    return (
      <div key={b.executor} className="flex items-center justify-between gap-2 rounded-md bg-sunken px-3 py-2">
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1.5 text-sm font-medium num">
            <ChainLogo chain={b.chain} size={12} />
            {fmt(Number(formatEther(b.balance)), 4)} <Unit symbol="ETH" size={13} className="font-normal text-ink-3" />
          </span>
          <span className={`text-[11px] num ${blocking ? "text-wait" : "text-ink-3"}`}>
            {!b.current && (
              <a href={explorerAddress(b.chain.id, b.executor)} target="_blank" rel="noreferrer" className="text-ink-2 hover:text-signal hover:underline">
                {shortHash(b.executor)}
              </a>
            )}
            {!b.current && note && " · "}
            <AmountText text={note} size={11} />
            {b.owed > 0n && !blocking && (
              <>
                {" "}
                <InfoTip label="Why this debt is harmless" className="size-3 align-[-1px]">
                  An older contract with no rule left on it: this debt holds nothing back.
                </InfoTip>
              </>
            )}
          </span>
        </span>
        {!b.current && b.balance === 0n ? null : p.mine ? (
          <span className="flex shrink-0 gap-1">
            {b.current && top}
            {b.balance > 0n && out}
          </span>
        ) : (
          // someone else's wallet: the actions are named but plainly locked, not buttons that only look pressable
          <Locked>
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-ink-3">
              <LockIcon className="size-3" aria-hidden />
              {b.current && b.balance > 0n ? "Top up · Withdraw" : b.current ? "Top up" : "Withdraw"}
            </span>
          </Locked>
        )}
      </div>
    );
  };
  const inTransit = p.moves.filter((m) => m.state === "bridging");
  return (
    <section aria-labelledby="money" className="rounded-lg border bg-card">
      <header className="px-5 pt-4">
        <h2 id="money" className="text-base font-semibold">
          {p.leader ? "What it holds" : "Where the money is"}
        </h2>
        {!p.leader && <p className="text-xs text-ink-3">Valued in <Unit symbol="USDC" size={11} /> at the {POOL_TAG} price</p>}
      </header>
      <div className="divide-y px-5">
        {!p.leader && (
        <>
        <Line
          label="In positions"
          sub={p.unpriced ? `${p.positionsCount} priced · ${p.unpriced} unpriced` : `${p.positionsCount}`}
          value={p.loading ? <Skeleton className="h-4 w-16" /> : p.positionsValue != null ? <>{quoteValue(p.positionsValue)} <Unit symbol="USDC" size={13} className="font-normal text-ink-3" /></> : "—"}
        />
        <Line
          label={
            <span className="inline-flex items-center gap-2">
              Uncollected fees
              {p.mine && p.onCollectAll && (p.fees ?? 0) > 0 && (
                <Button variant="outline" size="xs" onClick={p.onCollectAll}>
                  Collect all
                </Button>
              )}
            </span>
          }
          value={p.loading ? <Skeleton className="h-4 w-12" /> : p.fees != null ? <>{quoteValue(p.fees)} <Unit symbol="USDC" size={13} className="font-normal text-ink-3" /></> : "—"}
        />
        </>
        )}
        <div className="flex flex-col gap-1.5 py-2.5">
          <span className="text-sm text-ink-2">Wallet</span>
          {p.wallets.some((w) => w === undefined) ? (
            <Skeleton className="h-14 w-full" />
          ) : p.wallets.some(Boolean) ? (
            <WalletTable wallets={p.wallets.filter((w): w is WalletLine => !!w)} failed={chainList.filter((_, i) => p.wallets[i] === null)} />
          ) : (
            chainList.map((c) => <Unreadable key={c.id} chain={c} />)
          )}
        </div>
        {!p.leader && (
        <div className="flex flex-col gap-2 py-2.5">
          <span className="text-sm text-ink-2">Gas budgets</span>
          {p.budgets.map((ls, i) =>
            ls === null ? (
              <Unreadable key={i} chain={chainList[i]!} />
            ) : !ls ? (
              <Skeleton key={i} className="h-9 w-full" />
            ) : (
              ls.filter((b) => b.current).map(budgetRow)
            ),
          )}
          {/* older contracts this wallet used: folded into one line, opened when one owes */}
          {older.length > 0 && (
            <details className="group" open={older.some((b) => b.owed > 0n)}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-md px-1 py-1 text-xs text-ink-2 hover:text-foreground [&::-webkit-details-marker]:hidden">
                <span>
                  {older.length} older contract{older.length > 1 ? "s" : ""} hold{older.length > 1 ? "" : "s"}{" "}
                  <span className="num">{fmt(Number(formatEther(older.reduce((t, b) => t + b.balance, 0n))), 4)} <Unit symbol="ETH" size={12} /></span>
                </span>
                <ChevronDownIcon className="size-3.5 transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-1.5 flex flex-col gap-1.5">
                {older.map(budgetRow)}
              </div>
            </details>
          )}
        </div>
        )}
        {copyLines.length > 0 && (
          <div className="flex flex-col gap-2 py-2.5">
            <span className="text-sm text-ink-2">Copy budgets</span>
            {copyLines.map((l) => (
              <div key={l.executor} className="flex items-center justify-between gap-2 rounded-md bg-sunken px-3 py-2">
                <span className="flex min-w-0 flex-col">
                  <span className="flex items-center gap-1.5 text-sm font-medium num">
                    <ChainLogo chain={l.chain} size={12} />
                    {fmt(Number(formatEther(l.balance)), 5)} <Unit symbol="ETH" size={13} className="font-normal text-ink-3" />
                  </span>
                  <span className={`text-[11px] num ${l.owed > 0n ? "text-wait" : "text-ink-3"}`}>
                    {l.owed > 0n ? `${p.mine ? "you owe" : "owes"} ${fmt(Number(formatEther(l.owed)), 5)} ETH` : "pays each copy of a wallet you follow"}
                  </span>
                </span>
                {p.mine ? (
                  <span className="flex shrink-0 gap-1">
                    <Button size="xs" variant="outline" onClick={() => setDialog({ kind: "top-up", chain: l.chain, executor: l.executor, balance: l.balance, copy: true, owed: l.owed })}>
                      Top up
                    </Button>
                    {l.balance > 0n && (
                      <Button size="xs" variant="ghost" onClick={() => setDialog({ kind: "withdraw", chain: l.chain, executor: l.executor, balance: l.balance, copy: true })}>
                        Withdraw
                      </Button>
                    )}
                  </span>
                ) : (
                  <Locked>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-ink-3">
                      <LockIcon className="size-3" aria-hidden />
                      Top up · Withdraw
                    </span>
                  </Locked>
                )}
              </div>
            ))}
          </div>
        )}
        <Line
          label="Permissions"
          sub={
            approved.length
              ? [...new Set(approved.map((b) => b.chain.name))]
                  .map((n) => `${n.replace(" Sepolia", "")} ${approved.filter((b) => b.chain.name === n).length}`)
                  .join(" · ")
              : undefined
          }
          value={p.loading ? <Skeleton className="h-4 w-6" /> : approved.length}
        />
        <Line label="In transit" value={inTransit.length} />
        {inTransit.map((m) => (
          <TransitLine key={m.id} m={m} />
        ))}
      </div>
      <p className="border-t px-5 py-3 text-xs text-ink-3">
        {/* what the Executor holds of yours: the gas budget, and a payout only when one couldn't be sent */}
        {p.mine && p.budgets.some((b) => b?.some((l) => l.kept.length > 0)) ? (
          <>
            Tsuneni holds your gas budget and a payout your wallet couldn&apos;t take ·{" "}
            <Link href="/settings" className="text-signal hover:underline">
              Claim it
            </Link>
            {" · withdraw any time"}
          </>
        ) : (
          `Tsuneni holds only ${p.mine ? "your" : "its"} gas budget${copyLines.length ? " and copy budget" : ""} · ${p.mine ? "withdraw any time" : "only the owner can withdraw"}`
        )}
      </p>
      {dialog && (
        <BudgetDialog
          open
          onOpenChange={(o) => !o && setDialog(null)}
          kind={dialog.kind}
          chain={dialog.chain}
          executor={dialog.executor}
          balance={dialog.balance}
          perAction={dialog.copy ? null : (p.perAction[dialog.chain.id] ?? null)}
          copy={dialog.copy}
          owed={dialog.owed}
        />
      )}
    </section>
  );
}
