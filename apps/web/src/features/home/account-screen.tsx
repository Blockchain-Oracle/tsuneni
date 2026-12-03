"use client";

import { useQueries } from "@tanstack/react-query";
import { CopyIcon, ExternalLinkIcon, EyeIcon, PlusIcon, ScaleIcon, ShieldIcon } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryFlag } from "@/hooks/use-query-flag";
import { useMemo, useState } from "react";
import { isNotable, useSeen } from "@/features/notifications/seen";
import { toast } from "sonner";
import { type Address, formatEther } from "viem";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { FundsCard } from "@/features/try/funds-checklist";
import { OpenPresetDialog } from "@/features/try/open-preset";
import { OrderDialog } from "@/features/orders/order-dialog";
import { RebalanceDialog } from "@/features/orders/rebalance-dialog";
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
import { ChainLogo } from "@/components/marks/token-pair";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ActivityList } from "@/features/activity/activity-list";
import { chainKeyOf, useAccountIndex, useBudgets, useLivePositions, useOwnedIds, useWallet, valued } from "@/features/data/hooks";
import { MoneyPanel } from "@/features/home/money-panel";
import { TokensTab } from "@/features/tokens/tokens-tab";
import { V3List } from "@/features/v3/move-from-v3";
import { readV3Positions } from "@/features/v3/v3";
import { BudgetDialog } from "@/features/money/budget-dialog";
import { PositionRow, PositionRowSkeleton, ROW_GRID, ReplacedRow } from "@/features/home/position-row";
import { pnlOf } from "@/features/position/pnl";
import type { BudgetLine } from "@/lib/chain";
import { chargePerAction, amount as fmt, quoteValue, shortHash, signedQuote } from "@/lib/format";
import { type ActionRow, indexer, type RuleRow } from "@/lib/indexer";
import { frameFor } from "@/lib/price";
import { describe, glyphOf, NEEDS_YOU, outcome, stateLabel, stateOf, stateRank, stateTone, stopWhy } from "@/lib/rules";
import { cn } from "@/lib/utils";
import { chainById, chainList, explorerAddress, POOL_TAG, poolOn, testnet } from "@/modes/testnet";

