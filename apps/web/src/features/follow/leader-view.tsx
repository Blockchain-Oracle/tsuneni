"use client";
// A wallet seen as a leader (others follow it, and it holds no position of its own): its page leads with a leader's
// figures (followers, trades in the last 24 h, copies landed, the median time to a copy) instead of an LP's zeros, and its History
// tab lists each trade with the Copier's reaction and how the copies went, all from the indexer's `/leader`.

import { TapTip } from "@/components/marks/info-tip";
import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { LiveDot } from "@/components/marks/status-chip";
import { ChainLogo } from "@/components/marks/token-pair";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { copyReason } from "@/features/follow/copy-words";
import { fmtSeconds } from "@/features/home/live-loop";
import { ago, shortHash } from "@/lib/format";
import { type LeaderData, indexer } from "@/lib/indexer";
import { cn } from "@/lib/utils";
import { chainById, explorerTx, testnet } from "@/modes/testnet";

export function useLeader(address: string, enabled: boolean) {
  return useQuery({
    queryKey: ["leader", address.toLowerCase()],
    queryFn: () => indexer.leader(address),
    enabled: enabled && !!address,
    refetchInterval: 10_000,
  });
}

/** Whether a wallet's page should read as a leader's: not yours, no open position, and followed or copied. */
export function isLeaderView(o: { mine: boolean; openPositions: number; positionsLoading: boolean; followedBy: number; lead: LeaderData | undefined }) {
  if (o.mine || o.positionsLoading || o.openPositions > 0) return false;
  return o.followedBy > 0 || (o.lead?.events.length ?? 0) > 0;
}

const FIG = "num-display text-xl font-medium md:text-2xl";
const SUB = "mt-0.5 block text-[11px] text-ink-3";

/** The leader's four figures, in the account header's place for an LP's. */
export function LeaderFigures({ followedBy, lead, down }: { followedBy: number; lead: LeaderData | undefined; down: boolean }) {
  const s = lead?.stats;
  const dash = <span className="text-ink-3">—</span>;
  return (
    <dl className="grid w-full grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 md:flex md:w-auto md:gap-x-8">
      <div>
        <dt className="label-micro">Followers</dt>
        <dd className={cn(FIG, "flex items-center gap-2")}>
          {down ? dash : followedBy}
          {followedBy > 0 && <LiveDot />}
        </dd>
      </div>
      <div>
        {/* swaps in the last 24 h, as the Leaders board's 24 h window counts them (an index without the split falls
            back to every move today) */}
        <dt className="label-micro">{s?.swaps24h != null ? "Trades · 24 h" : "Trades today"}</dt>
        <dd className={FIG}>{s ? (s.swaps24h ?? s.tradesToday) : dash}</dd>
        {s && (s.swaps ?? s.trades) > (s.swaps24h ?? s.tradesToday) && <dd className={SUB}>{s.swaps ?? s.trades} in all</dd>}
      </div>
      <div>
        <dt className="label-micro">Copies landed</dt>
        <dd className={FIG}>{s ? s.copies : dash}</dd>
      </div>
      <div>
        <dt className="label-micro">Median copy</dt>
        <dd className={FIG}>{s?.medianCopyMs != null ? fmtSeconds(s.medianCopyMs) : dash}</dd>
        {s?.medianCopyMs != null && (
          <dd className={SUB}>
            their trade to the copy, over {s.sample}
          </dd>
        )}
      </div>
    </dl>
  );
}

const KIND: Record<string, { title: string; glyph: "copy-swap" | "copy-lp" }> = {
  swap: { title: "Swapped", glyph: "copy-swap" },
  position: { title: "Opened a position", glyph: "copy-lp" },
  close: { title: "Closed a position", glyph: "copy-lp" },
};

/** A trade in words, its side said for WETH: "Sold WETH". */
const tradeTitle = (e: LeaderData["events"][number]) =>
  e.kind === "swap" && e.side ? (e.side === "buy" ? "Bought WETH" : "Sold WETH") : (KIND[e.kind] ?? KIND.swap!).title;

