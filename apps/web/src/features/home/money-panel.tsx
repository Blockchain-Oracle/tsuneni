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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { BudgetDialog } from "@/features/money/budget-dialog";
import type { BudgetLine, WalletLine } from "@/lib/chain";
import { ago, amount as fmt, balance, quoteValue, shortHash, units } from "@/lib/format";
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
          <a href={explorerTx(from.id, m.sentTx as `0x${string}`)} target="_blank" rel="noreferrer" className="ml-auto font-mono text-signal-ink hover:underline">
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

/** What the wallet holds: one row per token across the chains (ETH first), its total on the right, the chains that
 *  hold it as small logos, and each chain's share on hover. A chain that didn't answer is named under them. */
function WalletTokens({ wallets, failed }: { wallets: WalletLine[]; failed: ChainConfig[] }) {
  type Row = { symbol: string; decimals: number; logo: React.ReactNode; parts: { chain: ChainConfig; raw: bigint }[] };
  const rows: Row[] = [];
  const add = (symbol: string, decimals: number, logo: React.ReactNode, chain: ChainConfig, raw: bigint) => {
    let r = rows.find((x) => x.symbol === symbol);
    if (!r) rows.push((r = { symbol, decimals, logo, parts: [] }));
    // the same token has the same decimals on every chain here; scale anyway, so a sum never mixes units
    r.parts.push({ chain, raw: decimals === r.decimals ? raw : (raw * 10n ** BigInt(r.decimals)) / 10n ** BigInt(decimals) });
  };
  for (const w of wallets) {
    add("ETH", 18, <Image src="/logos/eth.png" alt="" width={20} height={20} className="rounded-full bg-white" />, w.chain, w.eth);
    // native ETH sits in Mainnet's token list as the zero address: it is the ETH row already, never a second one
    for (const t of w.tokens) {
      const tok = t.address === zeroAddress ? undefined : tokenOn(w.chain, t.address);
      if (tok) add(tok.symbol, tok.decimals, <TokenLogo token={tok} size={20} />, w.chain, t.balance);
    }
  }
  return (
    <div className="flex flex-col">
      {rows.map((r) => {
        const total = r.parts.reduce((t, x) => t + x.raw, 0n);
        const held = r.parts.filter((x) => x.raw > 0n);
        return (
          <Tooltip key={r.symbol}>
            <TooltipTrigger asChild>
              <div tabIndex={0} className="-mx-2 flex items-center gap-2.5 rounded-md px-2 py-1.5 outline-none hover:bg-surface1-hovered focus-visible:outline-1 focus-visible:outline-neutral2">
                {r.logo}
                <span className="text-sm">{r.symbol}</span>
                <span className="flex gap-0.5" aria-hidden>
                  {held.map((x) => (
                    <ChainLogo key={x.chain.id} chain={x.chain} size={11} />
                  ))}
                </span>
                <span className={`ml-auto text-sm num ${total === 0n ? "text-ink-3" : ""}`}>{total === 0n ? "0" : balance(total, r.decimals, 4)}</span>
              </div>
            </TooltipTrigger>
            <TooltipContent className="flex flex-col gap-1">
              {r.parts.map((x) => (
                <span key={x.chain.id} className="flex items-center gap-1.5 num">
                  <ChainLogo chain={x.chain} size={12} /> {x.chain.name.replace(" Sepolia", "")}
                  <span className="ml-3">{x.raw === 0n ? "0" : balance(x.raw, r.decimals, 4)}</span>
                </span>
              ))}
            </TooltipContent>
          </Tooltip>
        );
      })}
      {failed.map((c) => (
        <span key={c.id} className="py-1">
          <Unreadable chain={c} />
        </span>
      ))}
    </div>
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
          <span className={`text-xs num ${blocking ? "text-wait" : "text-ink-3"}`}>
            {!b.current && (
              <a href={explorerAddress(b.chain.id, b.executor)} target="_blank" rel="noreferrer" className="text-ink-2 hover:text-signal-ink hover:underline">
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
            <span className="inline-flex shrink-0 items-center gap-1 text-xs text-ink-3">
              <LockIcon className="size-3" aria-hidden />
              {b.current && b.balance > 0n ? "Top up · Withdraw" : b.current ? "Top up" : "Withdraw"}
            </span>
          </Locked>
        )}
      </div>
    );
  };
  const inTransit = p.moves.filter((m) => m.state === "bridging");
  // a debt that holds a rule back is the one thing on Budgets that needs you: its tab carries a dot
  const owesBlocking = lines.some((b) => b.owed > 0n && (b.current || p.runsOn.has(`${b.chain.id}:${b.executor.toLowerCase()}`))) || copyLines.some((l) => l.owed > 0n);

  const wallet = (
    <div className="flex flex-col gap-1 py-2.5">
      <span className="text-xs text-ink-3">In your wallet</span>
      {p.wallets.some((w) => w === undefined) ? (
        <Skeleton className="h-20 w-full" />
      ) : p.wallets.some(Boolean) ? (
        <WalletTokens wallets={p.wallets.filter((w): w is WalletLine => !!w)} failed={chainList.filter((_, i) => p.wallets[i] === null)} />
      ) : (
        chainList.map((c) => <Unreadable key={c.id} chain={c} />)
      )}
    </div>
  );

  const holdings = (
    <div className="divide-y">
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
      {wallet}
    </div>
  );

  const budgetsTab = (
    <div className="flex flex-col gap-4 py-2.5">
      <div className="flex flex-col gap-2">
        <span className="text-xs text-ink-3">Gas · pays your rules&apos; actions</span>
        {p.budgets.map((ls, i) =>
          ls === null ? (
            <Unreadable key={i} chain={chainList[i]!} />
          ) : !ls ? (
            <Skeleton key={i} className="h-11 w-full" />
          ) : (
            ls.filter((b) => b.current).map(budgetRow)
          ),
        )}
        {/* older contracts this wallet used: folded into one line, opened only when one's debt holds a rule back */}
        {older.length > 0 && (
          <details className="group" open={older.some((b) => b.owed > 0n && p.runsOn.has(`${b.chain.id}:${b.executor.toLowerCase()}`))}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-md px-1 py-1 text-xs text-ink-2 hover:text-foreground [&::-webkit-details-marker]:hidden">
              <span>
                {older.length} older contract{older.length > 1 ? "s" : ""} hold{older.length > 1 ? "" : "s"}{" "}
                <span className="num">{fmt(Number(formatEther(older.reduce((t, b) => t + b.balance, 0n))), 4)} <Unit symbol="ETH" size={12} /></span>
              </span>
              <ChevronDownIcon className="size-3.5 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-1.5 flex flex-col gap-1.5">{older.map(budgetRow)}</div>
          </details>
        )}
      </div>
      {copyLines.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-xs text-ink-3">Copying · pays each copy</span>
          {copyLines.map((l) => (
            <div key={l.executor} className="flex items-center justify-between gap-2 rounded-md bg-sunken px-3 py-2">
              <span className="flex min-w-0 flex-col">
                <span className="flex items-center gap-1.5 text-sm font-medium num">
                  <ChainLogo chain={l.chain} size={12} />
                  {fmt(Number(formatEther(l.balance)), 5)} <Unit symbol="ETH" size={13} className="font-normal text-ink-3" />
                </span>
                {l.owed > 0n && <span className="text-xs text-wait num">{`${p.mine ? "you owe" : "owes"} ${fmt(Number(formatEther(l.owed)), 5)} ETH`}</span>}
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
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-ink-3">
                    <LockIcon className="size-3" aria-hidden />
                    Top up · Withdraw
                  </span>
                </Locked>
              )}
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-ink-3">
        {/* what the Executor holds of yours: the budgets, and a payout only when one couldn't be sent */}
        {p.mine && p.budgets.some((b) => b?.some((l) => l.kept.length > 0)) ? (
          <>
            Tsuneni also holds a payout your wallet couldn&apos;t take ·{" "}
            <Link href="/settings" className="text-signal-ink hover:underline">
              Claim it
            </Link>
          </>
        ) : (
          `Tsuneni holds only these budgets · ${p.mine ? "withdraw any time" : "only the owner can withdraw"}`
        )}
      </p>
    </div>
  );

  // the two facts that rarely change, on one quiet line under the tabs; a Move on its way shows in full
  const permissions = approved.length;
  return (
    <section aria-labelledby="money" className="rounded-lg border bg-card">
      <header className="flex items-center gap-1.5 px-5 pt-4">
        <h2 id="money" className="text-base font-semibold">
          {p.leader ? "What it holds" : "Where the money is"}
        </h2>
        {!p.leader && (
          <InfoTip label="How it's valued" className="size-3.5">
            Positions and fees are valued in USDC at the {POOL_TAG} price.
          </InfoTip>
        )}
      </header>
      {p.leader ? (
        <div className="px-5 pb-2">{wallet}</div>
      ) : (
        <Tabs defaultValue="holdings" className="gap-0 px-5 pt-3">
          <TabsList className="w-full">
            <TabsTrigger value="holdings" className="flex-1">
              Holdings
            </TabsTrigger>
            <TabsTrigger value="budgets" className="flex-1 gap-1.5">
              Budgets
              {owesBlocking && <span className="size-1.5 rounded-full bg-wait" aria-label="needs you" />}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="holdings">{holdings}</TabsContent>
          <TabsContent value="budgets">{budgetsTab}</TabsContent>
        </Tabs>
      )}
      {!p.leader && (
        <div className="border-t px-5 py-3 text-xs text-ink-3">
          <span className="flex flex-wrap items-center gap-x-1.5">
            {p.mine ? (
              <Link href="/settings" className="hover:text-foreground">
                {permissions} permission{permissions === 1 ? "" : "s"}
              </Link>
            ) : (
              <span>
                {permissions} permission{permissions === 1 ? "" : "s"}
              </span>
            )}
            <span aria-hidden>·</span>
            <span>{inTransit.length ? `${inTransit.length} on its way across chains` : "nothing in transit"}</span>
          </span>
          {inTransit.map((m) => (
            <TransitLine key={m.id} m={m} />
          ))}
        </div>
      )}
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
