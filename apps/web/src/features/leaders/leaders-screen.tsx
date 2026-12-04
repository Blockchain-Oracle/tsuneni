"use client";
// Leaders (S17): who is doing well on Tsuneni's pools, from what the chain shows, so nobody has to guess an address to
// follow. LPs by PnL to date, traders by a window's PnL at today's price. A row opens the wallet's page; Follow opens
// the Follow dialog right here. Every filter lives in the URL; figures and tied ranks follow the one rule the bot and the
// AI connector use (`@tsuneni/shared` board.ts).

import { boardFigure, tiedRanks } from "@tsuneni/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownIcon, ArrowUpIcon, ArrowUpDownIcon, CheckIcon, ChevronRightIcon, Loader2Icon, Repeat2Icon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { type Address, getAddress } from "viem";
import { InfoTip } from "@/components/marks/info-tip";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { Stopwatch } from "@/components/marks/stopwatch";
import { ChainLogo, Unit } from "@/components/marks/token-pair";
import { WalletPicture } from "@/components/marks/wallet-picture";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { actionTitle } from "@/features/activity/activity-list";
import { useAccountIndex, useIndexStart, useLeaders } from "@/features/data/hooks";
import { FollowDialog } from "@/features/follow/follow-dialog";
import { heldPools } from "@/features/follow/follow";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useNow } from "@/hooks/use-now";
import { asAddress } from "@/lib/address";
import { ago, indexStart, quoteValue, shortHash } from "@/lib/format";
import { type LeaderKind, type LeaderWindow, type LpLeader, type TraderLeader, indexer } from "@/lib/indexer";
import { glyphOf } from "@/lib/rules";
import { cn } from "@/lib/utils";
import { IS_TESTNET, MODE_NAME, chainById, chainList, testnet } from "@/modes/testnet";

const WINDOWS: LeaderWindow[] = ["24h", "7d", "30d", "all"];
export const WINDOW_LABEL: Record<LeaderWindow, string> = { "24h": "24 h", "7d": "7 days", "30d": "30 days", all: "All time" };
/** the board's last filters, so a wallet's "Back to Leaders" returns to the same board */
export const BOARD_KEY = "tsuneni:leaders-q";
/** "in the last 7 days", or nothing for all time: one wording for the board, its empty state and the wallet card */
const WINDOW_SECONDS: Record<LeaderWindow, number> = { "24h": 86_400, "7d": 7 * 86_400, "30d": 30 * 86_400, all: Infinity };
export const inLast = (w: LeaderWindow) => (w === "all" ? "" : `in the last ${WINDOW_LABEL[w].toLowerCase()}`);

const scoreOf = (r: LpLeader | TraderLeader) => ("pnl" in r ? r.pnl : r.result);

type Sort = "pnl" | "value" | "fees" | "volume" | "trades";
export type Row = { wallet: string; label: string | null; score: number; figure: string; rank: number; followers: number; lp?: LpLeader; trader?: TraderLeader };

// one template for the header and every row; the rank and Follow columns are fixed, the wallet takes the rest
export const LP_GRID = "lg:grid-cols-[1.75rem_minmax(0,1fr)_7.5rem_5.5rem_4.5rem_4.5rem_8rem]";
// the trader figure's header ("PnL at today's price") keeps one line, so the header is as tall as the LP board's
export const TRADER_GRID = "lg:grid-cols-[1.75rem_minmax(0,1fr)_10.5rem_5.5rem_4rem_4.5rem_8rem]";

/** A board's rows with their figures and tied ranks, as every surface shows them (`@tsuneni/shared` board.ts). */
export function rankBoard(raw: (LpLeader | TraderLeader)[]): { ranked: Row[]; fig: (x: number) => string } {
  const fig = boardFigure(raw.map(scoreOf));
  const figures = raw.map((r) => fig(scoreOf(r)));
  const ranks = tiedRanks(figures);
  const ranked: Row[] = raw.map((r, i) => ({
    wallet: r.wallet,
    label: r.label,
    score: scoreOf(r),
    figure: figures[i]!,
    rank: ranks[i]!,
    followers: r.followers,
    ...("pnl" in r ? { lp: r } : { trader: r }),
  }));
  return { ranked, fig };
}

