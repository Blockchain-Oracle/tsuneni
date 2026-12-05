"use client";

import { TapTip } from "@/components/marks/info-tip";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, ChevronDownIcon, CornerDownRightIcon, ExternalLinkIcon, EyeIcon, PlusIcon, ArrowDownUpIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQueryFlag } from "@/hooks/use-query-flag";
import { useLandOn } from "@/hooks/use-land-on";
import { POSITION_ACTIVITY } from "@/lib/address";
import { useLastDefined } from "@/hooks/use-last-defined";
import { useEffect, useRef, useState } from "react";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { StatusChip } from "@/components/marks/status-chip";
import { ChainLogo, TokenPair, AmountText, Unit } from "@/components/marks/token-pair";
import { WatchLine } from "@/components/marks/watch-line";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { TestPrice } from "@/features/ticket/test-price";
import { ActivityList } from "@/features/activity/activity-list";
import { OffRange } from "@/features/errors/off-range";
import { useAccountIndex, useLivePosition, usePoolPrice, usePositionIndex, usePrices, valued } from "@/features/data/hooks";
import { notchesFor } from "@/features/home/position-row";
import { AddRuleDialog } from "@/features/position/add-rule/add-rule-dialog";
import { seedFromParams } from "@/features/position/add-rule/seed";
import { MovePriceDialog, moveTargets } from "@/features/position/move-price";
import { type ManageKind, ManageDialog, PositionActions } from "@/features/position/position-actions";
import { MoveRuleDialog } from "@/features/position/move-rule-dialog";
import { PausedNote, type RuleCall, RuleControls, RuleTxDialog, StoppedNote } from "@/features/position/rule-controls";
import { LiquidityDialog } from "@/features/position/liquidity-dialog";
import { useWayIn } from "@/features/try/way-in";
import { HedgeCard } from "@/features/hedge/hedge-card";
import { pnlOf } from "@/features/position/pnl";
import { type ChartLine, PriceChart } from "@/features/position/price-chart";
import { CandleChart } from "@/features/charts/candle-chart";
import { ChartStyleToggle, useChartStyle } from "@/features/charts/chart-controls";
import { candlesFromPrices } from "@/features/pools/pool-series";
import { ago, amount as fmt, pct, price as fmtPrice, quoteValue, shortHash, signedQuote } from "@/lib/format";
import type { RuleRow } from "@/lib/indexer";
import { priceAt, type PriceFrame } from "@/lib/price";
import { describe, glyphOf, groupLadders, isRecurring, nextTrigger, payoutWords, stateLabel, stateOf, stateTone, stepShare, triggerTicks, TRIGGER } from "@/lib/rules";
import { jobName, orderSize } from "@/lib/words";
import { type LivePosition, positionManagerAbi } from "@/lib/chain";
import { wagmiConfig } from "@/lib/wagmi";
import { switchChain, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { chainById, chainList, POOL_TAG, poolOn, testnet } from "@/modes/testnet";
import { useNow } from "@/hooks/use-now";
import { useMounted } from "@/hooks/use-mounted";
import { forgetKept, keptFor } from "@/lib/kept";
import { useOnline } from "@/hooks/use-online";
import Image from "next/image";

const INTERVALS = { "1D": 86400, "1W": 7 * 86400, "1M": 30 * 86400, All: 0 } as const;

/** A number on the position. `sub` only where it changes the meaning; `hint` (the label's tooltip) for the rest. */
/** The quote token after a KPI's figure, with its logo, in the strip's small grey. */
function QuoteUnit({ frame }: { frame: { quote: { symbol: string; logo: string } } }) {
  return <Unit symbol={frame.quote.symbol} logo={frame.quote.logo} className="ml-1.5 text-sm font-normal text-ink-3" />;
}

function Kpi({ label, children, sub, hint }: { label: string; children: React.ReactNode; sub?: React.ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-1">
      {hint ? (
        <TapTip className="label-micro w-fit cursor-help text-left underline decoration-dotted underline-offset-4" tip={hint}>
          {label}
        </TapTip>
      ) : (
        <span className="label-micro">{label}</span>
      )}
      <span className="num-display text-[26px] leading-8 font-medium">{children}</span>
      {sub && <span className="text-xs text-ink-3 num">{sub}</span>}
    </div>
  );
}

export function PositionScreen({ chainId, tokenId }: { chainId: number; tokenId: string }) {
  const chain = chainById(chainId)!;
  const { address: me } = useConnectedWallet();
  const idx = usePositionIndex(chainId, tokenId);
  const acting = false;
  const liveQ = useLivePosition(chainId, tokenId, acting);
  // a burned v4 position reads back an empty pool key; the index still knows its pool and range
  const known = idx.data?.position ?? null;
  // the index down with nothing cached: rules, activity and PnL are unknown, never "none"
  const indexDown = !idx.data && (idx.isError || idx.failureCount > 0);
  const closedPool = liveQ.data?.missing && known?.pool && known.lower != null && known.upper != null ? poolOn(chain, known.pool) : undefined;
  const slot = usePoolPrice(chainId, closedPool?.id);
  const live: LivePosition | undefined =
    closedPool && known?.lower != null && known.upper != null && liveQ.data && slot.data
      ? { ...liveQ.data, poolKey: closedPool.key, poolId: closedPool.id, tickLower: known.lower, tickUpper: known.upper, tick: slot.data.tick, sqrtPriceX96: slot.data.sqrtPriceX96, missing: false }
      : liveQ.data;
  const v = live ? valued(live) : null;
  const frame = v?.frame;
  const prices = usePrices(chainId, live?.poolId);
  // a rule's chained next step is a token order (no position), so it's found among the owner's rules
  const ownerIdx = useAccountIndex(live?.owner ?? "");
  const stepAfter = (r: RuleRow) =>
    r.next ? ownerIdx.data?.rules.find((x) => x.chainId === r.chainId && x.executor.toLowerCase() === r.executor.toLowerCase() && x.ruleId === r.next) : undefined;
  const [interval, setInterval] = useState<keyof typeof INTERVALS>("1W");
  // "?add=1" opens Add rule on arrival (the replaced position's "Add it again on #N" link); "?add=exit&falls=…" opens it
  // filled in (add-rule/seed.ts: the AI connector's "Open in Tsuneni")
  const search = useSearchParams();
  // a link to what its rules did (#activity) lands on Activity once the page settles
  useLandOn(POSITION_ACTIVITY, null);
  const [seed, setSeed] = useState(() => seedFromParams(search));
  const [adding, setAdding] = useState(search.get("add") === "1" || !!seed);
  // "?move=1" opens Move the price on arrival (Open with rules' next step)
  const [moving, setMoving] = useQueryFlag("move");
  // the dialog keeps the position as it opened, so its done state survives the position being burned
  // a rule action's dialog keeps the rule as it was opened: it outlives the card (a deleted rule leaves the list)
  const [movingRule, setMovingRule] = useState(false);
  const [ruleTx, setRuleTx] = useState<{ call: RuleCall; r: RuleRow; name: string } | null>(null);
  // Edit opens Add rule on the rule as saved
  const [editingRule, setEditingRule] = useState<RuleRow | null>(null);
  // "?rule=12&do=pause" opens that rule's own step once the rules load (the Telegram bot's Edit, Pause, Resume, Renew
  // and Delete buttons): it only opens the dialog, the person still reviews and signs it
  const deepRule = useRef(
    ((r, call) => (r && ["edit", "pause", "resume", "renew", "delete"].includes(call ?? "") ? { ruleId: r, call: call as RuleCall } : null))(search.get("rule"), search.get("do")),
  );
  // Add a next step: the exit saved again with one, then the old one deleted
  const [addingNext, setAddingNext] = useState<RuleRow | null>(null);
  // Keep it moved this position from a test wallet: its rules, to set up again in this wallet (`position-kept`)
  const [settingUp, setSettingUp] = useState<RuleRow | null>(null);
  const mounted = useMounted();
  const [keptVersion, setKeptVersion] = useState(0);
  const kept = mounted && keptVersion >= 0 ? keptFor(chain.id, tokenId) : [];
  const [managing, setManaging] = useState<{ kind: ManageKind; opened: { live: LivePosition; frame: PriceFrame } } | null>(null);
  const [liquidity, setLiquidity] = useState<{ kind: "add" | "remove"; live: LivePosition; frame: PriceFrame } | null>(null);
  const wayIn = useWayIn();

  const mine = !!me && !!live?.owner && me.toLowerCase() === live.owner.toLowerCase();
  const thisRules = (idx.data?.rules ?? []).filter((r) => r.tokenId === tokenId && stateOf(r) !== "deleted");
  const onCurrent = thisRules.filter((r) => r.executor.toLowerCase() === chain.executor.toLowerCase());
  const older = thisRules.filter((r) => r.executor.toLowerCase() !== chain.executor.toLowerCase());
  const lineage = idx.data?.lineage ?? [];
  const at = lineage.findIndex((p) => p.tokenId === tokenId);
  const from = at > 0 ? lineage[at - 1] : undefined;
  const into = idx.data?.position?.replacedBy ?? null;
  const burned = liveQ.isSuccess && !live?.owner;
  // Move the price (Testnet): watching rules whose trigger is this position's own pool, with a trigger to cross
  // (a rule still reaching the Watcher counts: the dialog waits for it before the swap)
  const watchingHere = onCurrent.filter((r) => ["watching", "mirroring"].includes(stateOf(r)) && (!r.triggerPool || r.triggerPool.toLowerCase() === live?.poolId.toLowerCase()));
  // Move the price is a Testnet tool (its chain has a price mover): Mainnet prices move on their own
  const movable = !!live?.owner && !!frame && !!live.chain.priceMover && moveTargets(watchingHere, frame, live.tick).length > 0;
  // Move the price keeps its position while the screen reloads it (the rule it set off re-ranges it away)
  const moveLive = useLastDefined(live?.owner ? live : undefined, live?.owner ? `${live.chain.id}-${live.tokenId}-${live.readAt}-${live.tick}` : undefined);
  const moveFrame = useLastDefined(frame, frame ? `${frame.base.address}-${frame.quote.address}` : undefined);
  const moveRules = useLastDefined(watchingHere.length ? watchingHere : undefined, watchingHere.map((r) => `${r.id}-${r.version}-${r.mirroredVersion}`).join(",") || undefined);
  const empty = !!live && live.liquidity === 0n;

  useEffect(() => {
    const want = deepRule.current;
    const r = want && onCurrent.find((x) => x.ruleId === want.ruleId);
    if (!want || !r) return;
    deepRule.current = null;
    if (want.call === "edit") setEditingRule(r);
    else setRuleTx({ call: want.call, r, name: jobName(r, frame) });
  }, [onCurrent, frame]);

  const now = useNow();
  const online = useOnline();
  // the fix for a lost approval: set it again on the position manager (the owner only)
  const [allowing, setAllowing] = useState(false);
  const allowAgain = async () => {
    setAllowing(true);
    try {
      await switchChain(wagmiConfig, { chainId: chain.id });
      const hash = await writeContract(wagmiConfig, { address: chain.positionManager, abi: positionManagerAbi, functionName: "setApprovalForAll", args: [chain.executor, true], chainId: chain.id });
      await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
      await liveQ.refetch();
    } catch {
      // declined or failed: the alert stays, with its button
    } finally {
      setAllowing(false);
    }
  };
  // the window and the live candle move by the minute, not with the page's one-second clock
  const minute = now ? Math.floor(now / 60_000) * 60 : 0;
  const windowStart = INTERVALS[interval] && minute ? minute - INTERVALS[interval] : 0;
  // the React Compiler memoises what follows on its inputs, so a chart's data only changes when they do
  const points = !frame || !prices.data ? [] : prices.data.filter((p) => Number(p.time) >= windowStart).map((p) => ({ time: Number(p.time), price: priceAt(frame, p.tick) }));
  const [chartStyle, setChartStyle] = useChartStyle();
  const livePrice = v?.price ?? null;
  const candles = chartStyle === "candles" ? candlesFromPrices(points, livePrice, minute) : [];

  const rangeLow = v?.low ?? null;
  const rangeHigh = v?.high ?? null;
  const inRange = !!v?.inRange;
  // the range shaded between its two edges, green while the price is in it, gold once it leaves
  const band = rangeLow != null && rangeHigh != null ? { low: rangeLow, high: rangeHigh, tone: inRange ? ("up" as const) : ("wait" as const) } : null;
  const lines: ChartLine[] = (() => {
    if (rangeLow == null || rangeHigh == null || !frame) return [];
    const out: ChartLine[] = [
      { price: rangeLow, tone: inRange ? "up" : "wait", title: "Range low", dashed: true },
      { price: rangeHigh, tone: inRange ? "up" : "wait", title: "Range high", dashed: true },
    ];
    for (const r of onCurrent.filter((r) => stateOf(r) === "watching" || stateOf(r) === "mirroring")) {
      // a Keep rule with no buffer acts at the range edges, already drawn; with one, it acts a little past them
      if (r.trigger === TRIGGER.OUT_OF_RANGE && !r.buffer) continue;
      const size = orderSize(r);
      for (const t of triggerTicks(r)) out.push({ price: priceAt(frame, t), tone: "signal", title: size ? `${jobName(r, frame)} · ${size}` : jobName(r, frame) });
    }
    return out;
  })();

  // a replaced position's PnL lives on the lineage's newest position, which holds the money now
  const pnl = !into && v && frame && v.value != null && v.fees != null ? pnlOf(idx.data?.cashFlows ?? [], frame, v.value, v.fees) : null;

  if ((liveQ.isError || live?.missing) && idx.isSuccess && !idx.data.position)
    return (
      <OffRange
        label={`#${tokenId} · ${chain.name}`}
        title={`Position #${tokenId} isn't on ${chain.name}`}
        line="It may live on the other chain, or the number is a digit off."
        actions={
          <>
            {chainList
              .filter((c) => c.id !== chainId)
              .map((c) => (
                <Button key={c.key} asChild>
                  <Link href={`/positions/v4/${c.key}/${tokenId}`}>Look on {c.name}</Link>
                </Button>
              ))}
            <Button variant="ghost" asChild>
              <Link href={me ? `/portfolio/${me}` : `/portfolio/${testnet.demoWallet}`}>Portfolio</Link>
            </Button>
          </>
        }
      />
    );

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-center gap-4">
        <TokenPair base={frame?.base} quote={frame?.quote} chain={chain} size={40} />
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
            {frame ? `${frame.base.symbol}/${frame.quote.symbol}` : <Skeleton className="h-7 w-32" />}
            {/* the fee tier opens the pool's home: its liquidity, positions, rules and swaps */}
            {live && (
              <Link
                href={`/explore/pools/${chain.key}/${live.poolId}`}
                title="Open this pool"
                className="rounded-[4px] bg-muted px-1.5 py-0.5 text-xs font-medium text-ink-2 num underline-offset-2 hover:text-foreground hover:underline"
              >
                {(live.poolKey.fee / 10000).toFixed(2)}% pool
              </Link>
            )}
            <span className="inline-flex items-center gap-1 rounded-[4px] bg-muted px-1.5 py-0.5 text-xs font-medium text-ink-2">
              <Image src="/logos/uniswap.svg" alt="Uniswap" width={12} height={12} /> v4
            </span>
          </h1>
          {/* wraps by item, each separator going with the item after it, so a line never ends on "·" */}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-3">
            <span className="font-mono">#{tokenId}</span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <ChainLogo chain={chain} size={12} />
              {chain.name}
            </span>
            <span className="inline-flex items-center gap-2 whitespace-nowrap">
              {live?.owner ? (
                <Link href={`/portfolio/${live.owner}`} className="hover:text-foreground">
                  {mine ? "yours" : `owner ${shortHash(live.owner)}`}
                </Link>
              ) : burned ? (
                "closed"
              ) : (
                "…"
              )}
              <a href={`${chain.explorer}/token/${chain.positionManager}/instance/${tokenId}`} target="_blank" rel="noreferrer" aria-label="Open the position NFT on the explorer" className="hover:text-foreground">
                <ExternalLinkIcon className="size-3.5" />
              </a>
            </span>
            {live?.owner && !mine && (
              <span className="inline-flex items-center gap-1 rounded-sm bg-muted px-1.5 py-0.5 text-xs font-medium text-ink-2">
                <EyeIcon className="size-3" /> Not your wallet · view only
              </span>
            )}
          </div>
          {from && (
            <div className="mt-1 text-xs text-ink-3">
              Re-ranged from{" "}
              <Link href={`/positions/v4/${chain.key}/${from.tokenId}`} className="font-mono text-signal-ink hover:underline">
                #{from.tokenId}
              </Link>
              {at > 1 && ` · ${at} re-ranges so far`}
            </div>
          )}
        </div>
      </div>
      {/* wraps on a phone: chip, Manage and Add rule; Move the price sits under the range (T5) */}
      <div className="flex flex-wrap items-center gap-2">
        {burned ? (
          <StatusChip tone="muted">{into ? "Re-ranged" : "Closed"}</StatusChip>
        ) : (
          v &&
          !empty && (
            <StatusChip tone={v.inRange ? "up" : "wait"} live>
              {v.inRange ? "In range" : "Out of range"}
            </StatusChip>
          )
        )}
        {mine && live?.owner && !empty && frame && (
          <PositionActions
            onPick={(kind) => setManaging({ kind, opened: { live, frame } })}
            onLiquidity={(kind) => setLiquidity({ kind, live, frame })}
            onMovePrice={movable && online ? () => (me ? setMoving(true) : wayIn.open({ action: "move the price" })) : undefined}
          />
        )}
        {live?.owner && !empty && (
          <Button variant="signal" onClick={() => setAdding(true)} disabled={!online} title={online ? undefined : "Needs a connection"}>
            <PlusIcon data-icon="inline-start" /> Add rule
          </Button>
        )}
      </div>
    </div>
  );

  // share of the pool's active liquidity (in range only) and fee APR since the last liquidity change
  const share = live && v?.inRange && live.poolLiquidity > 0n ? Number((live.liquidity * 1_000_000n) / live.poolLiquidity) / 10_000 : null;
  const lastChange = (idx.data?.cashFlows ?? []).filter((f) => f.tokenId === tokenId).at(-1);
  const since = lastChange && now ? now / 1000 - Number(lastChange.time) : null;
  const feeApr = v?.fees != null && v.value && since && since > 3600 ? (v.fees / v.value) * ((365 * 86400) / since) * 100 : null;

  const kpis = (
    <div className="grid grid-cols-2 gap-x-6 gap-y-5 rounded-lg border bg-card p-5">
      <Kpi label="Value" sub={burned ? "closed: nothing left in it" : v?.base && v.quote && frame ? <TwoAmounts a={`${fmt(v.base.amount)} ${frame.base.symbol}`} b={`${fmt(v.quote.amount)} ${frame.quote.symbol}`} /> : undefined}>
        {v?.value != null ? <>{quoteValue(v.value)}{frame && <QuoteUnit frame={frame} />}</> : <Skeleton className="h-8 w-24" />}
      </Kpi>
      <Kpi label="Uncollected fees" sub={burned ? "collected when it closed" : v?.base && v.quote && frame ? <TwoAmounts a={`${fmt(v.base.fees)} ${frame.base.symbol}`} b={`${fmt(v.quote.fees)} ${frame.quote.symbol}`} /> : undefined}>
        {v?.fees != null ? <>{quoteValue(v.fees)}{frame && <QuoteUnit frame={frame} />}</> : <Skeleton className="h-8 w-20" />}
      </Kpi>
      <Kpi
        label="PnL"
        sub={
          into ? (
            <>
              across the lineage, on{" "}
              <Link href={`/positions/v4/${chain.key}/${into}`} className="font-mono text-signal-ink hover:underline">
                #{into}
              </Link>
            </>
          ) : pnl ? (
            `${burned ? "realised · " : ""}since ${new Date(pnl.since).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
          ) : idx.isLoading || (!v && !burned) ? undefined : indexDown ? (
            "index unreachable"
          ) : (
            "no indexed deposits"
          )
        }
      >
        {pnl ? (
          <span className={Math.abs(pnl.pnl) < 0.005 ? "" : pnl.pnl > 0 ? "text-up" : "text-down"}>
            {Math.abs(pnl.pnl) < 0.005 ? "0.00" : signedQuote(pnl.pnl)}
            {frame && <QuoteUnit frame={frame} />}
            {Math.abs(pnl.pnl) >= 0.005 && pnl.deposited > 0 && <span className="ml-1.5 text-sm">{pct((pnl.pnl / pnl.deposited) * 100, true)}</span>}
          </span>
        ) : idx.isLoading || (!v && !burned) ? (
          <Skeleton className="h-8 w-20" />
        ) : (
          <span className="text-ink-3">—</span>
        )}
      </Kpi>
      {/* while the position or the index is still loading, a skeleton: unknown is never shown as "none" */}
      <Kpi
        label="Fee APR"
        hint="Fees so far, yearly, since the last liquidity change"
        sub={burned ? "closed" : !v || idx.isLoading || feeApr != null ? undefined : since != null && since <= 3600 ? "too early to say" : "no indexed history"}
      >
        {feeApr != null && !burned ? pct(feeApr) : !burned && (!v || idx.isLoading) ? <Skeleton className="h-8 w-16" /> : <span className="text-ink-3">—</span>}
      </Kpi>
      <Kpi label="Share of the pool" hint="Of the liquidity active at today's price" sub={burned ? "closed" : v && !v.inRange ? "out of range: earns nothing" : undefined}>
        {share != null ? `${share < 0.1 ? "< 0.1" : share.toFixed(1)}%` : !v && !burned ? <Skeleton className="h-8 w-16" /> : <span className="text-ink-3">—</span>}
      </Kpi>
      <Kpi label={`${frame?.base.symbol ?? ""} price`} hint={live ? `Read from the pool ${ago(live.readAt)}` : undefined}>
        {v?.price != null ? fmtPrice(v.price) : <Skeleton className="h-8 w-20" />}
      </Kpi>
      <div className="col-span-2">
        {v?.low != null && v.high != null ? (
          <>
            <div className="pt-6">
              <WatchLine low={v.low} high={v.high} price={v.price} notches={notchesFor(onCurrent, v)} inRange={v.inRange} size="kpi" />
            </div>
            <dl className="mt-2 grid grid-cols-3 text-sm num">
              <div>
                <dt className="label-micro">Low</dt>
                <dd>{fmtPrice(v.low)}</dd>
              </div>
              <div className="text-center">
                <dt className="label-micro">{burned ? "Price now" : v.inRange ? "Price · in" : "Price · out"}</dt>
                <dd className={v.inRange ? "whitespace-nowrap" : "whitespace-nowrap text-wait"}>
                  {v.price == null
                    ? "—"
                    : !v.inRange && fmtPrice(v.price) === fmtPrice(v.low)
                      ? `just below ${fmtPrice(v.price)}`
                      : !v.inRange && fmtPrice(v.price) === fmtPrice(v.high)
                        ? `just above ${fmtPrice(v.price)}`
                        : fmtPrice(v.price)}
                </dd>
              </div>
              <div className="text-right">
                <dt className="label-micro">High</dt>
                <dd>{fmtPrice(v.high)}</dd>
              </div>
            </dl>
            {/* a Testnet tool sits with the price it moves and the notches it crosses, never beside Add rule (T5) */}
            {movable && !burned && (
              <div className="mt-2 flex justify-center">
                <button
                  type="button"
                  onClick={() => (me ? setMoving(true) : wayIn.open({ action: "move the price" }))}
                  disabled={!online}
                  title={online ? "A real swap from Tsuneni's Testnet reserve, a few ticks past a rule's trigger" : "Needs a connection"}
                  className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-signal-ink underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:text-ink-3 disabled:no-underline"
                >
                  <ArrowDownUpIcon className="size-3" /> Move the price <span className="font-normal text-ink-3">· Testnet</span>
                </button>
              </div>
            )}
          </>
        ) : (
          <Skeleton className="h-16 w-full" />
        )}
      </div>
    </div>
  );

  const chart = (
    <div className="rounded-lg border bg-card">
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <div>
          <div className="label-micro">
            {frame ? `${frame.base.symbol} in ${frame.quote.symbol}` : "Price"} · {POOL_TAG}
          </div>
          <div className="flex items-center gap-2">
            <span className="num-display text-2xl font-medium">{v?.price != null ? fmtPrice(v.price) : "…"}</span>
            {v?.price != null && <TestPrice />}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ChartStyleToggle value={chartStyle} onChange={setChartStyle} />
          <ToggleGroup type="single" variant="outline" size="sm" value={interval} onValueChange={(x) => x && setInterval(x as keyof typeof INTERVALS)} aria-label="Period">
            {Object.keys(INTERVALS).map((k) => (
              <ToggleGroupItem key={k} value={k} className="px-3 text-xs">
                {k}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </div>
      <div className="px-2 pb-2">
        {prices.isLoading || !frame ? (
          <Skeleton className="m-3 h-[280px]" />
        ) : points.length < 2 ? (
          <div className="flex h-[300px] flex-col items-center justify-center gap-3 text-sm text-ink-3">
            Not enough swaps in this window
            {interval !== "All" && (
              <Button size="sm" variant="outline" onClick={() => setInterval("All")}>
                Show all
              </Button>
            )}
          </div>
        ) : chartStyle === "candles" ? (
          <CandleChart candles={candles} lines={lines} band={band} volume={false} label="The pool's price as candles, with the range shaded and each rule's trigger" />
        ) : (
          <PriceChart points={points} live={v?.price} lines={lines} band={band} windowStart={windowStart} />
        )}
      </div>
    </div>
  );

  const rulesSection = (
    // the walkthrough points here only on an open position: a closed or re-ranged one has no rules of its own to show
    <section aria-labelledby="rules-h" data-tour={liveQ.isSuccess && live?.owner && !into ? "position-rules" : undefined} className="flex flex-col gap-3">
      {/* on a phone the Rules tab already says it: the heading stays for screen readers. Add rule is the header's. */}
      <h2 id="rules-h" className="text-base font-semibold max-lg:sr-only">
        Rules <span className="text-ink-3 num">{onCurrent.length}</span>
      </h2>
      {idx.isLoading ? (
        <Skeleton className="h-20 w-full" />
      ) : indexDown ? (
        <Empty className="border border-dashed py-8">
          <EmptyHeader>
            <EmptyTitle>Can&apos;t reach the index right now</EmptyTitle>
            <EmptyDescription>Rules show when it answers.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : onCurrent.length ? (
        <ul className="flex flex-col gap-2">
          {groupLadders(onCurrent).map((item) =>
            Array.isArray(item) ? (
              <LadderCard
                key={item[0]!.id}
                rungs={item}
                frame={frame}
                price={v?.price ?? null}
                mine={mine && !!live?.owner}
                tick={live?.tick}
                onPick={(r, call) => (call === "edit" ? setEditingRule(r) : call === "duplicate" ? setSettingUp(r) : call === "next" ? setAddingNext(r) : setRuleTx({ call, r, name: jobName(r, frame) }))}
              />
            ) : (
            <RuleCard
              key={item.id}
              r={item}
              then={stepAfter(item)}
              frame={frame}
              price={v?.price ?? null}
              mine={mine && !!live?.owner}
              tick={live?.tick}
              dueAt={idx.data?.waits?.find((w) => w.id === item.id)?.dueAt ?? null}
              onPick={(call) =>
                call === "edit" ? setEditingRule(item) : call === "duplicate" ? setSettingUp(item) : call === "next" ? setAddingNext(item) : setRuleTx({ call, r: item, name: jobName(item, frame) })
              }
            />
            ),
          )}
        </ul>
      ) : (
        <Empty className="border border-dashed py-8">
          <EmptyHeader>
            <EmptyTitle>{into ? "No rules here now" : "No rules on this position"}</EmptyTitle>
            {into && (
              <EmptyDescription>
                {older.length ? "Its rule was on an older contract and stopped · " : "A re-range takes its rules along · "}
                <Link href={`/positions/v4/${chain.key}/${into}${older.length ? "?add=1" : ""}`} className="text-signal-ink hover:underline">
                  {older.length ? `Add it again on #${into}` : `Open #${into}`}
                </Link>
              </EmptyDescription>
            )}
          </EmptyHeader>
        </Empty>
      )}
      {older.length > 0 && !into && (
        <p className="text-xs text-ink-3">
          {older.length} rule{older.length > 1 ? "s" : ""} on an older contract no longer act{older.length > 1 ? "" : "s"}: {older.map((r) => describe(r, frame)).join(" · ")}
          {live?.owner && !empty && (
            <>
              {" · "}
              <button type="button" onClick={() => setAdding(true)} className="text-signal-ink hover:underline">
                Add it again
              </button>
            </>
          )}
        </p>
      )}
    </section>
  );

  // the position's own Add, Remove and opening deposit too (the indexed cash flows across its lineage)
  const activity = <ActivityList actions={idx.data?.actions ?? []} rules={idx.data?.rules ?? []} flows={idx.data?.cashFlows ?? []} unavailable={indexDown} />;

  return (
    <div className="flex flex-col gap-6">
      <Link href={live?.owner ? `/portfolio/${live.owner}` : "/"} className="inline-flex w-fit items-center gap-1 text-sm text-ink-3 hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> Portfolio
      </Link>
      {header}

      {/* moved here from a test wallet (Keep it): its rules stopped on the way; set them up again in this wallet */}
      {mine && kept.length > 0 && (
        <Alert>
          <AlertTitle>Moved from your test wallet · set its rules up again</AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <span>Rules stay with the wallet that set them. Each one below opens Add rule with its settings, for this wallet to sign.</span>
            <ul className="flex flex-col gap-1.5">
              {kept.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-foreground">{describe(r, frame ?? undefined)}</span>
                  <span className="flex gap-2">
                    <Button size="xs" onClick={() => setSettingUp(r)} disabled={!live || !frame}>
                      Set up again
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        forgetKept(chain.id, tokenId, r.id);
                        setKeptVersion((n) => n + 1);
                      }}
                    >
                      Dismiss
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {(into || (empty && !burned)) && (
        <Alert>
          <AlertTitle>{into ? `Re-ranged into #${into}` : "This position is empty"}</AlertTitle>
          <AlertDescription className="flex items-center gap-2">
            {into ? (
              <Link href={`/positions/v4/${chain.key}/${into}`} className="inline-flex items-center gap-1 text-signal-ink hover:underline">
                Open #{into} <ArrowRightIcon className="size-3.5" />
              </Link>
            ) : (
              "Its liquidity was removed. Its history stays below."
            )}
          </AlertDescription>
        </Alert>
      )}
      {live?.owner && !live.executorApproved && onCurrent.some((r) => ["watching", "mirroring"].includes(stateOf(r))) && (
        <Alert variant="destructive">
          <AlertTitle>Tsuneni isn&apos;t allowed on this position any more, so its rules can&apos;t act</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2">
            The approval on {chain.name}&apos;s position manager was turned off.
            {mine ? (
              <Button size="xs" variant="outline" onClick={allowAgain} disabled={allowing}>
                {allowing ? "Allow in your wallet…" : "Allow again"}
              </Button>
            ) : (
              <span className="text-ink-3">Only the owner can allow it again.</span>
            )}
          </AlertDescription>
        </Alert>
      )}
      {liveQ.isError && (
        <Alert>
          <AlertTitle>Can&apos;t read this position from {chain.name} right now</AlertTitle>
          <AlertDescription>Showing what the index has; live values return when the chain answers.</AlertDescription>
        </Alert>
      )}

      {/* desktop: chart + activity left, numbers + rules right; phone: tabs */}
      <div className="hidden gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-6">
          {chart}
          <section aria-labelledby="act-h" data-land={POSITION_ACTIVITY} className="flex scroll-mt-24 flex-col gap-3">
            <h2 id="act-h" className="text-base font-semibold">Activity</h2>
            {activity}
          </section>
        </div>
        <div className="flex flex-col gap-6">
          {rulesSection}
          {live && <HedgeCard live={live} />}
          {kpis}
        </div>
      </div>
      <Tabs defaultValue="rules" className="lg:hidden">
        <TabsList className="w-full">
          <TabsTrigger value="rules" className="flex-1">Rules <span className="ml-1 text-ink-3 num">{onCurrent.length}</span></TabsTrigger>
          <TabsTrigger value="metrics" className="flex-1">Metrics</TabsTrigger>
          <TabsTrigger value="chart" className="flex-1">Chart</TabsTrigger>
        </TabsList>
        <TabsContent value="metrics" className="mt-4 flex flex-col gap-4">{kpis}</TabsContent>
        <TabsContent value="chart" className="mt-4">{chart}</TabsContent>
        <TabsContent value="rules" className="mt-4 flex flex-col gap-6">
          {rulesSection}
          {live && <HedgeCard live={live} />}
          {/* titled as on a desktop: an empty list alone read as "Nothing yet" about nothing */}
          <section aria-labelledby="act-h-phone" data-land={POSITION_ACTIVITY} className="flex scroll-mt-24 flex-col gap-3">
            <h2 id="act-h-phone" className="text-base font-semibold">Activity</h2>
            {activity}
          </section>
        </TabsContent>
      </Tabs>

      {live && frame && (
        <AddRuleDialog
          open={adding || !!editingRule || !!settingUp || !!addingNext}
          onOpenChange={(o) => {
            if (o) return;
            setAdding(false);
            setSeed(null);
            setEditingRule(null);
            setSettingUp(null);
            setAddingNext(null);
          }}
          live={live}
          frame={frame}
          // the rule being edited, or the exit being replaced by Add a next step, isn't "already there"
          existing={onCurrent.filter((r) => r.id !== editingRule?.id && r.id !== addingNext?.id)}
          editing={editingRule}
          prefill={settingUp}
          seed={adding ? seed : null}
          replaces={addingNext}
          onSaved={() => {
            if (!settingUp) return;
            forgetKept(chain.id, tokenId, settingUp.id);
            setKeptVersion((n) => n + 1);
          }}
          onMove={() => {
            setAdding(false);
            setMovingRule(true);
          }}
        />
      )}
      {movingRule && live?.owner && frame && <MoveRuleDialog live={live} frame={frame} rules={onCurrent} onClose={() => setMovingRule(false)} />}
      {ruleTx && live && (
        <RuleTxDialog
          key={`${ruleTx.r.id}-${ruleTx.call}`}
          call={ruleTx.call}
          r={ruleTx.r}
          then={stepAfter(ruleTx.r)}
          tick={live.tick}
          name={ruleTx.name}
          onSwitch={(call) => setRuleTx({ ...ruleTx, call })}
          onClose={() => setRuleTx(null)}
        />
      )}
      {liquidity && <LiquidityDialog kind={liquidity.kind} live={liquidity.live} frame={liquidity.frame} onClose={() => setLiquidity(null)} />}
      {managing && (
        <ManageDialog
          kind={managing.kind}
          opened={managing.opened}
          live={live}
          frame={frame}
          stopping={onCurrent.filter((r) => !["deleted", "completed", "retired"].includes(stateOf(r))).map((r) => jobName(r, managing.opened.frame))}
          onClose={() => setManaging(null)}
        />
      )}
      {moving && moveLive && moveFrame && <MovePriceDialog
          live={moveLive}
          frame={moveFrame}
          rules={moveRules ?? []}
          onOpenChange={setMoving}
          onAddRule={() => {
            setMoving(false);
            setAdding(true);
          }}
        />}
    </div>
  );
}