/** "Not seeing a position?": open any position by its id on either chain. */
function Lookup() {
  const router = useRouter();
  const [chain, setChain] = useState<string>(testnet.chains.base.key);
  const [id, setId] = useState("");
  const ok = /^\d+$/.test(id.trim());
  return (
    <form
      className="flex flex-wrap items-center gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) router.push(`/position/${chain}/${id.trim()}`);
      }}
    >
      <span className="text-ink-3">Not seeing a position?</span>
      <ToggleGroup type="single" size="sm" variant="outline" value={chain} onValueChange={(v) => v && setChain(v)} aria-label="Chain">
        {chainList.map((c) => (
          <ToggleGroupItem key={c.key} value={c.key} className="gap-1.5 px-2 text-xs" aria-label={c.name}>
            <ChainLogo chain={c} size={12} /> {c.name.replace(" Sepolia", "")}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Input value={id} onChange={(e) => setId(e.target.value)} inputMode="numeric" placeholder="Position id" aria-label="Position id" className="h-7 w-32 font-mono text-xs" />
      <Button type="submit" size="sm" variant="outline" disabled={!ok}>
        Open
      </Button>
    </form>
  );
}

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
  const tabParam = useSearchParams().get("tab");
  const tabFor = (p: string | null) => (p === "rules" || p === "activity" || p === "tokens" ? p : "positions");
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
  const [ordering, setOrdering] = useState(false);
  const [rebalancing, setRebalancing] = useState(false);
  const [protecting, setProtecting] = useState(false);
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
  const open = rows
    .filter((v) => v.live.liquidity > 0n)
    .sort((a, b) => Number(!!b.frame) - Number(!!a.frame) || Number(a.inRange) - Number(b.inRange) || (b.value ?? 0) - (a.value ?? 0));
  const [outOnly, setOutOnly] = useState(false);
  // Uniswap v3 positions this wallet holds in our tokens: each can move to v4 with rules
  const v3 = useQueries({
    queries: chainList.map((c) => ({ queryKey: ["v3", c.id, address.toLowerCase()], queryFn: () => readV3Positions(c, address as Address), staleTime: 30_000 })),
  });
  const shown = open.filter((v) => (chainFilter === "all" || v.live.chain.key === chainFilter) && (!outOnly || (v.frame && !v.inRange)));
  const emptied = rows.filter((v) => v.live.liquidity === 0n);
  const replaced = (idx.data?.positions ?? []).filter((p) => p.state === "replaced" && p.replacedBy);
  const lookupFailed = owned.some((q) => q.isError);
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
  // no open positions: nothing gained or lost (once we know there are none); one without its flows yet: unknown
  const totalPnl = !positionsLoading && open.length === 0 ? 0 : pnls.length && pnls.every((x) => x) ? pnls.reduce((sum, x) => sum + x!.pnl, 0) : null;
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
  const listedRules = rules.filter((r) => !["completed", "retired"].includes(stateOf(r)));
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
  const owing = budgets.flatMap((q) => q.data ?? []).filter((b) => b.owed > 0n);
  const actions = idx.data?.actions ?? [];
  // Activity's older pages (the index sends the latest 40 with the account; the totals say how many there are)
  const totalActions = idx.data?.totals ? idx.data.totals.reduce((n, t) => n + t.count, 0) : actions.length;
  const [actKind, setActKind] = useState<"all" | "acted" | "skipped" | "yours">("all");
  const [actChain, setActChain] = useState("all");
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
  const figure = (n: number) => (positionsLoading ? "…" : unpriced && !priced.length ? "—" : quoteValue(n));

  return (
    <div className="flex flex-col gap-6">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="label-micro">{mine ? "Your portfolio" : isDemo ? "Demo wallet" : "Address"}</span>
            {!mine && (
              <span className="inline-flex items-center gap-1 rounded-sm bg-muted px-1.5 py-0.5 text-[11px] font-medium text-ink-2">
                <EyeIcon className="size-3" /> Read only
              </span>
            )}
          </div>
          <h1 className="mt-1 flex items-center gap-1 font-mono text-lg font-medium whitespace-nowrap md:gap-2 md:text-2xl">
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
        </div>
        <dl className="grid w-full grid-cols-3 gap-x-4 gap-y-3 md:flex md:w-auto md:gap-x-8">
          <div>
            <dt className="label-micro">Positions value</dt>
            <dd className="num-display text-xl font-medium md:text-2xl">
              {figure(value)}
              <span className="ml-1 text-sm font-normal text-ink-3">USDC</span>
            </dd>
            {unpriced > 0 && <dd className="text-[11px] text-ink-3">{unpriced} without a {POOL_TAG} price</dd>}
          </div>
          <div>
            <dt className="label-micro">
              <span className="md:hidden">Fees</span>
              <span className="hidden md:inline">Uncollected fees</span>
            </dt>
            <dd className="num-display text-xl font-medium md:text-2xl">
              {figure(fees)}
              <span className="ml-1 text-sm font-normal text-ink-3">USDC</span>
            </dd>
          </div>
          <div>
            <dt className="label-micro">PnL</dt>
            <dd className={cn("num-display text-xl font-medium md:text-2xl", totalPnl != null && totalPnl > 0.005 ? "text-up" : totalPnl != null && totalPnl < -0.005 ? "text-down" : "")}>
              {totalPnl == null ? <span className="text-ink-3">—</span> : Math.abs(totalPnl) < 0.005 ? "0.00" : signedQuote(totalPnl)}
              <span className="ml-1 text-sm font-normal text-ink-3">USDC</span>
            </dd>
          </div>
          <div>
            <dt className="label-micro">Gas spent</dt>
            <dd className="num-display text-xl font-medium md:text-2xl" title="What your rules' actions have cost, from your gas budgets">
              {indexDown ? <span className="text-ink-3">—</span> : fmt(Number(formatEther(gasSpent)), 3)}
              <span className="ml-1 text-sm font-normal text-ink-3">ETH</span>
            </dd>
          </div>
          <div>
            <dt className="label-micro">Rules on watch</dt>
            <dd className="flex items-center gap-2 num-display text-xl font-medium md:text-2xl">
              {indexDown ? <span className="text-ink-3">—</span> : onWatch.length}
              {onWatch.length > 0 && <LiveDot />}
            </dd>
          </div>
        </dl>
      </div>

      {mine && <FundsCard address={me} testWallet={testWallet} />}
      {mine && opening && <OpenPresetDialog onOpenChange={setOpening} testWallet={testWallet} />}
      {mine && ordering && <OrderDialog owner={address as Address} onClose={() => setOrdering(false)} />}
      {mine && rebalancing && <RebalanceDialog owner={address as Address} onClose={() => setRebalancing(false)} />}
      {ruleTx && (
        <RuleTxDialog key={`${ruleTx.r.id}-${ruleTx.call}`} call={ruleTx.call} r={ruleTx.r} tick={0} name={ruleTx.name} onSwitch={(call) => setRuleTx({ ...ruleTx, call })} onClose={() => setRuleTx(null)} />
      )}

      {/* what your rules did while you were away, then what needs the person, on top */}
      {away.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-signal/30 bg-signal-soft px-4 py-3 text-sm">
          <span>
            <span className="font-medium">
              {away.length} thing{away.length === 1 ? "" : "s"} your rules did while you were away
            </span>
            <span className="text-ink-2">
              {" · "}
              {[
                [away.filter((a) => a.status === 0).length, "acted"],
                [away.filter((a) => a.status === 1).length, "skipped"],
                [away.filter((a) => a.status === 2).length, "failed"],
              ]
                .filter(([n]) => (n as number) > 0)
                .map(([n, w]) => `${n} ${w}`)
                .join(", ")}
            </span>
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setTab("activity");
              markSeen(Math.max(...away.map((a) => Number(a.callbackTimeMs ?? 0))));
            }}
          >
            See them
          </Button>
        </div>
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
      {/* what needs the person, on top */}
      {(stoppedNeedingYou.length > 0 || owing.length > 0 || unguarded.length > 0) && (
        <div className="flex flex-col gap-2">
          {stoppedNeedingYou.length > 0 && (
            <Alert variant="destructive">
              <AlertTitle>
                {stoppedNeedingYou.length} rule{stoppedNeedingYou.length > 1 ? "s" : ""} no longer acting
              </AlertTitle>
              <AlertDescription>
                {stoppedNeedingYou.slice(0, 3).map((r) =>
                  isOrder(r) ? (
                    <button key={r.id} type="button" onClick={() => setTab("rules")} className="block text-left underline-offset-2 hover:underline">
                      {describe(r, frameOf(r))} · {stateLabel[stateOf(r)].toLowerCase()}
                    </button>
                  ) : (
                    <Link key={r.id} href={`/position/${chainKeyOf(r.chainId)}/${r.tokenId}`} className="block underline-offset-2 hover:underline">
                      {describe(r, frameOf(r))} · #{r.tokenId} · {stateLabel[stateOf(r)].toLowerCase()}
                    </Link>
                  ),
                )}
              </AlertDescription>
            </Alert>
          )}
          {unguarded.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-down/30 bg-down-soft px-4 py-3 text-sm">
              <span>
                <span className="font-medium text-down">{unguarded.length} out of range</span> with no rule watching
              </span>
              <span className="flex flex-wrap gap-1.5">
                {unguarded.slice(0, 5).map((v) => (
                  <Link key={`${v.live.chain.id}-${v.live.tokenId}`} href={`/position/${v.live.chain.key}/${v.live.tokenId}`} className="rounded-sm bg-card px-2 py-0.5 font-mono text-xs hover:text-signal">
                    #{v.live.tokenId.toString()}
                  </Link>
                ))}
              </span>
            </div>
          )}
          {owing.map((b) => (
            <div key={b.executor} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-wait/30 bg-wait-soft px-4 py-3 text-sm">
              <span className="min-w-0">
                <span className="mr-1.5 inline-flex align-[-1px]">
                  <ChainLogo chain={b.chain} size={12} />
                </span>
                {mine ? "You owe" : "This wallet owes"} <span className="font-medium whitespace-nowrap num">{fmt(Number(formatEther(b.owed)), 3)} ETH</span> to {b.current ? "its gas budget" : "an older contract"} on {b.chain.name} for a skipped action
              </span>
              <span className="flex items-center gap-3">
                <a href={explorerAddress(b.chain.id, b.executor)} target="_blank" rel="noreferrer" className="font-mono text-xs text-signal hover:underline">
                  {shortHash(b.executor)}
                </a>
                <Button size="xs" variant="outline" disabled={!mine} title={mine ? undefined : "Connect this wallet to settle"} onClick={() => setSettling(b)}>
                  Settle
                </Button>
              </span>
            </div>
          ))}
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
        </div>
      )}
      {indexDown && (
        <Alert>
          <AlertTitle>Can&apos;t reach the index right now · retrying</AlertTitle>
          <AlertDescription>Rules, activity and PnL return when it answers. Positions, prices and balances below are read from the chains.</AlertDescription>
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
      {lookupFailed && (
        <Alert>
          <AlertTitle>Can&apos;t load all positions right now · retrying</AlertTitle>
          <AlertDescription>Positions with rules still show.</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <Tabs value={tab} onValueChange={setTab}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* a phone scrolls the tabs in their own row rather than the page sideways */}
              <TabsList className="max-w-full overflow-x-auto">
                <TabsTrigger value="positions">
                  Positions <span className="ml-1 text-ink-3 num">{open.length}</span>
                  {outOfRange.length > 0 && <span className="ml-1 rounded-[4px] bg-down-soft px-1 text-[11px] text-down num">{outOfRange.length} out</span>}
                </TabsTrigger>
                <TabsTrigger value="tokens">
                  Tokens <span className="ml-1 text-ink-3 num">{chainList.length * 3}</span>
                </TabsTrigger>
                <TabsTrigger value="rules">
                  Rules <span className="ml-1 text-ink-3 num">{indexDown ? "—" : liveRules.length}</span>
                </TabsTrigger>
                <TabsTrigger value="activity">Activity</TabsTrigger>
              </TabsList>
              <div className="flex flex-wrap items-center gap-2">
              {mine && open.length > 0 && (
                <Button size="sm" variant="outline" onClick={() => setOpening(true)}>
                  <PlusIcon data-icon="inline-start" /> New position
                </Button>
              )}
              {mine && (
                <>
                  <Button size="sm" variant="outline" onClick={() => setOrdering(true)}>
                    <PlusIcon data-icon="inline-start" /> New order
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setRebalancing(true)}>
                    <ScaleIcon data-icon="inline-start" /> Rebalance
                  </Button>
                  {open.length > 0 && (
                    <Button size="sm" variant="outline" onClick={() => setProtecting(true)} title="One price watched for every position: an exit on each, on both chains">
                      <ShieldIcon data-icon="inline-start" /> Protect all
                    </Button>
                  )}
                </>
              )}
              <ToggleGroup type="single" size="sm" variant="outline" value={chainFilter} onValueChange={(v) => v && setChainFilter(v)} aria-label="Chain" className="w-full sm:w-auto">
                <ToggleGroupItem value="all" className="flex-1 px-2.5 text-xs sm:flex-none">
                  All
                </ToggleGroupItem>
                {chainList.map((c) => (
                  <ToggleGroupItem key={c.key} value={c.key} className="flex-1 gap-1.5 px-2.5 text-xs sm:flex-none" aria-label={c.name}>
                    <ChainLogo chain={c} size={12} />
                    <span>{c.name.replace(" Sepolia", "")}</span>
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              </div>
            </div>

            <TabsContent value="positions" className="mt-4 flex flex-col gap-3">
              <div className="overflow-hidden rounded-lg border bg-card">
                <div className={cn("hidden gap-x-4 border-b px-4 py-2 text-[11px] uppercase tracking-wide text-ink-3", ROW_GRID, (shown.length || positionsLoading) && "lg:grid")}>
                  <span />
                  <span>Pool</span>
                  <span>Range · triggers</span>
                  <span className="text-right">Value</span>
                  <span className="text-right">PnL</span>
                  <span className="text-right">Fees</span>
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
                    {shown.map((v) => (
                      <PositionRow
                        key={`${v.live.chain.id}-${v.live.tokenId}`}
                        v={v}
                        rules={indexDown ? null : rulesFor(v.live.chain.id, v.live.tokenId)}
                        pnl={pnlFor(v)}
                        mine={mine}
                        href={`/position/${v.live.chain.key}/${v.live.tokenId}`}
                      />
                    ))}
                  </div>
                ) : (
                  <Empty className="py-12">
                    <EmptyHeader>
                      <EmptyTitle>{open.length ? "None on this chain" : mine ? "No open positions yet" : "No open v4 positions on Testnet"}</EmptyTitle>
                    </EmptyHeader>
                    {mine && !open.length && <EmptyDescription>Open one with its rules in a single step, centred on the price.</EmptyDescription>}
                    {!isDemo && !open.length && (
                      <EmptyContent className="flex-row flex-wrap justify-center">
                        {mine && (
                          <Button onClick={() => setOpening(true)}>
                            <PlusIcon data-icon="inline-start" /> Open a position with rules
                          </Button>
                        )}
                        <Button variant="outline" asChild>
                          <Link href={`/account/${testnet.demoWallet}`}>View the demo wallet</Link>
                        </Button>
                      </EmptyContent>
                    )}
                  </Empty>
                )}
              </div>
              <V3List positions={v3.flatMap((q) => q.data ?? [])} mine={mine} />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Lookup />
                {outOfRange.length > 0 && (
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-2">
                    <Switch checked={outOnly} onCheckedChange={setOutOnly} />
                    Only out of range ({outOfRange.length})
                  </label>
                )}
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
                    <PositionRow key={`${v.live.chain.id}-${v.live.tokenId}`} v={v} rules={[]} pnl={null} mine={mine} href={`/position/${v.live.chain.key}/${v.live.tokenId}`} />
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="tokens" className="mt-4">
              <TokensTab address={address as Address} mine={mine} wallets={wallets} rules={idx.data?.rules} chainKey={chainFilter} />
            </TabsContent>

            <TabsContent value="rules" className="mt-4">
              {indexDown ? <IndexDown /> : <RulesList rules={listedRules} mine={mine} onPick={(call, r, name) => setRuleTx({ call, r, name })} />}
            </TabsContent>

            <TabsContent value="activity" className="mt-4">
              {/* filters: what kind of entry, which chain */}
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <ToggleGroup type="single" size="sm" variant="outline" value={actKind} onValueChange={(v) => v && setActKind(v as typeof actKind)} aria-label="Show">
                  <ToggleGroupItem value="all">All</ToggleGroupItem>
                  <ToggleGroupItem value="acted">Rules acted</ToggleGroupItem>
                  <ToggleGroupItem value="skipped">Skipped or failed</ToggleGroupItem>
                  <ToggleGroupItem value="yours">Yours</ToggleGroupItem>
                </ToggleGroup>
                <ToggleGroup type="single" size="sm" variant="outline" value={actChain} onValueChange={(v) => v && setActChain(v)} aria-label="Network">
                  <ToggleGroupItem value="all">Both chains</ToggleGroupItem>
                  {chainList.map((c) => (
                    <ToggleGroupItem key={c.key} value={c.key}>
                      {c.name.replace(" Sepolia", "")}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
              <ActivityList
                actions={actions.concat(older.rows).filter((a) => {
                  const o = outcome(a.status, a.kind);
                  if (actChain !== "all" && chainById(a.chainId)?.key !== actChain) return false;
                  if (actKind === "acted") return a.kind === "reactive" && o === "done";
                  if (actKind === "skipped") return o === "skipped" || o === "failed";
                  if (actKind === "yours") return a.kind === "owner-run";
                  return true;
                })}
                rules={idx.data?.rules ?? []}
                ledger={(idx.data?.ledger ?? []).filter((l) => (actKind === "all" || actKind === "yours") && (actChain === "all" || chainById(l.chainId)?.key === actChain))}
                unavailable={indexDown}
                empty={actKind === "all" && actChain === "all" ? undefined : "nothing matches these filters"}
              />
              {/* the index sends the latest 40; older ones page in, 40 at a time, until there are none */}
              {totalActions > actions.length + older.rows.length && !older.end && (
                <div className="mt-3 flex justify-center">
                  <Button variant="outline" size="sm" disabled={older.loading} onClick={showOlder}>
                    {older.loading ? "Loading…" : `Show older · ${totalActions - actions.length - older.rows.length} more`}
                  </Button>
                </div>
              )}
              {older.error && <p className="mt-2 text-center text-xs text-down">Can&apos;t load older activity right now. Try again.</p>}
            </TabsContent>
          </Tabs>
        </div>

        <aside>
          <div className="xl:sticky xl:top-24">
            <MoneyPanel
              mine={mine}
              positionsValue={positionsLoading || (!priced.length && unpriced > 0) ? null : value}
              positionsCount={priced.length}
              unpriced={unpriced}
              fees={positionsLoading || (!priced.length && unpriced > 0) ? null : fees}
              wallets={wallets.map((q) => q.data ?? (q.isError ? null : undefined))}
              budgets={budgets.map((q) => q.data ?? (q.isError ? null : undefined))}
              perAction={perAction}
              moves={idx.data?.moves ?? []}
              loading={positionsLoading}
              actionsKnown={!!idx.data}
              onCollectAll={() => setCollecting(true)}
            />
          </div>
        </aside>
      </div>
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

function RulesList({ rules, mine, onPick }: { rules: RuleRow[]; mine: boolean; onPick: (call: RuleCall, r: RuleRow, name: string) => void }) {
  if (!rules.length)
    return (
      <Empty className="border border-dashed py-10">
        <EmptyHeader>
          <EmptyTitle>No rules yet</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {[...rules].sort((a, b) => stateRank[stateOf(a)] - stateRank[stateOf(b)]).map((r) => {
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
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-signal-soft">
                <RuleGlyph kind={glyphOf(r, frame)} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{describe(r, frame)}</span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
                  {chain && <ChainLogo chain={chain} size={12} />}
                  {chain?.name} · {pool?.label ?? "pool"} ·{" "}
                  {before?.tokenId && before.tokenId !== "0" ? (
                    <Link href={`/position/${chainKeyOf(r.chainId)}/${before.tokenId}`} className="text-signal hover:underline">
                      next step after #{before.tokenId}
                    </Link>
                  ) : (
                    "order"
                  )}
                </span>
                {NEEDS_YOU.includes(st) && <span className="mt-0.5 block text-xs text-down">{stopWhy(r)}</span>}
              </span>
              <StatusChip tone={stateTone[st]} live={st === "watching"}>
                {stateLabel[st]}
              </StatusChip>
              {mine && st !== "deleted" && st !== "completed" && st !== "retired" && <RuleControls r={r} name="Order" canAct={false} onPick={(call) => onPick(call, r, "Order")} />}
            </li>
          );
        return (
          <li key={r.id}>
            <Link href={`/position/${chainKeyOf(r.chainId)}/${r.tokenId}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:outline-none">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-signal-soft">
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
