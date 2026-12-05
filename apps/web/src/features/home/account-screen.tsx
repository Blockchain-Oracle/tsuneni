"use client";

import { TapTip } from "@/components/marks/info-tip";
import { useQueries } from "@tanstack/react-query";
import { ArrowRightIcon, CheckIcon, ChevronDownIcon, CopyIcon, ExternalLinkIcon, EyeIcon, PlusIcon, Repeat2Icon, ScaleIcon, SearchIcon, ShieldIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryFlag } from "@/hooks/use-query-flag";
import { useLandOn } from "@/hooks/use-land-on";
import { useMemo, useRef, useState } from "react";
import { isNotable, useSeen } from "@/features/notifications/seen";
import { toast } from "sonner";
import { type Address, formatEther } from "viem";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { FundsCard } from "@/features/try/funds-checklist";
import { OpenPresetDialog } from "@/features/try/open-preset";
import { type RuleCall, RuleControls, RuleTxDialog } from "@/features/position/rule-controls";
import { useRenewTestRules } from "@/features/try/use-renew-test-rules";
import { KeepItDialog } from "@/features/try/keep-it";
import { CollectAllDialog } from "@/features/position/collect-all";
import { ProtectAllDialog } from "@/features/position/protect-all";
import { useMounted } from "@/hooks/use-mounted";
import { readTestWallet, testWalletAddress } from "@/lib/test-wallet";
import { isTestWallet } from "@/features/try/way-in";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { LiveDot, StatusChip } from "@/components/marks/status-chip";
import { ChainLogo, Unit } from "@/components/marks/token-pair";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Pager, usePaged } from "@/components/ui/pager";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ActivityList } from "@/features/activity/activity-list";
import { chainKeyOf, useAccountIndex, useBudgets, useLeaders, useLivePositions, useOwnedIds, useWallet, valued } from "@/features/data/hooks";
import { WalletPicture } from "@/components/marks/wallet-picture";
import { MoneyPanel } from "@/features/home/money-panel";
import { TokensTab } from "@/features/tokens/tokens-tab";
import { DemoTrade } from "@/features/follow/demo-trade";
import { FollowDialog } from "@/features/follow/follow-dialog";
import { heldPools } from "@/features/follow/follow";
import { FollowingTab } from "@/features/follow/following-tab";
import { LeaderFigures, LeaderTrades, isLeaderView, useLeader } from "@/features/follow/leader-view";
import { TraderFigures, WalletTrades } from "@/features/leaders/wallet-trades";
import { BackToLeaders, WalletPnl } from "@/features/leaders/wallet-pnl";
import { V3List } from "@/features/v3/move-from-v3";
import { readV3Positions } from "@/features/v3/v3";
import { BudgetDialog } from "@/features/money/budget-dialog";
import { PositionRow, PositionRowSkeleton, ROW_GRID, ReplacedRow } from "@/features/home/position-row";
import { pnlOf } from "@/features/position/pnl";
import { WALLET_TABS, walletTabHref } from "@/lib/address";
import type { BudgetLine } from "@/lib/chain";
import { chargePerAction, amount as fmt, quoteValue, shortHash, signedQuote } from "@/lib/format";
import { type ActionRow, indexer, type RuleRow, type TraderLeader } from "@/lib/indexer";
import { frameFor } from "@/lib/price";
import { describe, glyphOf, groupLadders, NEEDS_YOU, outcome, stateLabel, stateOf, stateRank, stateTone, stopWhy } from "@/lib/rules";
import { cn } from "@/lib/utils";
import { useMoreRight } from "@/hooks/use-more-right";
import { chainById, chainList, explorerAddress, IS_TESTNET, POOL_TAG, poolOn, testnet } from "@/modes/testnet";

/** "Not seeing a position?": show any position by its id on either chain. `unlisted` names the chains whose explorer
 *  refuses to list a wallet's positions (Base's sits behind a bot check): there only the pools Tsuneni watches are listed. */