/** A ladder's steps as one card: "Exit in 3 steps", each step with its level, its state and its own controls. */
function LadderCard({
  rungs,
  frame,
  price,
  mine,
  tick,
  onPick,
}: {
  rungs: RuleRow[];
  frame: ReturnType<typeof valued>["frame"];
  price: number | null;
  mine?: boolean;
  tick?: number;
  onPick: (r: RuleRow, c: RuleCall) => void;
}) {
  const states = rungs.map(stateOf);
  const done = states.filter((x) => x === "completed").length;
  // the card's own state: the first step still to act speaks for it (Done once every step has)
  const lead = states.find((x) => x !== "completed");
  return (
    <li className="rounded-lg border bg-card p-4">
      <div className="flex items-start gap-3">
        <RuleGlyph kind={glyphOf(rungs[0]!, frame)} className="mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">Exit in {rungs.length} steps</span>
            <StatusChip tone={lead ? stateTone[lead] : stateTone.completed} live={lead === "watching"}>
              {lead ? stateLabel[lead] : stateLabel.completed}
            </StatusChip>
          </div>
          <p className="mt-0.5 text-xs text-ink-3 num">
            {done} of {rungs.length} done
          </p>
          <ol className="mt-2 flex flex-col">
            {rungs.map((r, i) => {
              const st = states[i]!;
              const next = st === "watching" ? nextTrigger(r, frame ?? undefined, price) : null;
              return (
                <li key={r.id} className="flex items-start gap-2.5 border-t py-2 first:border-t-0 first:pt-0 last:pb-0">
                  <span
                    className={cn(
                      "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-xs num",
                      st === "completed" ? "bg-up text-white" : st === "watching" ? "border border-signal text-signal-ink" : "border text-ink-3",
                    )}
                    aria-label={`Step ${i + 1}`}
                  >
                    {st === "completed" ? <CheckIcon className="size-3" /> : i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-sm", st === "completed" ? "text-ink-3" : "text-ink-2")}>
                      {i === rungs.length - 1 && !stepShare(r)
                        ? // a trailing last step is live from the start: until step 1 acts it takes all of it
                          r.trigger === TRIGGER.TRAILING && done === 0
                          ? `${describe(r, frame).replace(/^Exits/, "Takes all of it out")} (the rest, after step 1)`
                          : describe(r, frame).replace(/^Exits/, "Takes the rest out")
                        : describe(r, frame)}
                    </p>
                    {next && (
                      <p className="mt-0.5 text-xs text-signal-ink num">
                        acts at {fmtPrice(next.price)} · {pct(next.pct, true)} from now
                      </p>
                    )}
                    {st !== "watching" && st !== "completed" && <p className="mt-0.5 text-xs text-ink-3">{stateLabel[st]}</p>}
                  </div>
                  {mine && tick != null && st !== "completed" && <RuleControls r={r} name={`Step ${i + 1} of the exit`} onPick={(c) => onPick(r, c)} canEdit />}
                </li>
              );
            })}
          </ol>
          <details className="group mt-2 text-xs text-ink-3">
            <summary className="w-fit cursor-pointer list-none hover:text-foreground [&::-webkit-details-marker]:hidden">
              Details <ChevronDownIcon className="inline size-3 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 num">
              <span>each pays out {payoutWords(rungs[0]!, frame)}</span>
              {rungs[0]!.slippageBps != null && <span>slippage {(rungs[0]!.slippageBps / 100).toFixed(rungs[0]!.slippageBps % 10 ? 2 : 1)}%</span>}
              {rungs[0]!.expiresAt && Number(rungs[0]!.expiresAt) > 0 && <span>until {new Date(Number(rungs[0]!.expiresAt) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>}
              <span>v{rungs[0]!.version} · saved {ago(Number(rungs[0]!.updatedAt) * 1000)}</span>
            </div>
          </details>
        </div>
      </div>
    </li>
  );
}

function RuleCard({
  r,
  then,
  frame,
  price,
  mine,
  tick,
  dueAt,
  onPick,
}: {
  r: RuleRow;
  then?: RuleRow;
  frame: ReturnType<typeof valued>["frame"];
  price: number | null;
  mine?: boolean;
  tick?: number;
  /** a crossing the Watcher holds (the rule's wait): when it acts if the price stays past the trigger */
  dueAt?: string | null;
  onPick: (c: RuleCall) => void;
}) {
  const st = stateOf(r);
  const now = useNow();
  const wait = dueAt != null && now > 0 ? Math.max(0, Number(dueAt) - now / 1000) : null;
  const next = nextTrigger(r, frame ?? undefined, price);
  const dist = next?.pct ?? null;
  return (
    <li className="rounded-lg border bg-card p-4">
      <div className="flex items-start gap-3">
        <RuleGlyph kind={glyphOf(r, frame)} className="mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">{jobName(r, frame)}</span>
            <span className="flex items-center gap-1">
              <StatusChip tone={stateTone[st]} live={st === "watching"}>
                {stateLabel[st]}
              </StatusChip>
              {mine && tick != null && <RuleControls r={r} name={jobName(r, frame)} onPick={onPick} canEdit />}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-ink-2">{describe(r, frame)}</p>
          {then && (
            <p className="mt-1.5 flex items-start gap-1.5 text-xs text-ink-2">
              <CornerDownRightIcon className="mt-px size-3.5 shrink-0 text-ink-3" aria-hidden />
              <span>
                <span className="font-medium text-foreground">Then</span> · {describe(then, frame ?? undefined)}
                <span className="text-ink-3"> · {stateOf(then) === "waiting" ? "starts when this one acts" : stateLabel[stateOf(then)].toLowerCase()}</span>
              </span>
            </p>
          )}
          {st === "paused" && <PausedNote mine={!!mine && tick != null} onResume={() => onPick("resume")} />}
          <StoppedNote r={r} mine={!!mine && tick != null} onRenew={() => onPick("renew")} />
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-3 num">
            {dist != null && st === "watching" && (
              <span className="text-signal-ink">
                {r.trigger === TRIGGER.OUT_OF_RANGE ? "re-ranges at" : "acts at"} {fmtPrice(next!.price)} · {pct(dist, true)} from now
              </span>
            )}
            {st === "mirroring" && (
              <span>
                Saved · waiting for the Watcher to pick it up
                {mine && tick != null && (
                  <>
                    {" · "}
                    <button type="button" className="text-signal-ink hover:underline" onClick={() => onPick("resend")}>
                      Resend
                    </button>
                  </>
                )}
              </span>
            )}
            {wait != null && st === "watching" && <span className="text-wait">crossed · acts {wait > 0 ? `in ${Math.ceil(wait)} s` : "now"} if the price holds</span>}
          </div>
          {/* its limits, one click away */}
          <details className="group mt-1.5 text-xs text-ink-3">
            <summary className="w-fit cursor-pointer list-none hover:text-foreground [&::-webkit-details-marker]:hidden">
              Details <ChevronDownIcon className="inline size-3 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 num">
              {r.trigger === TRIGGER.OUT_OF_RANGE && r.buffer ? <span>buffer {pct((1.0001 ** r.buffer - 1) * 100)} past the edge</span> : null}
              {r.maxPerDay != null && isRecurring(r) && <span>up to {r.maxPerDay}/day</span>}
              {r.slippageBps != null && <span>slippage {(r.slippageBps / 100).toFixed(r.slippageBps % 10 ? 2 : 1)}%</span>}
              <span>v{r.version} · saved {ago(Number(r.updatedAt) * 1000)}</span>
            </div>
          </details>
        </div>
      </div>
    </li>
  );
}

/** A two-token amount, one token per line (never "0 WETH +" left at a line's end). */
function TwoAmounts({ a, b }: { a: string; b: string }) {
  return (
    <span className="flex flex-col">
      <span>
        <AmountText text={a} size={11} />
      </span>
      <span>
        <AmountText text={b} size={11} />
      </span>
    </span>
  );
}