/** How one trade's copies went, in a few words ("2 copied · 1 skipped"), the skipped part with its reasons. */
function CopiesWords({ e }: { e: LeaderData["events"][number] }) {
  const c = e.copies;
  const parts: React.ReactNode[] = [];
  if (c.done) parts.push(`${c.done} copied`);
  const skipped = (c.skipped ?? 0) + (c.failed ?? 0);
  if (skipped) {
    const why = Object.entries(e.skips ?? {}).filter(([r]) => r !== "-1");
    parts.push(
      why.length ? (
        <TapTip
          key="skip"
          label={`Why ${skipped} skipped`}
          className="cursor-help text-wait underline decoration-dotted underline-offset-2"
          tip={why.map(([r, n]) => (
            <span key={r} className="block">
              {why.length > 1 || n > 1 ? `${n}: ` : ""}
              {copyReason(Number(r)).replace(/^./, (c) => c.toUpperCase())}
            </span>
          ))}
        >
          {skipped} skipped
        </TapTip>
      ) : (
        `${skipped} skipped`
      ),
    );
  }
  const going = (c.sent ?? 0) + (c.held ?? 0);
  if (going) parts.push(`${going} on the way`);
  if (e.left && e.left !== "0") parts.push(`${e.left} queued`);
  if (!parts.length) return <>no follower copied it</>;
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {i > 0 && " · "}
          {p}
        </span>
      ))}
    </>
  );
}

/** The History tab: the leader's latest moves (swaps, and positions opened or closed), each with its transaction, the Copier's reaction and its copies. */
export function LeaderTrades({ lead, loading, chainId }: { lead: LeaderData | undefined; loading: boolean; chainId?: number }) {
  const events = (lead?.events ?? []).filter((e) => chainId == null || e.chainId === chainId);
  if (loading && !lead)
    return (
      <div className="divide-y rounded-lg border bg-card">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3.5">
            <Skeleton className="h-4 w-5" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-48" />
            </div>
            <Skeleton className="h-8 w-24" />
          </div>
        ))}
      </div>
    );
  if (!events.length)
    return (
      <Empty className="border border-dashed py-10">
        <EmptyHeader>
          <EmptyTitle>{chainId != null && lead?.events.length ? "No trades on this chain" : "No trades yet"}</EmptyTitle>
          <EmptyDescription>When this wallet swaps, or opens or closes a position, in a pool the Copier watches, each one shows here with how its copies went.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {events.map((e) => {
        const chain = chainById(e.chainId);
        const k = KIND[e.kind] ?? KIND.swap!;
        const landed = (e.copies.done ?? 0) > 0;
        return (
          <li key={e.id} className="flex items-center gap-3 px-4 py-3">
            <span className="flex w-5 shrink-0 items-center justify-center">
              <RuleGlyph kind={k.glyph} className={landed ? undefined : "text-ink-3"} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{tradeTitle(e)}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-3">
                <span className="inline-flex items-center gap-1" title={chain?.name}>
                  {chain && <ChainLogo chain={chain} size={11} />}
                  <span className={cn("whitespace-nowrap", landed && "text-ink-2")}>
                    <CopiesWords e={e} />
                  </span>
                </span>
                {e.dropped && (
                  <TapTip
                    className="cursor-help text-wait underline decoration-dotted underline-offset-2"
                    tip="Followers past the first reaction waited in a queue, and the trade grew too old to copy."
                  >
                    rest dropped
                  </TapTip>
                )}
                <span className="whitespace-nowrap num">· {e.timeMs ? ago(Number(e.timeMs)) : "—"}</span>
              </p>
            </div>
            {/* its two transactions: the trade on its chain, and the Copier's reaction on Lasna */}
            <div className="flex shrink-0 flex-col items-end gap-1 font-mono text-xs">
              <a
                href={explorerTx(e.chainId, e.tx)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-ink-2 hover:text-signal"
                title={`The trade on ${chain?.name ?? "its chain"}`}
              >
                <Image src="/logos/uniswap.svg" alt="" width={12} height={12} className="size-3" />
                {shortHash(e.tx, 6, 4)}
              </a>
              <a
                href={`${testnet.reactive.explorer}/tx/${e.reactiveTx}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-ink-2 hover:text-signal"
                title={`The Copier's reaction on ${testnet.reactive.name}`}
              >
                <Image src="/logos/reactive-mark.svg" alt="" width={12} height={12} className="size-3" />
                {shortHash(e.reactiveTx, 6, 4)}
              </a>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
