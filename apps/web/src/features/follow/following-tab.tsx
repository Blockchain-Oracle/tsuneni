"use client";
// Your Portfolio's Following tab: one row per wallet you follow, with what it copies, how its copies went (today, in
// all, the last one and its latency, the last skip and why), where it stands, and Pause, Edit and Stop. Above the
// rows, each chain's copy budget with its top-up.

import { useQueries, useQueryClient } from "@tanstack/react-query";
import { copyExecutorAbi } from "@tsuneni/shared/abis/copyExecutor";
import { ArrowRightIcon, EllipsisIcon, Loader2Icon, PauseIcon, PencilIcon, PlayIcon, SquareIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { type Address, type Hex, formatEther, getAddress } from "viem";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { StatusChip } from "@/components/marks/status-chip";
import { Stopwatch } from "@/components/marks/stopwatch";
import { AmountText, ChainLogo, Unit } from "@/components/marks/token-pair";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { BudgetDialog } from "@/features/money/budget-dialog";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { useProofHref } from "@/features/activity/activity-list";
import { ago, amount as fmt, shortHash } from "@/lib/format";
import type { AccountData, CopyRow, FollowRow, LeaderRow } from "@/lib/indexer";
import { cn } from "@/lib/utils";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { chainById, chainList, testnet } from "@/modes/testnet";
import type { ChainConfig } from "@/modes/types";
import { copyTitle, copyWhy, followWhere, swapWords } from "./copy-words";
import { COPY_SHORT, type FollowState, followState, followStateLabel, followStateTone, followStateWhy, readCopyAccess } from "./follow";
import { FollowDialog } from "./follow-dialog";

/** A wallet's mark: two hues from its address, so the same wallet looks the same on every row. */
export function AddressMark({ address, size = 28 }: { address: string; size?: number }) {
  const h1 = parseInt(address.slice(2, 6), 16) % 360;
  const h2 = parseInt(address.slice(-4), 16) % 360;
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-full ring-1 ring-black/5"
      style={{ width: size, height: size, background: `linear-gradient(135deg, oklch(0.72 0.13 ${h1}), oklch(0.55 0.14 ${h2}))` }}
    />
  );
}

/** The worst state among a leader's follows: the one that needs the person comes first. */
const RANK: FollowState[] = ["budget-empty", "expired", "paused-today", "starting", "paused", "following", "stopped"];

type Group = { leader: string; follows: FollowRow[]; state: FollowState };

function useCopyBudgets(owner: Address, chains: ChainConfig[], enabled: boolean) {
  return useQueries({
    queries: chains.map((c) => ({ queryKey: ["copy-access", c.id, owner], queryFn: () => readCopyAccess(c, owner), enabled: enabled && !!c.copyExecutor, staleTime: 15_000 })),
  });
}