export function LeadersScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const kind: LeaderKind = params.get("kind") === "traders" ? "trader" : "lp";
  const window = (WINDOWS.includes(params.get("window") as LeaderWindow) ? params.get("window") : "7d") as LeaderWindow;
  const chainKey = params.get("chain") ?? "all";
  const chain = chainList.find((c) => c.key === chainKey);
  const q = params.get("q") ?? "";
  const sortParam = params.get("sort") as Sort | null;
  const sort: Sort = kind === "lp" ? (sortParam === "value" || sortParam === "fees" ? sortParam : "pnl") : sortParam === "volume" || sortParam === "trades" ? sortParam : "pnl";
  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (v == null || v === "" || (k === "chain" && v === "all") || (k === "window" && v === "7d") || (k === "kind" && v === "lp") || (k === "sort" && v === "pnl")) next.delete(k);
    else next.set(k, v);
    if (k === "kind") {
      next.delete("sort");
      next.delete("dir");
    }
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  };
  // a column's header sorts by it, highest first; pressing the sorted column again flips it (lowest first)
  const dir = params.get("dir") === "asc" ? "asc" : "desc";
  const pickSort = (s: Sort) => {
    const next = new URLSearchParams(params.toString());
    if (s === sort) {
      if (dir === "asc") next.delete("dir");
      else next.set("dir", "asc");
    } else {
      next.delete("dir");
      if (s === "pnl") next.delete("sort");
      else next.set("sort", s);
    }
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  };
  // a wallet's page offers "Back to Leaders" to this same board
  useEffect(() => {
    try {
      sessionStorage.setItem(BOARD_KEY, params.toString());
    } catch {}
  }, [params]);

  const { address: me } = useConnectedWallet();
  const board = useLeaders(kind, { window, chain: chain?.id, me: me || undefined });
  const lpTotal = useLeaders("lp", { chain: chain?.id }).data?.total;
  const traderTotal = useLeaders("trader", { window, chain: chain?.id }).data?.total;
  const d = board.data;

  // figures and ranks over the whole board, as every surface shows them
  const { ranked, fig } = useMemo(() => rankBoard((d?.rows ?? []) as (LpLeader | TraderLeader)[]), [d]);
  // your own place: your row as shown, or past the hundred rows the board sends, the index's rank (tied with a shown
  // row whose figure reads the same)
  const myRow = me ? ranked.find((r) => r.wallet === me.toLowerCase()) : undefined;
  const meScore = d?.me ? scoreOf(d.me as LpLeader | TraderLeader) : null;
  const mine = myRow ?? (d?.me && meScore != null ? { rank: ranked.find((r) => r.figure === fig(meScore))?.rank ?? d.me.rank, figure: fig(meScore), score: meScore } : undefined);
  const meOff = !!me && !!d && !mine;

  const needle = q.trim().toLowerCase();
  const shown = ranked
    .filter((r) => !needle || r.wallet.includes(needle) || (r.label ?? "").toLowerCase().includes(needle))
    .sort((a, b) => {
      const desc =
        sort === "value"
          ? (b.lp?.value ?? 0) - (a.lp?.value ?? 0)
          : sort === "fees"
            ? (b.lp?.fees ?? 0) - (a.lp?.fees ?? 0)
            : sort === "volume"
              ? (b.trader?.volume ?? 0) - (a.trader?.volume ?? 0)
              : sort === "trades"
                ? (b.trader?.trades ?? 0) - (a.trader?.trades ?? 0)
                : b.score - a.score;
      return dir === "asc" ? -desc : desc;
    });
  const pasted = asAddress(q.trim());

  // Follow, from the board: the dialog needs the leader's pools, read from its index once asked
  const [following, setFollowing] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const qc = useQueryClient();
  const openFollow = async (wallet: string) => {
    setOpening(wallet);
    try {
      await qc.fetchQuery({ queryKey: ["account", wallet], queryFn: () => indexer.account(wallet), staleTime: 10_000 });
      setFollowing(wallet);
    } catch {
      toast.error("Couldn't read their positions", { description: "Tsuneni's index didn't answer, so Copy can't list their pools yet.", action: { label: "Try again", onClick: () => openFollow(wallet) } });
    } finally {
      setOpening(null);
    }
  };
  const leaderIdx = useAccountIndex(following ?? "");
  const leaderPools = useMemo(() => heldPools(leaderIdx.data), [leaderIdx.data]);
  const myIdx = useAccountIndex(me ?? "");
  const followed = new Set((myIdx.data?.follows ?? []).filter((f) => f.status !== 5).map((f) => f.leader.toLowerCase()));
  const canFollow = chainList.some((c) => c.copyExecutor);

  // an empty window points at the next wider one with trades
  const wider = kind === "trader" ? WINDOWS[WINDOWS.indexOf(window) + 1] : undefined;
  const widerBoard = useLeaders("trader", { window: wider ?? "all", chain: chain?.id });
  const now = useNow();
  // "Updated" says how fresh the figures are: when the index is behind a chain, that chain's last block is what counts
  const status = useQuery({ queryKey: ["indexer-status"], queryFn: indexer.status, refetchInterval: 10_000 });
  const lastBlocks = status.data ? Object.values(status.data).map((c) => c.block.timestamp) : [];
  const behind = now > 0 && lastBlocks.some((t) => now / 1000 - t > 120);
  const asOf = behind ? Math.min(...lastBlocks) * 1000 : d ? d.now * 1000 : 0;
  const grid = kind === "lp" ? LP_GRID : TRADER_GRID;
  const measure = kind === "lp" ? "PnL to date" : "PnL at today's price";
  // the index's first swap: Mainnet's began 4 Dec, so positions opened before it have no deposit on record (not ranked),
  // and every trader window that reaches past it counts from there
  const since = useIndexStart();
  const reachesBack = since != null && (window === "all" || Date.now() / 1000 - WINDOW_SECONDS[window] < since);
  const indexNote =
    since == null
      ? null
      : kind === "lp"
        ? IS_TESTNET
          ? null
          : `Our index began ${indexStart(since)}: positions opened before it aren't ranked yet.`
        : reachesBack
          ? `Our index began ${indexStart(since)}: ${window === "all" ? "all time counts" : `the last ${WINDOW_LABEL[window].toLowerCase()} count`} from then.`
          : null;
  // a phone keeps the note's first clause and puts the rest behind its tip
  const cut = indexNote ? indexNote.indexOf(": ") : -1;
  const [noteHead, noteTail] = indexNote && cut > 0 ? [indexNote.slice(0, cut), indexNote.slice(cut + 2).replace(/^./, (c) => c.toUpperCase())] : [indexNote, null];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Leaders</h1>
          {asOf > 0 && now > 0 && (
            <span className={cn("text-xs num", behind ? "text-wait" : "text-ink-3")} title={behind ? "The index is behind a chain: figures are as of its last block there" : undefined}>
              {behind ? `As of ${ago(asOf, now)} · index catching up` : `Updated ${ago(asOf, now)}`}
            </span>
          )}
        </div>
        {/* what each board is and what Copy does: LPs and traders are different people doing different things (a phone
            gets the first half in one line; Copy trades says the rest on each row) */}
        <p className="max-w-[72ch] text-sm text-ink-2">
          <span className="sm:hidden">{kind === "lp" ? "LPs provide liquidity, ranked by profit to date." : "Traders swap, ranked by PnL at today's price."}</span>
          <span className="max-sm:hidden">
            {kind === "lp"
              ? "LPs provide liquidity in the pools Tsuneni watches, ranked by profit to date: value and fees against what they put in. Copy one, and your wallet opens the same ranges, at your size."
              : "Traders swap in the pools Tsuneni watches, ranked by how their swaps did at today's price. Copy one, and your wallet makes the same swaps about a second after them, at your size."}
          </span>
        </p>
        {/* where the figures start, above the fold: a window reaching past the index's start shows the same hours */}
        {indexNote && (
          <p className="text-xs text-ink-3">
            <span className="max-sm:hidden">{indexNote}</span>
            <span className="inline-flex items-center gap-1 sm:hidden">
              {noteHead} {noteTail && <InfoTip label="Where the index begins">{noteTail}</InfoTip>}
            </span>
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={kind} onValueChange={(v) => setParam("kind", v === "trader" ? "traders" : "lp")}>
          <TabsList>
            <TabsTrigger value="lp">
              LPs {lpTotal != null && <span className="text-ink-3 num">{lpTotal}</span>}
            </TabsTrigger>
            <TabsTrigger value="trader">
              Traders {traderTotal != null && <span className="text-ink-3 num">{traderTotal}</span>}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        {kind === "trader" ? (
          <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={window} onValueChange={(v) => v && setParam("window", v)} aria-label="Window" className="max-sm:hidden">
            {WINDOWS.map((w) => (
              <ToggleGroupItem key={w} value={w}>
                {w === "all" ? "All" : WINDOW_LABEL[w]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : (
          <span className="px-1 text-xs whitespace-nowrap text-ink-3">
            To date <InfoTip label="Why LPs have no window">An LP&apos;s figure is its whole record: what it holds now, the fees waiting, and what it took out, against what it put in. A window would need what it held at the window&apos;s start.</InfoTip>
          </span>
        )}
        {kind === "trader" && (
          <Select value={window} onValueChange={(v) => setParam("window", v)}>
            <SelectTrigger size="sm" aria-label="Window" className="sm:hidden">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WINDOWS.map((w) => (
                <SelectItem key={w} value={w}>
                  {WINDOW_LABEL[w]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Select value={chainKey} onValueChange={(v) => setParam("chain", v)}>
          <SelectTrigger size="sm" aria-label="Network" className="sm:hidden">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All chains</SelectItem>
            {chainList.map((c) => (
              <SelectItem key={c.key} value={c.key}>
                {c.name.replace(" Sepolia", "")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={chainKey} onValueChange={(v) => v && setParam("chain", v)} aria-label="Network" className="max-sm:hidden">
          <ToggleGroupItem value="all">All chains</ToggleGroupItem>
          {chainList.map((c) => (
            <ToggleGroupItem key={c.key} value={c.key} className="gap-1.5">
              <ChainLogo chain={c} size={12} /> {c.name.replace(" Sepolia", "")}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="relative ml-auto max-sm:w-full">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
          <Input aria-label="Find a wallet" placeholder="Find an address or name" value={q} onChange={(e) => setParam("q", e.target.value)} className="h-8 w-full pl-8 text-sm sm:w-56" />
        </div>
      </div>

      {/* where you stand */}
      {me && d && (mine || meOff) ? (
        <YourPlace
          address={me}
          place={mine ? { rank: mine.rank, total: d.total, figure: mine.figure } : null}
          measure={`${measure}${kind === "trader" ? ` · ${WINDOW_LABEL[window].toLowerCase()}` : ""}`}
          off={kind === "lp" ? "You're not on this board yet: add liquidity in a pool Tsuneni watches." : `No trades from you ${inLast(window) || "yet"}: swap in a pool Tsuneni watches.`}
        />
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="flex min-w-0 flex-col gap-2">
          {board.isError && !d ? (
            <BoardError onRetry={() => board.refetch()} />
          ) : (
            <div className="overflow-hidden rounded-lg border bg-card">
              <div className={cn("hidden items-center gap-x-3 border-b px-4 py-2.5 text-[11px] font-medium tracking-wide text-ink-3 uppercase lg:grid", grid)}>
                <span>#</span>
                <span>Wallet</span>
                <span className="flex items-center justify-end gap-1">
                  <SortHead on={sort === "pnl"} dir={dir} onClick={() => pickSort("pnl")}>
                    {kind === "lp" ? "PnL to date" : "PnL at today's price"}
                  </SortHead>
                  <InfoTip label="How it's worked out" className="normal-case">
                    {kind === "lp"
                      ? "What the wallet's open positions are worth at today's price, plus fees not yet collected, plus everything it withdrew, minus everything it deposited. Each deposit and withdrawal is valued at its own block's price; a re-range's withdraw and re-deposit count as moving, not profit."
                      : `Each wallet's swaps in the window, marked at today's price: USDC received minus USDC paid, plus the ETH it bought minus the ETH it sold at ETH's price now. A copy counts for its copier and a token order for its owner; price movers, Try's funders and the polling bot are left out${d?.leftOut ? ` (${d.leftOut} swaps)` : ""}.`}
                  </InfoTip>
                </span>
                {kind === "lp" ? (
                  <>
                    <SortHead on={sort === "value"} dir={dir} onClick={() => pickSort("value")}>
                      Value
                    </SortHead>
                    <SortHead on={sort === "fees"} dir={dir} onClick={() => pickSort("fees")}>
                      Fees
                    </SortHead>
                  </>
                ) : (
                  <>
                    <SortHead on={sort === "volume"} dir={dir} onClick={() => pickSort("volume")}>
                      Volume
                    </SortHead>
                    <SortHead on={sort === "trades"} dir={dir} onClick={() => pickSort("trades")}>
                      Trades
                    </SortHead>
                  </>
                )}
                <span className="text-right">Copiers</span>
                <span />
              </div>
              {!d ? (
                <BoardSkeleton />
              ) : !ranked.length ? (
                <BoardEmpty
                  kind={kind}
                  window={window}
                  chainName={chain?.name ?? MODE_NAME}
                  wider={wider && widerBoard.data?.total ? { window: wider, total: widerBoard.data.total } : null}
                  onWider={(w) => setParam("window", w)}
                />
              ) : !shown.length ? (
                <Empty className="py-10">
                  <EmptyHeader>
                    <EmptyTitle>No wallet on this board matches</EmptyTitle>
                    <EmptyDescription>
                      {pasted ? (
                        <Link href={`/account/${pasted}?from=leaders`} className="text-signal hover:underline">
                          Open {shortHash(pasted)}&apos;s page
                        </Link>
                      ) : (
                        <button type="button" className="text-signal hover:underline" onClick={() => setParam("q", null)}>
                          Clear the search
                        </button>
                      )}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <ul className="divide-y">
                  {shown.map((r) => (
                    <BoardRow
                      key={r.wallet}
                      r={r}
                      grid={grid}
                      you={!!me && r.wallet === me.toLowerCase()}
                      follow={
                        !canFollow || (me && r.wallet === me.toLowerCase())
                          ? null
                          : followed.has(r.wallet)
                            ? { state: "following", href: `/account/${me}?tab=following` }
                            : { state: opening === r.wallet ? "opening" : "follow", onClick: () => openFollow(r.wallet) }
                      }
                    />
                  ))}
                </ul>
              )}
            </div>
          )}
          <BoardFooter kind={kind} window={window} canFollow={canFollow} />
        </div>
        <LatestActions chainId={chain?.id} />
      </div>

      {following && leaderIdx.data && <FollowDialog leader={following as Address} leaderPools={leaderPools} prefer={kind === "trader" ? "swaps" : "positions"} onClose={() => setFollowing(null)} />}
    </div>
  );
}

/** What the figures are, and why a network without copy trading has no Follow. */
export function BoardFooter({ kind, window, canFollow }: { kind: LeaderKind; window: LeaderWindow; canFollow: boolean }) {
  return (
    <p className="text-xs text-ink-3">
      {kind === "lp" ? "PnL to date in USDC, over each wallet's positions in the pools Tsuneni watches" : `PnL at today's price in USDC, over each wallet's swaps in the pools Tsuneni watches${window === "all" ? ", all time" : ` ${inLast(window)}`}`} · tied figures share a rank
      {!canFollow && " · Copy opens here once copy trading reaches this network"}
    </p>
  );
}

/** Your wallet's place on the board, or what puts it there. */
export function YourPlace({ address, place, measure, off }: { address: string; place: { rank: number; total: number; figure: string } | null; measure: string; off: string }) {
  return place ? (
    <Link href={`/account/${address}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-signal/30 bg-signal-soft/50 px-4 py-2.5 text-sm hover:bg-signal-soft">
      <WalletPicture address={address} size={22} />
      <span className="font-medium">You</span>
      <span className="num text-ink-2">
        #{place.rank} of {place.total}
      </span>
      <span className={cn("num font-medium", place.figure.startsWith("+") ? "text-up" : place.figure.startsWith("−") ? "text-down" : "")}>{place.figure} USDC</span>
      <span className="text-ink-3">{measure}</span>
      <span className="ml-auto inline-flex items-center gap-1 text-xs text-ink-2">
        Your page <ChevronRightIcon className="size-3.5" />
      </span>
    </Link>
  ) : (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-4 py-2.5 text-sm">
      <WalletPicture address={address} size={22} />
      <span className="text-ink-2">{off}</span>
      <Button asChild size="sm" variant="outline" className="ml-auto">
        <Link href="/pools">Pools</Link>
      </Button>
    </div>
  );
}

/** The board while it loads: rows in the shape they'll take. */
export function BoardSkeleton() {
  return (
    <ul className="divide-y">
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="flex items-center gap-3 px-4 py-3">
          <Skeleton className="size-6 rounded-full" />
          <Skeleton className="size-8 rounded-full" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="ml-auto h-4 w-20" />
        </li>
      ))}
    </ul>
  );
}

/** The index isn't answering: the board's own frame, a line, and a retry. */
export function BoardError({ onRetry }: { onRetry: () => void }) {
  return (
    <Empty className="rounded-lg border bg-card py-12">
      <EmptyHeader>
        <EmptyTitle>The index isn&apos;t answering</EmptyTitle>
        <EmptyDescription>The board fills in once it&apos;s back.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      </EmptyContent>
    </Empty>
  );
}

/** Nobody on the board: the wider window that has traders, or the way onto it. */
export function BoardEmpty({ kind, window, chainName, wider, onWider }: { kind: LeaderKind; window: LeaderWindow; chainName: string; wider: { window: LeaderWindow; total: number } | null; onWider: (w: LeaderWindow) => void }) {
  return (
    <Empty className="py-12">
      <EmptyHeader>
        <EmptyTitle>{kind === "lp" ? "No LPs yet" : window === "all" ? "No trades yet" : `No trades ${inLast(window)}`}</EmptyTitle>
        <EmptyDescription>
          {kind === "lp"
            ? `Nobody holds a position in the pools Tsuneni watches on ${chainName} yet.`
            : wider
              ? `${wider.total} trader${wider.total === 1 ? "" : "s"} ${inLast(wider.window) || "in all"}.`
              : "No swaps in the pools Tsuneni watches in this window."}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        {kind === "trader" && wider ? (
          <Button size="sm" variant="outline" onClick={() => onWider(wider.window)}>
            See {WINDOW_LABEL[wider.window].toLowerCase()}
          </Button>
        ) : (
          <Button asChild size="sm" variant="outline">
            <Link href="/pools">Pools</Link>
          </Button>
        )}
      </EmptyContent>
    </Empty>
  );
}

function SortHead({ on, dir, onClick, children }: { on: boolean; dir: "asc" | "desc"; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      title={on ? (dir === "asc" ? "Lowest first: press for highest first" : "Highest first: press for lowest first") : "Sort by this, highest first"}
      className={cn("inline-flex items-center justify-end gap-1 text-right leading-tight whitespace-nowrap uppercase hover:text-foreground", on && "text-foreground")}
    >
      {children}
      {on ? dir === "asc" ? <ArrowUpIcon className="size-3" aria-label="lowest first" /> : <ArrowDownIcon className="size-3" aria-label="highest first" /> : <ArrowUpDownIcon className="size-3 opacity-40" aria-hidden />}
    </button>
  );
}

export type FollowState = { state: "following"; href: string } | { state: "follow" | "opening"; onClick: () => void } | null;

export function BoardRow({ r, grid, you, follow }: { r: Row; grid: string; you: boolean; follow: FollowState }) {
  const href = `/account/${r.wallet}?from=leaders`;
  const tone = r.score > 0 && r.figure.startsWith("+") ? "text-up" : r.figure.startsWith("−") ? "text-down" : "text-ink-2";
  const lp = r.lp;
  const t = r.trader;
  // a no-break space keeps "2 followers" whole when the phone's line wraps
  const n = (x: number, one: string, many = `${one}s`) => `${x}\u00a0${x === 1 ? one : many}`;
  // the facts the columns don't carry: on a desktop beside the columns, on a phone all of them in one line
  const wide = lp
    ? [lp.open ? n(lp.open, "open position") : "no open positions", lp.rules ? `${n(lp.rules, "rule")} live` : null]
    : t
      ? [[t.buys ? n(t.buys, "buy") : null, t.sells ? n(t.sells, "sell") : null].filter(Boolean).join(" · "), t.copiesLanded ? `${n(t.copiesLanded, "copy", "copies")} landed` : null]
      : [];
  // a phone's line is short: positions, rules and followers for an LP, trades and followers for a trader (value, fees
  // and volume are on the wallet's page)
  const narrow = lp
    ? [lp.open ? n(lp.open, "position") : "no\u00a0positions", lp.rules ? n(lp.rules, "rule") : null, r.followers ? n(r.followers, "copier") : null]
    : t
      ? [n(t.trades, "trade"), r.followers ? n(r.followers, "copier") : null]
      : [];
  return (
    <li className={cn("group relative grid grid-cols-[1.5rem_minmax(0,1fr)_auto_auto] items-center gap-x-3 px-4 py-3 hover:bg-muted/40 max-sm:grid-cols-[1.5rem_minmax(0,1fr)_auto] max-sm:gap-y-1.5", grid, you && "bg-signal-soft/30")}>
      {/* a phone stacks the figure over Copy trades in the last column: rank and wallet span both lines */}
      <Rank n={r.rank} className="max-sm:row-span-2" />
      <Link href={href} className="flex min-w-0 items-center gap-3 outline-none max-sm:row-span-2 after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset">
        <WalletPicture address={r.wallet} size={30} />
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            <span className={cn("truncate leading-5 font-medium", r.label ? "text-[15px]" : "font-mono text-[13px]")}>
                            {r.label ?? shortHash(getAddress(r.wallet))}
            </span>
            {you && <span className="rounded-sm bg-signal-soft px-1.5 py-0.5 text-[11px] font-medium text-signal">You</span>}
          </span>
          {/* a named wallet's address sits on this line, so the name keeps the first line whole beside Copy trades */}
          <span className="line-clamp-2 block text-xs text-ink-3 lg:hidden">
            {r.label && <span className="font-mono max-sm:hidden">{shortHash(getAddress(r.wallet))}&nbsp;· </span>}
            {narrow.filter(Boolean).join("\u00a0· ")}
          </span>
          <span className="hidden text-xs text-ink-3 lg:line-clamp-2">
            {r.label && <span className="font-mono">{shortHash(getAddress(r.wallet))} · </span>}
            {wide.filter(Boolean).join(" · ")}
          </span>
        </span>
      </Link>
      <span className={cn("text-right text-sm font-medium num max-sm:col-start-3 max-sm:row-start-1 max-sm:self-end", tone)}>
        {r.figure}
        <Unit symbol="USDC" size={11} className="ml-1 text-[11px] font-normal text-ink-3 max-sm:hidden" />
      </span>
      {lp ? (
        <>
          <span className="hidden text-right text-sm num lg:block">{quoteValue(lp.value)}</span>
          <span className="hidden text-right text-sm text-ink-2 num lg:block">{lp.fees >= 0.005 ? quoteValue(lp.fees) : <span className="text-ink-3">0.00</span>}</span>
        </>
      ) : t ? (
        <>
          <span className="hidden text-right text-sm num lg:block">{quoteValue(t.volume)}</span>
          <span className="hidden text-right text-sm num lg:block" title={`${t.buys} buys · ${t.sells} sells`}>
            {t.trades}
          </span>
        </>
      ) : null}
      <span className={cn("hidden text-right text-sm num lg:block", !r.followers && "text-ink-3")}>{r.followers}</span>
      <span className="flex justify-end max-sm:col-start-3 max-sm:row-start-2 max-sm:self-start">
        {follow?.state === "following" ? (
          <Button asChild size="sm" variant="ghost" className="relative z-10 text-ink-2">
            <Link href={follow.href} title="Edit, pause or stop it in your Copying tab">
              <CheckIcon data-icon="inline-start" /> Copying
            </Link>
          </Button>
        ) : follow ? (
          <Button size="sm" variant="outline" className="relative z-10" onClick={follow.onClick} disabled={follow.state === "opening"}>
            {follow.state === "opening" ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <Repeat2Icon data-icon="inline-start" />} Copy trades
          </Button>
        ) : null}
      </span>
    </li>
  );
}

/** Ranks 1–3 on a disc (the first in ink: the brand colour belongs to rules), the rest as plain numbers. */
function Rank({ n, className }: { n: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex size-6 items-center justify-center rounded-full font-mono text-xs font-medium",
        className,
        n === 1 ? "bg-foreground text-background" : n <= 3 ? "bg-muted text-foreground" : "text-ink-3",
      )}
    >
      {n}
    </span>
  );
}

/** The latest reactions anyone's rules got, each with its seconds and its proof: what following a wallet sets running. */
function LatestActions({ chainId }: { chainId?: number }) {
  const q = useQuery({ queryKey: ["recent"], queryFn: indexer.recent, refetchInterval: 30_000 });
  const now = useNow();
  return (
    <section className="flex flex-col gap-2 self-start rounded-lg border bg-card p-4">
      <h2 className="text-sm font-semibold">Latest rule actions</h2>
      <p className="-mt-1 text-xs text-ink-3">Anyone&apos;s rules, each about a second after its swap</p>
      {q.data ? (
        q.data.some((a) => !chainId || a.chainId === chainId) ? (
          <ul className="-mx-2 flex flex-col">
            {q.data.filter((a) => !chainId || a.chainId === chainId).slice(0, 6).map((a) => {
              const chain = chainById(a.chainId);
              const rule = a.rule ?? undefined;
              const p = a.proof;
              return (
                <li key={a.id}>
                  <Link href={`/account/${a.owner ?? testnet.demoWallet}?action=${a.id}`} className="flex items-center gap-2.5 rounded-md px-2 py-2 hover:bg-muted/50">
                    <RuleGlyph kind={rule ? glyphOf(rule) : "keep"} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] leading-snug">{actionTitle(a, rule).replace("your order", "its order") /* anyone's rule, not yours */}</span>
                      <span className="block truncate text-[11px] text-ink-3 num">
                        {[chain?.name.replace(" Sepolia", ""), a.owner ? shortHash(getAddress(a.owner)) : null, a.callbackTimeMs && now ? ago(Number(a.callbackTimeMs), now) : null].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {p?.latencyMs ? <Stopwatch ms={Number(p.latencyMs)} precision={p.precision} legs={[true, true, true]} className="items-end" /> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-ink-2">No rule has acted{chainId ? ` on ${chainById(chainId)?.name ?? "this chain"}` : ""} lately.</p>
        )
      ) : q.isError ? (
        <p className="text-sm text-ink-2">Can&apos;t reach the index right now · retrying</p>
      ) : (
        <Skeleton className="h-48 w-full" />
      )}
      <Link href="/status" className="mt-1 inline-flex items-center gap-1 text-xs text-ink-2 hover:text-foreground">
        All of them on Status <ChevronRightIcon className="size-3" />
      </Link>
    </section>
  );
}