function Lookup({ unlisted }: { unlisted: string[] }) {
  const router = useRouter();
  const [chain, setChain] = useState<string>(testnet.chains.base.key);
  const [id, setId] = useState("");
  const ok = /^\d+$/.test(id.trim());
  return (
    <form
      className="flex flex-wrap items-center gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) router.push(`/positions/v4/${chain}/${id.trim()}`);
      }}
    >
      <span className="text-ink-3">
        Not seeing a position?
        {unlisted.length > 0 && <> One outside the pools Tsuneni watches on {unlisted.join(" or ")} isn&apos;t listed: show it by its id.</>}
      </span>
      <ToggleGroup type="single" size="sm" variant="outline" spacing={0} value={chain} onValueChange={(v) => v && setChain(v)} aria-label="Chain">
        {chainList.map((c) => (
          <ToggleGroupItem key={c.key} value={c.key} className="gap-1.5 px-2 text-xs" aria-label={c.name}>
            <ChainLogo chain={c} size={12} /> {c.name.replace(" Sepolia", "")}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Input value={id} onChange={(e) => setId(e.target.value)} inputMode="numeric" placeholder="Position id" aria-label="Position id" className="h-7 w-32 font-mono text-xs" />
      <Button type="submit" size="sm" variant="outline" disabled={!ok}>
        Show
      </Button>
    </form>
  );
}

/** A strip figure's unit: beside the figure from md up; on a phone's three columns it sits under every figure alike
 *  (beside, "61.62" broke its USDC onto a second line while "0.05 USDC" fit). */
const KPI_UNIT = "mt-0.5 block font-sans text-xs font-normal tracking-normal text-ink-3 md:mt-0 md:ml-1.5 md:inline md:text-sm";

export function AccountScreen({ address }: { address: string }) {
  const { address: me, connector } = useConnectedWallet();
  const mine = !!me && me.toLowerCase() === address.toLowerCase();
  const isDemo = address.toLowerCase() === testnet.demoWallet.toLowerCase();
  const idx = useAccountIndex(address);
  const owned = useOwnedIds(address);
  const wallets = useWallet(address);
  const budgets = useBudgets(address);
  const [showClosed, setShowClosed] = useState(false);
  const [chainFilter, setChainFilter] = useState<string>("all");
  const [settling, setSettling] = useState<BudgetLine | null>(null);
  // "?open=1" opens the preset on arrival (Try's Continue)
  const [opening, setOpening] = useQueryFlag("open");
  // ?tab=rules|activity opens that tab (the bell's "All activity" lands here); the "away" line switches it too
  const search = useSearchParams();
  const tabParam = search.get("tab");
  // a link that answers with a tab (#wallet-tabs) lands on the tabs, below the fold, once the page settles
  useLandOn(WALLET_TABS, tabParam);
  // opened from the Leaders board: a way back to it
  const fromLeaders = search.get("from") === "leaders";
  // no ?tab: the page's own default (Positions, or Trades for a leader's page, known once its data is in)
  // "following" is the Copying tab's old name, kept for links already shared
  const tabFor = (p: string | null) => (p === "following" ? "copying" : p === "orders" ? "rules" : p === "positions" || p === "rules" || p === "activity" || p === "tokens" || p === "copying" || p === "trades" || p === "swaps" ? p : null);
  const [tab, setTab] = useState(tabFor(tabParam));
  // a link to this page with another ?tab (the bell, ⌘K) switches it while the page stays open
  const [tabFrom, setTabFrom] = useState(tabParam);
  if (tabParam !== tabFrom) {
    setTabFrom(tabParam);
    setTab(tabFor(tabParam));
  }
  // what your rules did since you last looked (the bell's mark): on top, for a returning visitor (J7)
  const [seen, markSeen] = useSeen(address);
  const notable = (idx.data?.actions ?? []).filter(isNotable);
  const away = mine ? notable.filter((a) => Number(a.callbackTimeMs ?? 0) > seen) : [];
  const testWallet = isTestWallet(connector);
  const mountedHere = useMounted();
  const storedTest = mountedHere ? readTestWallet() : null;
  // not kept yet, or kept while a Move was still bridging into it (its arrival is still there)
  const strayTest = storedTest && (!storedTest.keptAt || storedTest.transitAt) ? testWalletAddress() : null;
  const [keeping, setKeeping] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [protecting, setProtecting] = useState(false);
  // "?copy=1" opens Copy on arrival (the AI connector's, the agent's and the bot's Copy links); "?follow=1" is its old
  // name, kept for links already sent
  const [copyFlag, setCopyFlag] = useQueryFlag("copy");
  const [followFlag, setFollowFlag] = useQueryFlag("follow");
  const followAsked = copyFlag || followFlag;
  const setFollowing = (on: boolean) => {
    setFollowFlag(false);
    setCopyFlag(on);
  };
  // a token order's Pause / Resume / Delete, kept with the page so its done state outlives the row
  const [ruleTx, setRuleTx] = useState<{ call: RuleCall; r: RuleRow; name: string } | null>(null);
  // a test wallet's visit renews its rules near expiry (they lapse a week after the last visit)
  useRenewTestRules(address, idx.data?.rules, mine && testWallet);

  // positions: what the wallet holds now (Blockscout) plus what our index knows it owns
  const keys = useMemo(() => {
    const set = new Map<string, { chainId: number; tokenId: string }>();
    owned.forEach((q, i) => {
      const chain = chainList[i]!;
      q.data?.forEach((id) => set.set(`${chain.id}-${id}`, { chainId: chain.id, tokenId: id.toString() }));
    });
    idx.data?.positions
      .filter((p) => p.state === "open")
      .forEach((p) => set.set(`${p.chainId}-${p.tokenId}`, { chainId: p.chainId, tokenId: p.tokenId }));
    return [...set.values()];
  }, [owned, idx.data]);
  const lives = useLivePositions(keys);
  const rows = lives
    .map((q) => q.data)
    .filter((l): l is NonNullable<typeof l> => !!l && !!l.owner && l.owner.toLowerCase() === address.toLowerCase())
    .map(valued);
  const openRows = rows.filter((v) => v.live.liquidity > 0n);
  // positions a rule is watching now (today's Executor): these lead the list, then in range, then by value
  const watchedKeys = useMemo(
    () =>
      new Set(
        (idx.data?.rules ?? [])
          .filter((r) => r.tokenId && r.tokenId !== "0" && ["watching", "mirroring"].includes(stateOf(r)) && r.executor.toLowerCase() === chainById(r.chainId)?.executor.toLowerCase())
          .map((r) => `${r.chainId}-${r.tokenId}`),
      ),
    [idx.data?.rules],
  );
  const guarded = (v: (typeof openRows)[number]) => watchedKeys.has(`${v.live.chain.id}-${v.live.tokenId}`);
  const open = [...openRows].sort(
    (a, b) => Number(guarded(b)) - Number(guarded(a)) || Number(!!b.frame) - Number(!!a.frame) || Number(b.inRange) - Number(a.inRange) || (b.value ?? 0) - (a.value ?? 0),
  );
  // Positions: a filter (with rules, out of range) and a search (pair, fee, chain or #id), six a page
  const [rangeFilter, setRangeFilter] = useState<"all" | "ruled" | "out">("all");
  const [posQuery, setPosQuery] = useState("");
  // Uniswap v3 positions this wallet holds in our tokens: each can move to v4 with rules
  const v3 = useQueries({
    queries: chainList.map((c) => ({ queryKey: ["v3", c.id, address.toLowerCase()], queryFn: () => readV3Positions(c, address as Address), staleTime: 30_000 })),
  });
  const needle = posQuery.trim().toLowerCase().replace(/^#/, "");
  const shown = open.filter(
    (v) =>
      (chainFilter === "all" || v.live.chain.key === chainFilter) &&
      (rangeFilter === "all" || (rangeFilter === "ruled" ? guarded(v) : !!v.frame && !v.inRange)) &&
      (!needle ||
        [v.live.tokenId.toString(), v.frame ? `${v.frame.base.symbol}/${v.frame.quote.symbol}` : "", v.live.chain.name, `${v.live.poolKey.fee / 10_000}%`].some((x) => x.toLowerCase().includes(needle))),
  );
  const posPage = usePaged(shown, 6, { resetOn: `${rangeFilter}-${needle}-${chainFilter}` });
  const emptied = rows.filter((v) => v.live.liquidity === 0n);
  const replaced = (idx.data?.positions ?? []).filter((p) => p.state === "replaced" && p.replacedBy);
  // which chains' explorers didn't answer (Base's Blockscout refuses browsers behind its bot check): the index's list
  // of positions in our pools stands in (partial), or with the index down too, the lookup failed
  const lookupDown = chainList.filter((_, i) => owned[i]?.data?.partial).map((c) => c.name);
  const lookupFailed = lookupDown.length > 0;
  // neither the explorer nor the index answered: the list is unknown for now, said as a passing outage
  const lookupError = chainList.filter((_, i) => owned[i]?.isError && !owned[i]?.data).map((c) => c.name);
  // the chains that did answer: a failed lookup is never read as "no positions"
  const answered = chainList.filter((c) => !lookupError.includes(c.name)).map((c) => c.name);
  // positions whose live read failed (an RPC down or rate-limited): named by chain, never silently missing
  const unreadable = chainList
    .map((c) => ({ chain: c, n: lives.filter((q, i) => q.isError && !q.data && keys[i]?.chainId === c.id).length }))
    .filter((x) => x.n > 0);
  const positionsLoading = owned.some((q) => q.isLoading) || lives.some((q) => q.isLoading) || idx.isLoading;

  // PnL per row: deposits and withdrawals across each position's lineage
  const flows = useQueries({
    queries: chainList.map((c) => {
      const ids = open.filter((v) => v.live.chain.id === c.id && v.frame).map((v) => v.live.tokenId.toString());
      return { queryKey: ["flows", c.id, ids.join(",")], queryFn: () => indexer.flows(c.id, ids), enabled: ids.length > 0, staleTime: 30_000 };
    }),
  });
  const pnlFor = (v: (typeof open)[number]) => {
    const i = chainList.findIndex((c) => c.id === v.live.chain.id);
    const f = flows[i]?.data?.[v.live.tokenId.toString()];
    return f && v.frame && v.value != null && v.fees != null ? pnlOf(f, v.frame, v.value, v.fees) : null;
  };
  // the strip's totals: PnL across open positions (each over its lineage), and what rules' actions have cost
  const pnls = open.map((v) => pnlFor(v));
  const pnlKnown = pnls.filter((x) => x != null);
  const flowsLoading = flows.some((q) => q.isLoading);
  // no open positions: nothing gained or lost (once we know there are none); while flows load: unknown. A position with
  // no deposit on record is left out and counted under the figure ("14 of 20"), the same sum the AI card and bot show
  const totalPnl =
    !positionsLoading && open.length === 0 ? 0 : positionsLoading || flowsLoading || !pnlKnown.length ? null : pnlKnown.reduce((sum, x) => sum + x.pnl, 0);
  const pnlPartial = totalPnl != null && pnlKnown.length < open.length;
  // every action's cost (the indexer's totals), not only the latest 40 listed
  const gasSpent = idx.data?.totals
    ? idx.data.totals.reduce((sum, t) => sum + BigInt(t.charged || "0"), 0n)
    : (idx.data?.actions ?? []).reduce((sum, a) => sum + (a.charged ? BigInt(a.charged) : 0n), 0n);

  // the index down with nothing cached: rules, activity and PnL are unknown, never "none"
  const indexDown = !idx.data && (idx.isError || idx.failureCount > 0);
  const rules = (idx.data?.rules ?? []).filter((r) => stateOf(r) !== "deleted");
  const liveRules = rules.filter((r) => ["watching", "mirroring", "waiting", "arrival"].includes(stateOf(r)));
  // "on watch" means watching now: a next step waiting for its exit (or an arrival) isn't yet, as the position page counts
  const onWatch = rules.filter((r) => ["watching", "mirroring"].includes(stateOf(r)));
  // a stop that needs the person: its position is still open here (permission revoked, sold, or failing);
  // rules stopped because their position was closed on purpose stay in the Rules tab, not in red on top
  // "open" means the wallet holds it now (the live reads behind the table), not the index's last word
  const openHere = new Set(open.map((v) => `${v.live.chain.id}-${v.live.tokenId}`));
  // every rule that no longer acts and needs its owner: stopped on a position still held, or one the Watcher stopped
  // calling (failed too often, expired, its pool's list full), position or order
  const isOrder = (r: RuleRow) => !r.tokenId || r.tokenId === "0";
  const stoppedNeedingYou = rules.filter((r) => {
    const st = stateOf(r);
    if (!NEEDS_YOU.includes(st)) return false;
    return st !== "stopped" ? isOrder(r) || openHere.has(`${r.chainId}-${r.tokenId}`) : openHere.has(`${r.chainId}-${r.tokenId}`);
  });
  // the Rules tab: everything that isn't over (live, paused, needing you), and stops on closed positions for the record
  // the Orders tab: orders that aren't on a position (a position's rules show on its row and its page), everything not
  // over (live, paused, needing you)
  const listedRules = rules.filter((r) => isOrder(r) && !["completed", "retired"].includes(stateOf(r)) && (chainFilter === "all" || chainById(r.chainId)?.key === chainFilter));
  const liveOrders = liveRules.filter(isOrder);
  const frameOf = (r: RuleRow) => {
    const chain = chainById(r.chainId);
    const pool = chain && r.actionPool ? poolOn(chain, r.actionPool) : undefined;
    return chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
  };
  const rulesFor = (chainId: number, tokenId: bigint) =>
    rules.filter((r) => r.chainId === chainId && r.tokenId === tokenId.toString() && r.executor.toLowerCase() === chainById(chainId)?.executor.toLowerCase());
  const priced = open.filter((v) => v.value != null);
  const unpriced = open.length - priced.length;
  const value = priced.reduce((s, v) => s + (v.value ?? 0), 0);
  const fees = priced.reduce((s, v) => s + (v.fees ?? 0), 0);
  const outOfRange = open.filter((v) => v.frame && !v.inRange);
  const unguarded = indexDown ? [] : outOfRange.filter((v) => !rulesFor(v.live.chain.id, v.live.tokenId).some((r) => stateOf(r) === "watching"));
  // gas owed holds back a contract's next action for this wallet, so it needs you where a rule still runs: the current
  // contracts, or an older one with a live rule. A debt on a retired contract stays in the money panel, not on top
  const runsOn = new Set(liveRules.map((r) => `${r.chainId}:${r.executor.toLowerCase()}`));
  const owing = budgets.flatMap((q) => q.data ?? []).filter((b) => b.owed > 0n && (b.current || runsOn.has(`${b.chain.id}:${b.executor.toLowerCase()}`)));
  const needCount = unguarded.length + stoppedNeedingYou.length + owing.length;
  const needKinds = [unguarded.length, stoppedNeedingYou.length, owing.length].filter((n) => n > 0).length;
  const actions = idx.data?.actions ?? [];
  // a Rebalance the contract paused because it sold all its cap allows (CAP_SPENT, reason 42): its last action says so
  const capSpent = new Set(
    rules
      .filter((r) => stateOf(r) === "paused")
      .filter((r) => actions.find((a) => a.ruleKey === r.id)?.reason === 42)
      .map((r) => r.id),
  );
  // Activity's older pages (the index sends the latest 40 with the account; the totals say how many there are)
  const totalActions = idx.data?.totals ? idx.data.totals.reduce((n, t) => n + t.count, 0) : actions.length;
  const [actKind, setActKind] = useState<"all" | "acted" | "skipped" | "yours">("all");
  const [older, setOlder] = useState<{ rows: ActionRow[]; loading: boolean; end: boolean; error: boolean }>({ rows: [], loading: false, end: false, error: false });
  const showOlder = async () => {
    const all = actions.concat(older.rows);
    // by callback time, then id (the index's order): the two chains' block numbers don't compare, and rows can share
    // a millisecond, so the cursor is the last row's time and id
    const last = all.reduce<ActionRow | undefined>((m, a) => {
      if (!m) return a;
      const [ta, tm] = [BigInt(a.callbackTimeMs ?? "0"), BigInt(m.callbackTimeMs ?? "0")];
      return ta < tm || (ta === tm && a.id < m.id) ? a : m;
    }, undefined);
    setOlder((o) => ({ ...o, loading: true, error: false }));
    try {
      const rows = await indexer.actionsBefore(address, last ? `${last.callbackTimeMs ?? "0"}:${last.id}` : "0");
      const seenIds = new Set(all.map((a) => a.id));
      setOlder((o) => ({ rows: o.rows.concat(rows.filter((a) => !seenIds.has(a.id))), loading: false, end: rows.length === 0, error: false }));
    } catch {
      setOlder((o) => ({ ...o, loading: false, error: true }));
    }
  };
  const perAction = Object.fromEntries(chainList.map((c) => [c.id, chargePerAction(actions, c.id)]));
  // copy trading: the pools this wallet holds positions in (the Follow modal starts there), who follows it, whom it follows
  const leaderPools = heldPools(
    idx.data,
    open.map((v) => ({ chainId: v.live.chain.id, tokenId: v.live.tokenId, poolId: v.live.poolId })),
  );
  const followedBy = idx.data?.followedBy ?? 0;
  const liveLeaders = new Set((idx.data?.follows ?? []).filter((f) => f.status !== 5).map((f) => f.leader.toLowerCase())).size;
  const canFollow = !mine && chainList.some((c) => c.copyExecutor);
  // the viewer already follows this wallet: the header says so and leads to their Following tab (Edit, Pause, Stop)
  const myIdx = useAccountIndex(canFollow && me ? me : "");
  const followingThem = (myIdx.data?.follows ?? []).some((f) => f.leader.toLowerCase() === address.toLowerCase() && f.status !== 5);
  const isDemoTrader = !!testnet.demoLeader && address.toLowerCase() === testnet.demoLeader.toLowerCase();
  // a wallet others follow and that holds no position reads as a leader: its figures, and its trades first
  const lead = useLeader(address, !mine);
  const onLpBoard = !!useLeaders("lp", { me: address }).data?.me;
  // the same query WalletPnl reads (shared cache): a trader's card below carries its PnL
  const traderRow = useLeaders("trader", { window: "all", me: address }).data?.me as TraderLeader | null | undefined;
  const onTraderBoard = !!traderRow;
  // on a board, the PnL card below carries this wallet's PnL (an LP's to date, closed positions too; a trader's swaps):
  // one PnL a page, never a positions "0.00" above a trader's real figure
  const showPnl = !onLpBoard && !(onTraderBoard && !mine && open.length === 0);
  const leaderView = isLeaderView({ mine, openPositions: open.length, positionsLoading, followedBy, lead: lead.data });
  const showTrades = !mine && (leaderView || (lead.data?.events.length ?? 0) > 0);
  // a trader's own swaps (what put it on the traders board): a tab of their own, and the page's first for someone
  // else's wallet that holds no position, with its board figures in place of an LP's zeros
  const showSwaps = onTraderBoard && !showTrades;
  const traderPage = showSwaps && !mine && !positionsLoading && open.length === 0;
  // your positions come first; a trader's page with none opens on their trades
  const defaultTab = positionsLoading || open.length > 0 ? "positions" : leaderView ? "trades" : traderPage ? "swaps" : "positions";
  const shownTab = tab ?? defaultTab;
  // a phone scrolls the tab row sideways: its right edge fades while more tabs sit past it
  const tabRow = useRef<HTMLDivElement>(null);
  const tabsMore = useMoreRight(tabRow);
  const tradesChain = chainFilter === "all" ? undefined : chainList.find((c) => c.key === chainFilter)?.id;
  // picking a tab writes it to the URL (History API, synced into useSearchParams): a reload or a shared link keeps it,
  // and the first-visit tour, which waits for a visit that came for nothing in particular, steps aside
  const pickTab = (t: string) => {
    const next = tabFor(t) ?? "positions";
    setTab(next);
    const q = new URLSearchParams(window.location.search);
    if (next === defaultTab) q.delete("tab");
    else q.set("tab", next);
    const qs = q.toString();
    window.history.replaceState(null, "", qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  };
  const copies = idx.data?.copies ?? [];
  const figure = (n: number) => (positionsLoading ? "…" : (unpriced && !priced.length) || (lookupError.length && !open.length) ? "—" : quoteValue(n));

  return (
    <div className="flex flex-col gap-6">
      {fromLeaders && <BackToLeaders />}
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="label-micro">{mine ? "Your portfolio" : isDemo ? "Demo wallet" : isDemoTrader ? "Demo trader" : "Address"}</span>
            {!mine && (
              <span className="inline-flex items-center gap-1 rounded-sm bg-muted px-1.5 py-0.5 text-xs font-medium text-ink-2">
                <EyeIcon className="size-3" /> Not your wallet · view only
              </span>
            )}
            {followedBy > 0 && !leaderView && (
              <span className="inline-flex items-center gap-1 rounded-sm bg-signal-soft px-1.5 py-0.5 text-xs font-medium text-signal-ink" title="Wallets copying this one through Tsuneni now">
                <UsersIcon className="size-3" /> Copied by {followedBy}
                <span className="hidden sm:inline">on Tsuneni</span>
              </span>
            )}
          </div>
          {/* the address and its tools stay on one line; Follow wraps under them on a phone */}
          <div className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-2 md:gap-x-2">
          <h1 className="flex items-center gap-1 font-mono text-lg font-medium whitespace-nowrap md:gap-2 md:text-2xl">
            <WalletPicture address={address} size={32} className="mr-1.5 md:size-10" />
            {shortHash(address)}
            <Button variant="ghost" size="icon-sm" aria-label="Copy address" onClick={() => navigator.clipboard.writeText(address).then(() => toast.success("Address copied"))}>
              <CopyIcon />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Open on an explorer">
                  <ExternalLinkIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuGroup>
                  {chainList.map((c) => (
                    <DropdownMenuItem key={c.id} asChild>
                      <a href={explorerAddress(c.id, address)} target="_blank" rel="noreferrer" className="font-sans">
                        <ChainLogo chain={c} size={14} /> {c.name} explorer
                      </a>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </h1>
            {/* held until the viewer's follows are read, so it never says Follow to someone already following */}
            {canFollow &&
              !(me && myIdx.isPending) &&
              (followingThem && me ? (
                <Button size="sm" variant="outline" className="font-sans" asChild>
                  <Link href={walletTabHref(me, "copying")} title="Edit, pause or stop it in your Copying tab">
                    <CheckIcon data-icon="inline-start" /> Copying
                  </Link>
                </Button>
              ) : (
                <Button size="sm" variant="signal" className="font-sans" onClick={() => setFollowing(true)}>
                  <Repeat2Icon data-icon="inline-start" /> Copy trades
                </Button>
              ))}
          </div>
        </div>
        {leaderView ? (
          <LeaderFigures followedBy={followedBy} lead={lead.data} down={indexDown} />
        ) : traderPage ? (
          <TraderFigures row={traderRow} />
        ) : (
        // a phone's grid never leaves one figure alone on a row: four figures go 2 × 2, five go 3 + 2
        <dl className={cn("grid w-full gap-x-4 gap-y-3 md:flex md:w-auto md:gap-x-8", showPnl ? "grid-cols-3" : "grid-cols-2")}>
          <div>
            <dt className="label-micro">
              <span className="md:hidden">Value</span>
              <span className="hidden md:inline">Positions value</span>
            </dt>
            <dd className="num-display text-xl font-medium md:text-2xl">
              {figure(value)}
              <Unit symbol="USDC" size={13} className={KPI_UNIT} />
            </dd>
            {unpriced > 0 && <dd className="text-xs text-ink-3">{unpriced} without a {POOL_TAG} price</dd>}
          </div>
          <div>
            <dt className="label-micro">
              <span className="md:hidden">Fees</span>
              <span className="hidden md:inline">Uncollected fees</span>
            </dt>
            <dd className="num-display text-xl font-medium md:text-2xl">
              {figure(fees)}
              <Unit symbol="USDC" size={13} className={KPI_UNIT} />
            </dd>
          </div>
          {showPnl && (
            <div>
              <dt className="label-micro">PnL</dt>
              <dd className={cn("num-display text-xl font-medium md:text-2xl", totalPnl != null && totalPnl > 0.005 ? "text-up" : totalPnl != null && totalPnl < -0.005 ? "text-down" : "")}>
                {totalPnl == null ? (
                  <span
                    className="text-ink-3"
                    title={!positionsLoading && !flowsLoading && open.length > 0 ? "None of these positions has a deposit on record yet" : undefined}
                  >
                    —
                  </span>
                ) : Math.abs(totalPnl) < 0.005 ? (
                  "0.00"
                ) : (
                  signedQuote(totalPnl)
                )}
                <Unit symbol="USDC" size={13} className={KPI_UNIT} />
                {pnlPartial && (
                  <TapTip
                    className="mt-0.5 block w-fit cursor-help text-left font-sans text-xs font-normal tracking-normal text-ink-3 underline decoration-dotted underline-offset-2"
                    tip={`${open.length - pnlKnown.length} position${open.length - pnlKnown.length > 1 ? "s have" : " has"} no deposit on record, so ${open.length - pnlKnown.length > 1 ? "they're" : "it's"} left out`}
                  >
                    {pnlKnown.length} of {open.length} positions
                  </TapTip>
                )}
              </dd>
            </div>
          )}
          <div>
            <dt className="label-micro">Gas spent</dt>
            <dd className="num-display text-xl font-medium md:text-2xl" title="What your rules' actions have cost, from your gas budgets">
              {indexDown ? <span className="text-ink-3">—</span> : fmt(Number(formatEther(gasSpent)), 3)}
              <Unit symbol="ETH" size={13} className={KPI_UNIT} />
            </dd>
          </div>
          <div>
            <dt className="label-micro">Rules watching</dt>
            <dd className="flex items-center gap-2 num-display text-xl font-medium md:text-2xl">
              {indexDown ? <span className="text-ink-3">—</span> : onWatch.length}
              {onWatch.length > 0 && <LiveDot />}
            </dd>
          </div>
        </dl>
        )}
      </div>

      {/* its PnL over time and its place on the Leaders board (only for a wallet on a board) */}
      <WalletPnl address={address} />
      {/* test funds are Testnet's: Mainnet's portfolio never offers them */}
      {mine && IS_TESTNET && <FundsCard address={me} testWallet={testWallet} />}
      {/* the demo trader's page: follow it, then make it trade and watch your copy land */}
      {isDemoTrader && <DemoTrade me={me || undefined} />}
      {mine && opening && IS_TESTNET && <OpenPresetDialog onOpenChange={setOpening} testWallet={testWallet} />}
      {followAsked && canFollow && <FollowDialog leader={address as Address} leaderPools={leaderPools} onClose={() => setFollowing(false)} />}
      {ruleTx && (
        <RuleTxDialog key={`${ruleTx.r.id}-${ruleTx.call}`} call={ruleTx.call} r={ruleTx.r} tick={0} name={ruleTx.name} onSwitch={(call) => setRuleTx({ ...ruleTx, call })} onClose={() => setRuleTx(null)} />
      )}

      {/* your own wallet, with a test wallet still in this browser that was never kept (the first-run flow "Keep it" 1) */}
      {mine && !testWallet && strayTest && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 text-sm">
          <span className="min-w-0 flex-1">
            {storedTest?.transitAt ? (
              <>
                You kept your test wallet <span className="font-mono">{shortHash(strayTest)}</span> while a Move was still bridging into it · once it lands there, Keep it again brings it here.
              </>
            ) : (
              <>
                Your test wallet <span className="font-mono">{shortHash(strayTest)}</span> is still in this browser · Keep it moves its positions, tokens and gas budget here.
              </>
            )}
          </span>
          <Button size="sm" onClick={() => setKeeping(true)}>
            {storedTest?.transitAt ? "Keep it again" : "Keep it"}
          </Button>
        </div>
      )}
      {keeping && <KeepItDialog to={address as Address} onClose={() => setKeeping(false)} />}
      {collecting && <CollectAllDialog positions={open.map((v) => v.live)} onClose={() => setCollecting(false)} />}
      {protecting && (
        <ProtectAllDialog owner={address as Address} positions={open.map((v) => v.live)} rules={idx.data?.rules ?? []} rulesKnown={!!idx.data} onClose={() => setProtecting(false)} />
      )}
      {/* one line on top: what needs the person (each with its fix, behind Review), and what rules did while they were away */}
      {(needCount > 0 || away.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-card px-4 py-2.5 text-sm">
          {needCount > 0 ? (
            <>
              <span className="flex items-center gap-2 font-medium">
                <span className="size-2 rounded-full bg-wait" aria-hidden />
                {/* one kind of need: say it once ("6 out of range with no rule"); mixed kinds: the count, then each */}
                {needKinds > 1
                  ? `${needCount} need${needCount === 1 ? "s" : ""} you`
                  : unguarded.length > 0
                    ? `${unguarded.length} out of range with no rule`
                    : stoppedNeedingYou.length > 0
                      ? `${stoppedNeedingYou.length} rule${stoppedNeedingYou.length > 1 ? "s" : ""} stopped`
                      : `Owes gas on ${owing.length} contract${owing.length > 1 ? "s" : ""}`}
              </span>
              {needKinds > 1 && <span className="order-last flex basis-full flex-wrap gap-x-3 gap-y-1 text-ink-2 sm:order-none sm:basis-auto">
                {unguarded.length > 0 && (
                  <span>
                    <span className="text-wait num">{unguarded.length}</span> out of range, no rule
                  </span>
                )}
                {stoppedNeedingYou.length > 0 && (
                  <span>
                    <span className="text-down num">{stoppedNeedingYou.length}</span> rule{stoppedNeedingYou.length > 1 ? "s" : ""} stopped
                  </span>
                )}
                {owing.length > 0 && <span>owes gas on {owing.length} contract{owing.length > 1 ? "s" : ""}</span>}
              </span>}
            </>
          ) : null}
          {away.length > 0 && (
            <button
              type="button"
              className="order-last basis-full text-left text-ink-2 underline-offset-4 hover:text-signal-ink hover:underline sm:order-none sm:basis-auto"
              onClick={() => {
                pickTab("activity");
                markSeen(Math.max(...away.map((a) => Number(a.callbackTimeMs ?? 0))));
              }}
            >
              {needCount > 0 && <span className="hidden sm:inline">· </span>}
              {away.length} action{away.length === 1 ? "" : "s"} while you were away
            </button>
          )}
          {needCount > 0 && (
            <Popover>
              <PopoverTrigger asChild>
                <Button size="sm" variant="outline" className="ml-auto">
                  Review <ChevronDownIcon data-icon="inline-end" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-[min(400px,calc(100vw-2rem))] p-0">
                <div className="max-h-[60vh] divide-y overflow-y-auto">
                  {unguarded.length > 0 && (
                    <NeedGroup
                      title={`Out of range, no rule watching · ${unguarded.length}`}
                      action={
                        mine ? (
                          <Button size="xs" variant="outline" onClick={() => setProtecting(true)}>
                            <ShieldIcon data-icon="inline-start" /> Protect all
                          </Button>
                        ) : null
                      }
                    >
                      {unguarded.map((v) => (
                        <Link
                          key={`${v.live.chain.id}-${v.live.tokenId}`}
                          href={`/positions/v4/${v.live.chain.key}/${v.live.tokenId}`}
                          className="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 hover:bg-muted"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <ChainLogo chain={v.live.chain} size={12} />
                            <span className="truncate">{v.frame ? `${v.frame.base.symbol}/${v.frame.quote.symbol}` : "Position"}</span>
                            <span className="font-mono text-xs text-ink-3">#{v.live.tokenId.toString()}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1 text-xs text-ink-2">
                            {mine ? "Add a rule" : "View"} <ArrowRightIcon className="size-3" />
                          </span>
                        </Link>
                      ))}
                    </NeedGroup>
                  )}
                  {stoppedNeedingYou.length > 0 && (
                    <NeedGroup title={`Rules that stopped acting · ${stoppedNeedingYou.length}`}>
                      {stoppedNeedingYou.map((r) =>
                        isOrder(r) ? (
                          <button key={r.id} type="button" onClick={() => pickTab("rules")} className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left hover:bg-muted">
                            <span className="min-w-0 truncate">{describe(r, frameOf(r))}</span>
                            <span className="shrink-0 text-xs text-down">{stateLabel[stateOf(r)]}</span>
                          </button>
                        ) : (
                          <Link key={r.id} href={`/positions/v4/${chainKeyOf(r.chainId)}/${r.tokenId}`} className="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 hover:bg-muted">
                            <span className="min-w-0 truncate">
                              {describe(r, frameOf(r))} <span className="font-mono text-xs text-ink-3">#{r.tokenId}</span>
                            </span>
                            <span className="shrink-0 text-xs text-down">{stateLabel[stateOf(r)]}</span>
                          </Link>
                        ),
                      )}
                    </NeedGroup>
                  )}
                  {owing.length > 0 && (
                    <NeedGroup title="Gas owed for a skipped action">
                      {owing.map((b) => (
                        <div key={b.executor} className="flex items-center justify-between gap-3 px-2 py-1.5">
                          <span className="flex min-w-0 items-center gap-2">
                            <ChainLogo chain={b.chain} size={12} />
                            <span className="flex min-w-0 flex-col">
                              <span className="num">{fmt(Number(formatEther(b.owed)), 3)} <Unit symbol="ETH" size={13} /></span>
                              <a href={explorerAddress(b.chain.id, b.executor)} target="_blank" rel="noreferrer" className="truncate text-xs text-ink-3 hover:text-signal-ink">
                                {b.current ? "gas budget" : "older contract"} · <span className="font-mono">{shortHash(b.executor)}</span>
                              </a>
                            </span>
                          </span>
                          <Button size="xs" variant="outline" disabled={!mine} title={mine ? undefined : "Only this wallet's owner can settle"} onClick={() => setSettling(b)}>
                            Settle
                          </Button>
                        </div>
                      ))}
                    </NeedGroup>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          )}
        </div>
      )}
      {settling && (
        <BudgetDialog
          open
          onOpenChange={(o) => !o && setSettling(null)}
          kind="top-up"
          chain={settling.chain}
          executor={settling.executor}
          balance={settling.balance}
          perAction={null}
          owed={settling.owed}
        />
      )}
      {/* one alert, never two stacked: with the positions lookup down too, the lookup's alert names both */}
      {indexDown && !lookupError.length && (
        <Alert>
          <AlertTitle>Can&apos;t reach the index right now · retrying</AlertTitle>
          <AlertDescription>Rules, activity and each position&apos;s PnL return when it answers; the rest is read from the chains.</AlertDescription>
        </Alert>
      )}
      {unreadable.length > 0 && (
        <Alert>
          <AlertTitle>
            Can&apos;t read {unreadable.map((u) => `${u.n} position${u.n > 1 ? "s" : ""} on ${u.chain.name}`).join(" and ")} right now · retrying
          </AlertTitle>
          <AlertDescription>The rest are current. Totals leave the unread ones out until they answer.</AlertDescription>
        </Alert>
      )}

      {lookupError.length > 0 && (
        <Alert>
          <AlertTitle>
            {indexDown ? "Can't reach the index, or list" : "Can't list"} positions on {lookupError.join(" and ")} right now · retrying
          </AlertTitle>
          <AlertDescription>
            {answered.length ? `${answered.join(" and ")} ${answered.length > 1 ? "are" : "is"} current. ` : ""}
            {indexDown ? "Rules and activity return when the index answers. " : ""}Show a position by its id below meanwhile.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* #wallet-tabs: a link that answers with a tab (Ask Tsuneni's starters, the bell) lands on it, below the fold */}
        <div id={WALLET_TABS} data-land={WALLET_TABS} className="min-w-0 scroll-mt-24">
          <Tabs value={shownTab} onValueChange={pickTab}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* a phone scrolls the tabs in their own row rather than the page sideways */}
              <TabsList ref={tabRow} className={cn("max-w-full overflow-x-auto", tabsMore && "[mask-image:linear-gradient(to_right,black_85%,transparent)]")}>
                <TabsTrigger value="positions">
                  Positions{" "}
                  <span className={cn("ml-1 text-ink-3 num", !open.length && !lookupError.length && "max-sm:hidden")}>{lookupError.length && !open.length ? "—" : open.length}</span>
                  {outOfRange.length > 0 && <span className="ml-1 rounded-[4px] bg-wait-soft px-1 text-xs text-wait num">{outOfRange.length} out</span>}
                </TabsTrigger>
                <TabsTrigger value="rules">
                  Orders <span className={cn("ml-1 text-ink-3 num", !indexDown && !liveOrders.length && "max-sm:hidden")}>{indexDown ? "—" : liveOrders.length}</span>
                </TabsTrigger>
                {(mine || liveLeaders > 0) && (
                  <TabsTrigger value="copying">
                    Copying <span className="ml-1 text-ink-3 num">{indexDown ? "—" : liveLeaders}</span>
                  </TabsTrigger>
                )}
                <TabsTrigger value="tokens">
                  Tokens <span className="ml-1 text-ink-3 num">{chainList.length * 3}</span>
                </TabsTrigger>
                <TabsTrigger value="activity">Activity</TabsTrigger>
                {showTrades && (
                  <TabsTrigger value="trades">
                    Trades <span className="ml-1 text-ink-3 num">{lead.data?.stats?.trades ?? lead.data?.events.length ?? "—"}</span>
                  </TabsTrigger>
                )}
                {showSwaps && (
                  <TabsTrigger value="swaps">
                    Trades <span className="ml-1 text-ink-3 num">{traderRow?.trades ?? "—"}</span>
                  </TabsTrigger>
                )}
              </TabsList>
              <div className="flex flex-wrap items-center gap-2">
              {mine && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="signal">
                      <PlusIcon data-icon="inline-start" /> New <ChevronDownIcon data-icon="inline-end" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuGroup>
                      {/* Testnet opens a preset on a Try pool with test funds; Mainnet picks a real pool first */}
                      {IS_TESTNET ? (
                        <DropdownMenuItem onSelect={() => setOpening(true)}>
                          <PlusIcon /> Position with rules
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem asChild>
                          <Link href="/explore/pools">
                            <PlusIcon /> Position with rules
                          </Link>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem asChild>
                        <Link href="/trade?tab=order">
                          <RuleGlyph kind="order" className="text-ink-2" /> Order at a price
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link href="/trade?tab=mix">
                          <ScaleIcon /> Keep a mix
                        </Link>
                      </DropdownMenuItem>
                      {open.length > 0 && (
                        <DropdownMenuItem onSelect={() => setProtecting(true)}>
                          <ShieldIcon /> Protect every position
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <ToggleGroup type="single" size="sm" variant="outline" spacing={0} value={chainFilter} onValueChange={(v) => v && setChainFilter(v)} aria-label="Chain">
                <ToggleGroupItem value="all" className="px-2.5 text-xs">
                  All chains
                </ToggleGroupItem>
                {chainList.map((c) => (
                  <ToggleGroupItem key={c.key} value={c.key} className="gap-1.5 px-2.5 text-xs" aria-label={c.name}>
                    <ChainLogo chain={c} size={12} />
                    <span>{c.name.replace(" Sepolia", "")}</span>
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              </div>
            </div>

            {showSwaps && (
              <TabsContent value="swaps" className="mt-4">
                <WalletTrades address={address} chainId={tradesChain} />
              </TabsContent>
            )}
            {showTrades && (
              <TabsContent value="trades" className="mt-4">
                <LeaderTrades lead={lead.data} loading={lead.isLoading} chainId={tradesChain} />
              </TabsContent>
            )}
            <TabsContent value="positions" className="mt-4 flex flex-col gap-3">
              {open.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-0 flex-1 basis-48 sm:max-w-72">
                    <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral2" aria-hidden />
                    <Input value={posQuery} onChange={(e) => setPosQuery(e.target.value)} placeholder="Search pair, fee or #id" aria-label="Search positions" className="h-9 rounded-full pl-9" />
                  </div>
                  <ToggleGroup type="single" size="sm" variant="outline" spacing={0} value={rangeFilter} onValueChange={(v) => v && setRangeFilter(v as typeof rangeFilter)} aria-label="Range">
                    <ToggleGroupItem value="all" className="px-3 text-xs">
                      All <span className="ml-1 text-neutral2 num">{open.length}</span>
                    </ToggleGroupItem>
                    <ToggleGroupItem value="ruled" className="px-3 text-xs">
                      With rules <span className="ml-1 text-neutral2 num">{open.filter(guarded).length}</span>
                    </ToggleGroupItem>
                    <ToggleGroupItem value="out" className="px-3 text-xs">
                      Out of range <span className={cn("ml-1 num", outOfRange.length ? "text-warning" : "text-neutral2")}>{outOfRange.length}</span>
                    </ToggleGroupItem>
                  </ToggleGroup>
                </div>
              )}
              <div className="overflow-hidden rounded-lg border bg-card">
                <div className={cn("hidden gap-x-4 border-b bg-surface2 px-4 py-3 text-sm text-neutral2", ROW_GRID, (shown.length || positionsLoading) && "lg:grid")}>
                  <span />
                  <span>Pool</span>
                  <span title="Each position's range, and today's price">Range</span>
                  <span className="flex flex-col items-end gap-0.5">
                    Value
                    <Unit symbol="USDC" size={10} className="normal-case tracking-normal" />
                  </span>
                  <span className="flex flex-col items-end gap-0.5">
                    PnL
                    <Unit symbol="USDC" size={10} className="normal-case tracking-normal" />
                  </span>
                  <span className="flex flex-col items-end gap-0.5">
                    Fees
                    <Unit symbol="USDC" size={10} className="normal-case tracking-normal" />
                  </span>
                  <span className="text-right">Rules</span>
                </div>
                {positionsLoading && !open.length ? (
                  <div className="divide-y">
                    <PositionRowSkeleton />
                    <PositionRowSkeleton />
                    <PositionRowSkeleton />
                  </div>
                ) : shown.length ? (
                  <div className="divide-y">
                    {posPage.rows.map((v) => (
                      <PositionRow
                        key={`${v.live.chain.id}-${v.live.tokenId}`}
                        v={v}
                        rules={indexDown ? null : rulesFor(v.live.chain.id, v.live.tokenId)}
                        pnl={pnlFor(v)}
                        mine={mine}
                        href={`/positions/v4/${v.live.chain.key}/${v.live.tokenId}`}
                      />
                    ))}
                  </div>
                ) : (
                  <Empty className="py-12">
                    <EmptyHeader>
                      <EmptyTitle>
                        {!open.length && lookupError.length
                          ? answered.length
                            ? `No open positions on ${answered.join(" and ")}`
                            : "Can't list positions right now"
                          : open.length
                          ? needle
                            ? `No position matches “${posQuery.trim()}”`
                            : rangeFilter !== "all"
                              ? `${rangeFilter === "ruled" ? "No position with a rule watching" : "None out of range"}${chainFilter === "all" ? "" : " on this chain"}`
                              : "None on this chain"
                          : lookupFailed
                            ? "No positions in the pools Tsuneni watches"
                            : mine
                              ? "No open positions yet"
                              : `No open v4 positions on ${IS_TESTNET ? "Testnet" : "Mainnet"}`}
                      </EmptyTitle>
                    </EmptyHeader>
                    {mine && !open.length && !lookupError.length && (
                      <EmptyDescription>
                        {IS_TESTNET
                          ? "Open one with its rules in a single step, centred on the price."
                          : "Add liquidity in a pool, with rules that keep it in range or close it at your price."}
                      </EmptyDescription>
                    )}
                    {!isDemo && !open.length && (
                      <EmptyContent className="flex-row flex-wrap justify-center">
                        {mine &&
                          (IS_TESTNET ? (
                            <Button onClick={() => setOpening(true)}>
                              <PlusIcon data-icon="inline-start" /> Open a position with rules
                            </Button>
                          ) : (
                            <Button asChild>
                              <Link href="/explore/pools">
                                <PlusIcon data-icon="inline-start" /> Pick a pool and add liquidity
                              </Link>
                            </Button>
                          ))}
                        {IS_TESTNET && (
                          <Button variant="outline" asChild>
                            <Link href={`/portfolio/${testnet.demoWallet}`}>See one with rules running</Link>
                          </Button>
                        )}
                      </EmptyContent>
                    )}
                  </Empty>
                )}
              </div>
              <Pager p={posPage} noun="positions" />
              <V3List positions={v3.flatMap((q) => q.data ?? [])} mine={mine} />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Lookup unlisted={lookupDown} />
                {(emptied.length > 0 || replaced.length > 0) && (
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-2">
                    <Switch checked={showClosed} onCheckedChange={setShowClosed} />
                    Show closed ({emptied.length + replaced.length})
                  </label>
                )}
              </div>
              {showClosed && (
                <div className="divide-y overflow-hidden rounded-lg border bg-card">
                  {replaced.map((p) => (
                    <ReplacedRow key={p.id} p={p} chain={chainById(p.chainId)} />
                  ))}
                  {emptied.map((v) => (
                    <PositionRow key={`${v.live.chain.id}-${v.live.tokenId}`} v={v} rules={[]} pnl={null} mine={mine} href={`/positions/v4/${v.live.chain.key}/${v.live.tokenId}`} />
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="tokens" className="mt-4">
              <TokensTab mine={mine} wallets={wallets} rules={idx.data?.rules} chainKey={chainFilter} />
            </TabsContent>

            <TabsContent value="rules" className="mt-4">
              {indexDown ? <IndexDown /> : <RulesList rules={listedRules} mine={mine} capSpent={capSpent} onPick={(call, r, name) => setRuleTx({ call, r, name })} />}
            </TabsContent>

            <TabsContent value="copying" className="mt-4">
              <FollowingTab address={address as Address} mine={mine} data={indexDown ? undefined : idx.data} loading={idx.isLoading} />
            </TabsContent>

            <TabsContent value="activity" className="mt-4">
              {/* what kind of entry; the chain is the page's own chain filter, above the tabs */}
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <ToggleGroup type="single" size="sm" variant="outline" value={actKind} onValueChange={(v) => v && setActKind(v as typeof actKind)} aria-label="Show">
                  <ToggleGroupItem value="all">All</ToggleGroupItem>
                  <ToggleGroupItem value="acted">Rules acted</ToggleGroupItem>
                  <ToggleGroupItem value="skipped">Didn&apos;t act</ToggleGroupItem>
                  <ToggleGroupItem value="yours">Yours</ToggleGroupItem>
                </ToggleGroup>
              </div>
              <ActivityList
                actions={actions.concat(older.rows).filter((a) => {
                  const o = outcome(a.status, a.kind, a.swappedIn);
                  if (chainFilter !== "all" && chainById(a.chainId)?.key !== chainFilter) return false;
                  if (actKind === "acted") return a.kind === "reactive" && o === "done";
                  if (actKind === "skipped") return o === "skipped" || o === "failed";
                  if (actKind === "yours") return a.kind === "owner-run";
                  return true;
                })}
                rules={idx.data?.rules ?? []}
                ledger={(idx.data?.ledger ?? []).filter((l) => (actKind === "all" || actKind === "yours") && (chainFilter === "all" || chainById(l.chainId)?.key === chainFilter))}
                copies={copies.filter((c) => {
                  if (chainFilter !== "all" && chainById(c.chainId)?.key !== chainFilter) return false;
                  if (actKind === "acted") return c.state === "done";
                  if (actKind === "skipped") return c.state === "skipped" || c.state === "failed";
                  return actKind === "all";
                })}
                follows={idx.data?.follows ?? []}
                unavailable={indexDown}
                empty={actKind === "all" && chainFilter === "all" ? undefined : "nothing matches these filters"}
                // ten a page; the index sends the latest 40, and older ones load 40 at a time as the pages reach them
                pageSize={10}
                more={{ has: totalActions > actions.length + older.rows.length && !older.end, loading: older.loading, next: showOlder }}
                resetOn={`${actKind}-${chainFilter}`}
              />
              {older.error && <p className="mt-2 text-center text-xs text-down">Can&apos;t load older activity right now. Try again.</p>}
            </TabsContent>
          </Tabs>
        </div>

        <aside>
          <div className="xl:sticky xl:top-24">
            <MoneyPanel
              leader={leaderView}
              mine={mine}
              address={address as Address}
              positionsValue={positionsLoading || (!priced.length && unpriced > 0) || (lookupError.length && !open.length) ? null : value}
              positionsCount={priced.length}
              unpriced={unpriced}
              fees={positionsLoading || (!priced.length && unpriced > 0) || (lookupError.length && !open.length) ? null : fees}
              wallets={wallets.map((q) => q.data ?? (q.isError ? null : undefined))}
              budgets={budgets.map((q) => q.data ?? (q.isError ? null : undefined))}
              perAction={perAction}
              moves={idx.data?.moves ?? []}
              loading={positionsLoading}
              actionsKnown={!!idx.data}
              runsOn={runsOn}
              onCollectAll={() => setCollecting(true)}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}

/** One kind of thing that needs the person, in the Review list: a title, its own fix, and each item. */
function NeedGroup({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 p-2">
      <div className="flex items-center justify-between gap-2 px-2 pt-1 pb-0.5">
        <span className="label-micro">{title}</span>
        {action}
      </div>
      {children}
    </div>
  );
}

function IndexDown() {
  return (
    <Empty className="border border-dashed py-10">
      <EmptyHeader>
        <EmptyTitle>Can&apos;t reach the index right now</EmptyTitle>
        <EmptyDescription>This list returns when it answers.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function RulesList({ rules, mine, capSpent, onPick }: { rules: RuleRow[]; mine: boolean; capSpent: Set<string>; onPick: (call: RuleCall, r: RuleRow, name: string) => void }) {
  if (!rules.length)
    return (
      <Empty className="border border-dashed py-10">
        <EmptyHeader>
          <EmptyTitle>No open orders</EmptyTitle>
        </EmptyHeader>
        <EmptyDescription>An order waits for a price and sells or buys a token. A position&apos;s rules show on the position.</EmptyDescription>
        {mine && (
          <EmptyContent>
            <Button variant="outline" asChild>
              <Link href="/trade?tab=order">Place an order</Link>
            </Button>
          </EmptyContent>
        )}
      </Empty>
    );
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {groupLadders([...rules].sort((a, b) => stateRank[stateOf(a)] - stateRank[stateOf(b)])).map((item) => {
        // a ladder: one row for its steps, led by the first step still to act
        if (Array.isArray(item)) {
          const r0 = item[0]!;
          const chain = chainById(r0.chainId);
          const pool = chain && r0.actionPool ? poolOn(chain, r0.actionPool) : undefined;
          const frame = chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
          const states = item.map(stateOf);
          const at = states.findIndex((x) => x !== "completed");
          const lead = at >= 0 ? states[at]! : "completed";
          return (
            <li key={r0.id}>
              <Link href={`/positions/v4/${chainKeyOf(r0.chainId)}/${r0.tokenId}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:outline-none">
                <span className="flex w-5 shrink-0 items-center justify-center">
                  <RuleGlyph kind={glyphOf(r0, frame)} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    Exit in {item.length} steps{at >= 0 ? ` · next: ${describe(item[at]!, frame)}` : ""}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
                    {chain && <ChainLogo chain={chain} size={12} />}
                    {chain?.name} · <span className="font-mono">#{r0.tokenId}</span> · <span className="num">{states.filter((x) => x === "completed").length} of {item.length} done</span>
                  </span>
                </span>
                <StatusChip tone={stateTone[lead]} live={lead === "watching"}>
                  {stateLabel[lead]}
                </StatusChip>
              </Link>
            </li>
          );
        }
        const r = item;
        const chain = chainById(r.chainId);
        const pool = chain && r.actionPool ? poolOn(chain, r.actionPool) : undefined;
        const frame = chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
        const st = stateOf(r);
        // a token order has no position: its row stays here, with its own controls (and, for a chained next step,
        // a link to the rule it follows)
        const before = rules.find((x) => x.next === r.ruleId && x.chainId === r.chainId && x.executor.toLowerCase() === r.executor.toLowerCase());
        if (!r.tokenId || r.tokenId === "0")
          return (
            <li key={r.id} className="flex items-center gap-3 px-4 py-3">
              <span className="flex w-5 shrink-0 items-center justify-center">
                <RuleGlyph kind={glyphOf(r, frame)} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{describe(r, frame)}</span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
                  {chain && <ChainLogo chain={chain} size={12} />}
                  {chain?.name} · {pool?.label ?? "pool"} ·{" "}
                  {before?.tokenId && before.tokenId !== "0" ? (
                    <Link href={`/positions/v4/${chainKeyOf(r.chainId)}/${before.tokenId}`} className="text-signal-ink hover:underline">
                      next step after #{before.tokenId}
                    </Link>
                  ) : (
                    "order"
                  )}
                </span>
                {NEEDS_YOU.includes(st) && <span className="mt-0.5 block text-xs text-down">{stopWhy(r)}</span>}
                {capSpent.has(r.id) && <span className="mt-0.5 block text-xs text-wait">Paused: it sold all its cap allows. Delete it and set up Keep a mix again with a higher cap.</span>}
              </span>
              <StatusChip tone={stateTone[st]} live={st === "watching"}>
                {stateLabel[st]}
              </StatusChip>
              {mine && st !== "deleted" && st !== "completed" && st !== "retired" && <RuleControls r={r} name="Order" canAct={false} onPick={(call) => onPick(call, r, "Order")} />}
            </li>
          );
        return (
          <li key={r.id}>
            <Link href={`/positions/v4/${chainKeyOf(r.chainId)}/${r.tokenId}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:outline-none">
              <span className="flex w-5 shrink-0 items-center justify-center">
                <RuleGlyph kind={glyphOf(r, frame)} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{describe(r, frame)}</span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
                  {chain && <ChainLogo chain={chain} size={12} />}
                  {chain?.name} · <span className="font-mono">#{r.tokenId}</span>
                </span>
                {NEEDS_YOU.includes(st) && st !== "stopped" && <span className="mt-0.5 block text-xs text-down">{stopWhy(r)}</span>}
              </span>
              <StatusChip tone={stateTone[st]} live={st === "watching"}>
                {stateLabel[st]}
              </StatusChip>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