export function FollowingTab({ address, mine, data, loading }: { address: Address; mine: boolean; data: AccountData | undefined; loading?: boolean }) {
  const qc = useQueryClient();
  const href = useProofHref();
  const follows = data?.follows ?? [];
  const leaders = data?.leaders ?? [];
  const copies = data?.copies ?? [];
  const counts = data?.copyCounts ?? [];
  const [showStopped, setShowStopped] = useState(false);
  const [editing, setEditing] = useState<FollowRow[] | null>(null);
  const [topUp, setTopUp] = useState<{ chain: ChainConfig; balance: bigint; owed: bigint } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const copyChains = chainList.filter((c) => c.copyExecutor);
  const followChains = copyChains.filter((c) => follows.some((f) => f.chainId === c.id && f.status !== 5));
  const budgets = useCopyBudgets(address, followChains, mine);

  const groups: Group[] = [];
  for (const f of follows) {
    if (f.status === 5 && !showStopped) continue;
    const key = f.leader.toLowerCase();
    let g = groups.find((x) => x.leader === key);
    if (!g) groups.push((g = { leader: key, follows: [], state: "stopped" }));
    g.follows.push(f);
  }
  for (const g of groups) g.state = g.follows.map((f) => followState(f, leaders)).sort((a, b) => RANK.indexOf(a) - RANK.indexOf(b))[0]!;
  groups.sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state));
  const stopped = follows.filter((f) => f.status === 5).length;

  /** Pause, resume or stop a leader's follows, one transaction per chain. */
  const write = async (g: Group, what: "pause" | "resume" | "stop") => {
    setError(null);
    setPending(`${g.leader}-${what}`);
    try {
      const live = g.follows.filter((f) => f.status !== 5 && (what === "stop" || (what === "pause" ? f.status === 1 : f.status === 2)));
      for (const c of copyChains) {
        const ids = live.filter((f) => f.chainId === c.id).map((f) => BigInt(f.followId));
        if (!ids.length) continue;
        await onChain(c.id);
        let hash: Hex;
        if (what === "stop") {
          const call = { address: c.copyExecutor!, abi: copyExecutorAbi, functionName: "unfollow", args: [ids], chainId: c.id } as const;
          hash = await writeContract(wagmiConfig, { ...call, gas: await executorGas(call) });
        } else {
          const call = { address: c.copyExecutor!, abi: copyExecutorAbi, functionName: "pauseFollows", args: [ids, what === "pause"], chainId: c.id } as const;
          hash = await writeContract(wagmiConfig, { ...call, gas: await executorGas(call) });
        }
        const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: c.id });
        if (receipt.status !== "success") throw new Error("The transaction reverted on-chain.");
        void refreshWhenIndexed(qc, c.id, receipt.blockNumber, [["account"]]);
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setError(/reject|denied/i.test(m) ? "You declined in your wallet. Nothing changed." : m.split("\n")[0]!.slice(0, 180));
    } finally {
      setPending(null);
    }
  };

  if (!data && loading) return <div className="h-28 animate-pulse rounded-lg border bg-muted/40" />;
  if (!data)
    return (
      <Empty className="border border-dashed py-10">
        <EmptyHeader>
          <EmptyTitle>Can&apos;t reach the index right now</EmptyTitle>
          <EmptyDescription>This list returns when it answers.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );

  return (
    <div className="flex flex-col gap-3">
      {mine && followChains.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border bg-card px-4 py-2.5 text-sm">
          <span className="label-micro">Copy budget</span>
          {followChains.map((c, i) => {
            const b = budgets[i]?.data;
            const short = b && b.budget < COPY_SHORT + b.owed;
            return (
              <span key={c.id} className="flex items-center gap-2">
                <ChainLogo chain={c} size={12} />
                <span className={cn("num", short && "text-down")}>{b ? fmt(Number(formatEther(b.budget)), 3) : "…"}</span>
                <Unit symbol="ETH" size={12} />
                {b && b.owed > 0n && <span className="text-xs text-down num">owes {fmt(Number(formatEther(b.owed)), 3)}</span>}
                <Button size="xs" variant={short ? "signal" : "outline"} disabled={!b} onClick={() => b && setTopUp({ chain: c, balance: b.budget, owed: b.owed })}>
                  Top up
                </Button>
              </span>
            );
          })}
        </div>
      )}

      {groups.length === 0 ? (
        <Empty className="border border-dashed py-10">
          <EmptyHeader>
            <UsersIcon className="mx-auto size-6 text-ink-3" />
            <EmptyTitle>{mine ? "Not following anyone yet" : "This wallet follows no one"}</EmptyTitle>
            {mine && <EmptyDescription>Open a wallet from Leaders and press Copy trades: its new positions or swaps are copied into your wallet about a second after it makes them.</EmptyDescription>}
          </EmptyHeader>
          {mine && testnet.demoLeader && (
            <EmptyContent>
              <Button variant="outline" asChild>
                <Link href={`/portfolio/${testnet.demoLeader}`}>See the demo trader</Link>
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {groups.map((g) => {
            const mineCopies = copies.filter((c) => c.leader?.toLowerCase() === g.leader);
            const keys = new Set(g.follows.map((f) => f.id));
            const ofThese = counts.filter((x) => keys.has(x.followKey));
            const total = ofThese.filter((x) => x.state === "done").reduce((n, x) => n + x.count, 0);
            const today = ofThese.filter((x) => x.state === "done").reduce((n, x) => n + x.today, 0);
            const skips = ofThese.filter((x) => x.state === "skipped" || x.state === "failed").reduce((n, x) => n + x.count, 0);
            const last = mineCopies[0] as CopyRow | undefined;
            const lastSkip = mineCopies.find((c) => c.state === "skipped" || c.state === "failed");
            const kinds = new Set(g.follows.filter((f) => f.status !== 5).map((f) => f.action));
            const live = g.follows.filter((f) => f.status !== 5);
            const paused = live.length > 0 && live.every((f) => f.status === 2);
            const why = followStateWhy[g.state];
            return (
              <li key={g.leader} className="flex items-start gap-3 px-4 py-3.5">
                <Link href={`/portfolio/${g.leader}`} className="mt-0.5" aria-label={`Open ${getAddress(g.leader)}`}>
                  <AddressMark address={g.leader} />
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/portfolio/${g.leader}`} className="font-mono text-sm font-medium hover:text-signal-ink hover:underline">
                      {shortHash(getAddress(g.leader))}
                    </Link>
                    {g.leader === testnet.demoLeader?.toLowerCase() && <StatusChip tone="muted">Demo trader</StatusChip>}
                    {kinds.has(8) && <StatusChip tone="muted">Positions</StatusChip>}
                    {kinds.has(9) && <StatusChip tone="muted">Swaps</StatusChip>}
                  </div>
                  {/* where each follow copies, with the chain it lands on */}
                  <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-ink-3">
                    {g.follows.map((f) => {
                      const c = chainById(f.chainId);
                      return (
                        <span key={f.id} className="inline-flex min-w-0 items-center gap-1">
                          {c && <ChainLogo chain={c} size={11} />}
                          <span className="truncate">
                            {followWhere(f)}
                            {/* phones: the chain's logo says where */}
                            {c && <span className="hidden sm:inline">{` on ${c.name}`}</span>}
                          </span>
                        </span>
                      );
                    })}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
                    <span className="num">
                      <span className="font-medium text-foreground">{today}</span> today · <span className="font-medium text-foreground">{total}</span> in all
                      {skips > 0 &&
                        (lastSkip ? (
                          <>
                            {" · "}
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Link href={href(`copy:${lastSkip.id}`)} scroll={false} className="text-ink-3 underline decoration-dotted underline-offset-2 hover:text-signal-ink">
                                  {skips} skipped
                                </Link>
                              </TooltipTrigger>
                              <TooltipContent>Last skipped {ago(Number(lastSkip.callbackTimeMs ?? lastSkip.originTimeMs ?? 0))}: {copyWhy(lastSkip)}</TooltipContent>
                            </Tooltip>
                          </>
                        ) : (
                          <span className="text-ink-3"> · {skips} skipped</span>
                        ))}
                    </span>
                    {last && (
                      // phones: the trade on one line, its time and stopwatch on the next, never cut
                      <Link href={href(`copy:${last.id}`)} scroll={false} className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 hover:text-signal-ink">
                        <span className="whitespace-nowrap">
                          Last: <AmountText text={swapWords(last) ?? copyTitle(last)} size={11} />
                        </span>
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <span className="text-ink-3 num">{ago(Number(last.callbackTimeMs ?? last.originTimeMs ?? 0))}</span>
                          {last.latencyMs && last.state === "done" && <Stopwatch ms={Number(last.latencyMs)} precision={last.precision} legs={[!!last.originTx, !!last.reactiveTx, !!last.callbackTx]} className="inline-flex shrink-0 flex-row items-center gap-1.5 whitespace-nowrap" />}
                        </span>
                      </Link>
                    )}
                  </div>
                  {lastSkip && lastSkip === last && <p className="mt-1 text-xs text-wait">Skipped: {copyWhy(lastSkip)}</p>}
                  {why && <p className={cn("mt-1 text-xs", g.state === "budget-empty" ? "text-down" : "text-ink-3")}>{why}</p>}
                  {mine && g.leader === testnet.demoLeader?.toLowerCase() && g.state === "following" && (
                    <Link href={`/portfolio/${testnet.demoLeader}`} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-signal-ink hover:underline">
                      Make it trade and watch your copy land <ArrowRightIcon className="size-3" />
                    </Link>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <StatusChip tone={followStateTone[g.state]} live={g.state === "following"}>
                    {followStateLabel[g.state]}
                  </StatusChip>
                  {mine && live.length > 0 && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label="Copy actions" disabled={!!pending}>
                          {pending?.startsWith(g.leader) ? <Loader2Icon className="animate-spin" /> : <EllipsisIcon />}
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuGroup>
                          {paused ? (
                            <DropdownMenuItem onSelect={() => void write(g, "resume")}>
                              <PlayIcon /> Resume
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem onSelect={() => void write(g, "pause")}>
                              <PauseIcon /> Pause
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onSelect={() => setEditing(live)}>
                            <PencilIcon /> Edit limits
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <StopItem onStop={() => void write(g, "stop")} />
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {error && <p className="text-sm text-down">{error}</p>}
      {stopped > 0 && (
        <label className="flex cursor-pointer items-center gap-2 self-end text-sm text-ink-2">
          <Switch checked={showStopped} onCheckedChange={setShowStopped} />
          Show stopped ({stopped})
        </label>
      )}
      {editing && <FollowDialog leader={editing[0]!.leader as Address} leaderPools={new Map()} edit={editing} onClose={() => setEditing(null)} />}
      {topUp && copyChains.find((c) => c.id === topUp.chain.id)?.copyExecutor && (
        <BudgetDialog
          open
          copy
          onOpenChange={(o) => !o && setTopUp(null)}
          kind="top-up"
          chain={topUp.chain}
          executor={topUp.chain.copyExecutor!}
          balance={topUp.balance}
          perAction={null}
          owed={topUp.owed > 0n ? topUp.owed : undefined}
        />
      )}
    </div>
  );
}

/** Stop asks once, in place: copies already made stay yours, with their rules. */
function StopItem({ onStop }: { onStop: () => void }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="relative flex w-full cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-down outline-none select-none hover:bg-muted [&_svg]:size-4">
          <SquareIcon /> Stop following
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 text-sm">
        <p className="font-medium">Stop following this wallet?</p>
        <p className="mt-1 text-ink-2">No more copies. The copies you have stay in your wallet, with their rules.</p>
        <Button size="sm" variant="destructive" className="mt-3 w-full" onClick={onStop}>
          Stop following
        </Button>
      </PopoverContent>
    </Popover>
  );
}

export type { LeaderRow };
