"use client";
// Create position (the app spec § Create position; S07): open a position in a chosen pool, with a range from
// presets and ±1% nudges drawn on the pool's liquidity, an amount in both tokens (the second follows the range's ratio)
// or in one (the Executor swaps the right share first, after checking the price hasn't moved past the reviewed tick),
// a backtest condition, then rules (Follow the price, an Exit) saved in the same call. One `openWithRules` after the
// approvals and signatures it needs; a test wallet signs in the page.

import { TapTip } from "@/components/marks/info-tip";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { amountsForLiquidity } from "@tsuneni/shared";
import { Loader2Icon, MinusIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { type Address, formatEther, formatUnits, parseEther, parseUnits } from "viem";
import { useAccount } from "wagmi";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { ChainLogo, TokenLogo, TokenPair, AmountText, Unit } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useBudgets, usePoolPrice, usePrices, useWallet } from "@/features/data/hooks";
import { defaultDraft, encode, pctToTicks, seedPrice } from "@/features/position/add-rule/encode";
import { StepDot } from "@/features/position/add-rule/sign-step";
import { type Moved, type OpenStep, openWithRules } from "@/features/try/open-with-rules";
import { isTestWallet, useWayIn } from "@/features/try/way-in";
import { poolLoad } from "@/lib/chain";
import { amount as fmtAmount, indexStart, price as fmtPrice, shortHash } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import { txError } from "@/lib/tx-error";
import { frameFor, priceAt, rangeAt, tickAt } from "@/lib/price";
import { type ChainConfig, type Pool, chainList, explorerTx, IS_TESTNET, POOL_TAG } from "@/modes/testnet";
import { TRY_GRANT, TRY_RULE_TTL_S } from "@/modes/try";
import { backtest } from "./backtest";
import { LiquidityBars } from "./liquidity-bars";
import { feeTier, span } from "./pool-stats";

const nowS = () => Math.floor(Date.now() / 1000);
const WIDTHS = ["1", "5", "10", "20", "full"] as const;
type Width = (typeof WIDTHS)[number];
const MIN_TICK = -887272;
const MAX_TICK = 887272;
const SLIPPAGE_BPS = 100;
const MAX_DRIFT_PCT = 1;
const GAS_RESERVE = parseEther("0.0001");
/** the history a backtest needs before it says anything */
const BACKTEST_DAYS = 7;

const STEPS: { step: OpenStep; label: string; rulesOnly?: boolean }[] = [
  { step: "approve-token", label: "Let Permit2 move the tokens (once per token; it moves nothing yet)" },
  { step: "allow-positions", label: "Allow Tsuneni to act on your positions on this chain (once)", rulesOnly: true },
  { step: "sign-tokens", label: "Sign the amounts for this position (a signature, no gas)" },
  { step: "open", label: "Open the position" },
];

type Phase =
  | { at: "idle" }
  | { at: "running"; step: OpenStep; hash?: `0x${string}`; done: OpenStep[] }
  | { at: "done"; hash: `0x${string}`; tokenId: bigint | null; moved: Moved[] }
  | { at: "error"; text: string; done: OpenStep[]; failed: OpenStep };

const explain = (e: unknown) => txError(e, "Nothing was opened.", "The price moved past 1% while you were signing.");

export function CreatePositionDialog({ chain, pool, onClose }: { chain: ChainConfig; pool: Pool; onClose: () => void }) {
  const { address, connector } = useAccount();
  const wayIn = useWayIn();
  const qc = useQueryClient();
  const owner = (address ?? "") as Address;
  const frame = frameFor(chain, pool.key.currency0, pool.key.currency1)!;
  const slot = usePoolPrice(chain.id, pool.id);
  const detail = useQuery({ queryKey: ["pool", chain.id, pool.id], queryFn: () => indexer.pool(chain.id, pool.id), staleTime: 15_000 });
  const load = useQuery({ queryKey: ["pool-load", chain.id, pool.id], queryFn: () => poolLoad(chain.id, pool.id), staleTime: 30_000 });
  const wallets = useWallet(owner);
  const budgets = useBudgets(owner);
  // wallets and budgets come back in chainList order
  const ci = chainList.findIndex((c) => c.id === chain.id);
  const w = wallets[ci]?.data;
  const balOf = (addr: string) => w?.tokens.find((t) => t.address.toLowerCase() === addr.toLowerCase())?.balance ?? 0n;
  const budget = budgets[ci]?.data?.find((b) => b.current)?.balance ?? 0n;

  const [width, setWidth] = useState<Width>("5");
  const [edge, setEdge] = useState({ low: 5, high: 5 });
  const [mode, setMode] = useState<"both" | "base" | "quote">("both");
  const [amountStr, setAmountStr] = useState("");
  const [keep, setKeep] = useState(true);
  const [exit, setExit] = useState(true);
  const [exitPct, setExitPct] = useState("10");
  const [phase, setPhase] = useState<Phase>({ at: "idle" });

  const tick = slot.data?.tick;
  const price = tick != null ? priceAt(frame, tick) : null;
  const sp = pool.key.tickSpacing;

  // the range in ticks, from the edges in % around today's price (a frame may run the other way in ticks)
  const range = (() => {
    if (tick == null || price == null) return null;
    if (width === "full") return { lower: Math.ceil(MIN_TICK / sp) * sp, upper: Math.floor(MAX_TICK / sp) * sp, low: 0, high: Infinity };
    const a = tickAt(frame, price * (1 - edge.low / 100));
    const b = tickAt(frame, price * (1 + edge.high / 100));
    const lower = Math.floor(Math.min(a, b) / sp) * sp;
    const upper = Math.ceil(Math.max(a, b) / sp) * sp;
    const [low, high] = rangeAt(frame, lower, upper);
    return { lower, upper, low, high };
  })();

  // amounts: what the range takes for the amount typed (its ratio at today's price), or one token and a swap
  const base = frame.base;
  const quote = frame.quote;
  const baseIs0 = pool.key.currency0.toLowerCase() === base.address.toLowerCase();
  const typedToken = mode === "quote" ? quote : base;
  let typed = 0n;
  let parseError: string | null = null;
  try {
    typed = amountStr.trim() ? parseUnits(amountStr.trim().replace(/,/g, ""), typedToken.decimals) : 0n;
  } catch {
    parseError = "Not a number";
  }
  const other = (() => {
    if (mode !== "both" || !range || !slot.data || typed === 0n) return 0n;
    const ref = amountsForLiquidity(slot.data.tick, slot.data.sqrtPriceX96, range.lower, range.upper, 10n ** 15n);
    const [rb, rq] = baseIs0 ? [ref.amount0, ref.amount1] : [ref.amount1, ref.amount0];
    return rb === 0n ? 0n : (typed * rq) / rb;
  })();
  const baseAmt = mode === "quote" ? 0n : typed;
  const quoteAmt = mode === "quote" ? typed : other;
  const amount0 = baseIs0 ? baseAmt : quoteAmt;
  const amount1 = baseIs0 ? quoteAmt : baseAmt;
  const valueQuote = price != null ? Number(formatUnits(baseAmt, base.decimals)) * price + Number(formatUnits(quoteAmt, quote.decimals)) : null;

  const rulesOn = (keep ? 1 : 0) + (exit ? 1 : 0);
  const exitAt = price != null ? price * (1 - Number(exitPct) / 100) : null;
  const topUp = rulesOn > 0 && budget < TRY_GRANT.budget.below ? TRY_GRANT.budget.grant - budget : 0n;
  const eth = w?.eth ?? 0n;

  const problems: string[] = [];
  if (parseError) problems.push(parseError);
  if (typed > 0n && baseAmt > balOf(base.address)) problems.push(`More ${base.symbol} than your wallet has (${fmtAmount(Number(formatUnits(balOf(base.address), base.decimals)))})`);
  if (typed > 0n && quoteAmt > balOf(quote.address)) problems.push(`The range also needs ${fmtAmount(Number(formatUnits(quoteAmt, quote.decimals)))} ${quote.symbol}; you have ${fmtAmount(Number(formatUnits(balOf(quote.address), quote.decimals)))}`);
  // Mainnet's pools hold native ETH: the deposit comes out of the same ETH as the gas budget and the network fee
  const isNative = (t: { address: string }) => /^0x0{40}$/i.test(t.address);
  const nativeIn = (isNative(base) ? baseAmt : 0n) + (isNative(quote) ? quoteAmt : 0n);
  const needEth = nativeIn + topUp + GAS_RESERVE;
  if (address && eth < needEth)
    problems.push(
      nativeIn
        ? `Not enough ETH on ${chain.name}: the deposit${topUp ? ", the gas budget" : ""} and the network fee need ${fmtAmount(Number(formatEther(needEth)))} ETH; you have ${fmtAmount(Number(formatEther(eth)))}`
        : `Not enough ETH on ${chain.name} for the network fee${topUp ? " and the gas budget" : ""}`,
    );
  if (exit && !(Number(exitPct) > 0 && Number(exitPct) < 90)) problems.push("The exit must be between 0 and 90% below the price");
  const full = load.data && rulesOn > 0 && load.data.rules + rulesOn > load.data.cap;
  if (full) problems.push(`This pool has as many rules as the Watcher takes (${load.data!.cap}); open it without rules, or pick another pool`);
  // rules wait for a read of the pool's room (as Move from v3 does): an unread or failed one isn't "room"
  else if (rulesOn > 0 && !load.data)
    problems.push(load.isError ? "Can't check whether the Watcher has room for these rules right now; open it without rules, or try again in a moment" : "Checking the Watcher's room for these rules…");
  const ready = !!address && !!range && typed > 0n && problems.length === 0;

  const historyDays = detail.data?.pool.historySince ? (detail.data.now - Number(detail.data.pool.historySince)) / 86_400 : 0;
  const prices = usePrices(chain.id, pool.id);
  const bt =
    width !== "full" && prices.data && detail.data
      ? backtest(
          prices.data.map((p) => ({ time: Number(p.time), price: priceAt(frame, p.tick) })),
          edge.low,
          edge.high,
          // the Keep rule Create saves: its own wait and daily cap
          { keep, bufferPct: 0, exitPct: exit ? Number(exitPct) : null, now: detail.data.now, maxDays: BACKTEST_DAYS, waitS: defaultDraft("keep", null).waitS, maxPerDay: defaultDraft("keep", null).maxPerDay },
        )
      : null;

  const run = async () => {
    if (!range || tick == null || price == null || !address) return;
    const done: OpenStep[] = [];
    let current: OpenStep = "approve-token";
    setPhase({ at: "running", step: current, done });
    const at = { tokenId: 0n, poolKey: pool.key };
    // a test wallet's rules expire in 7 days (each visit renews them), like every other way of saving one
    const expires = isTestWallet(connector) ? nowS() + TRY_RULE_TTL_S : 0;
    const rules = [
      ...(keep ? [encode({ ...defaultDraft("keep", price), slippagePct: "1" }, at, frame, null, expires)] : []),
      ...(exit && exitAt ? [encode({ ...defaultDraft("exit", price), exitMode: "falls" as const, fallsTo: seedPrice(exitAt), waitS: 0, slippagePct: "1" }, at, frame, null, expires)] : []),
    ];
    try {
      const r = await openWithRules({
        chain,
        owner: address,
        key: pool.key,
        lower: range.lower,
        upper: range.upper,
        amount0,
        amount1,
        rules,
        budget: topUp,
        slippageBps: SLIPPAGE_BPS,
        expectedTick: tick,
        maxDrift: pctToTicks(MAX_DRIFT_PCT),
        swap: mode !== "both",
        onStep: (step, hash) => {
          const i = STEPS.findIndex((s) => s.step === step);
          (i < 0 ? STEPS : STEPS.slice(0, i)).forEach((s) => !done.includes(s.step) && done.push(s.step));
          current = step;
          setPhase({ at: "running", step, hash, done: [...done] });
        },
      });
      setPhase({ at: "done", hash: r.hash, tokenId: r.tokenId, moved: r.moved });
      for (const k of [["owned", chain.id], ["wallet", chain.id], ["budgets", chain.id], ["account"], ["pool-load", chain.id], ["pools"], ["pool", chain.id]]) void qc.invalidateQueries({ queryKey: k });
    } catch (e) {
      setPhase({ at: "error", text: explain(e), done: [...done], failed: current });
    }
  };

  const busy = phase.at === "running";
  const pick = (x: Width) => {
    setWidth(x);
    if (x !== "full") setEdge({ low: Number(x), high: Number(x) });
  };
  const nudge = (side: "low" | "high", d: number) => {
    setWidth(width === "full" ? "5" : width);
    // the price stays inside the range: each edge at least 0.5% away
    setEdge((e) => ({ ...e, [side]: Math.max(0.5, Math.min(90, e[side] + (side === "low" ? -d : d))) }));
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] sm:top-[8vh] sm:max-h-[84vh] sm:translate-y-0 sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>{phase.at === "done" ? "Position open" : "Add liquidity"}</DialogTitle>
          <DialogDescription className="flex items-center gap-1.5">
            <ChainLogo chain={chain} size={12} /> {base.symbol}/{quote.symbol} {feeTier(pool.key.fee)} · {chain.name} · {POOL_TAG}
          </DialogDescription>
        </DialogHeader>
        {/* what adding liquidity is, before any field asks for a number */}
        {phase.at !== "done" && (
          <p className="-mt-2 text-sm text-ink-2">
            Your {base.symbol} and {quote.symbol} go into this pool between two prices, and earn a share of the {feeTier(pool.key.fee)} fee on every swap while
            the price stays between them. The position stays in your wallet; the rules below keep it in range or close it at your price.
          </p>
        )}

        {phase.at === "done" ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3 rounded-lg bg-up-soft p-4">
              <TokenPair base={base} quote={quote} chain={chain} size={26} />
              <div className="text-sm">
                <p className="font-medium">
                  {phase.tokenId != null ? `#${phase.tokenId} is open in your wallet` : "Opened in your wallet"}
                  {rulesOn > 0 ? `, with ${rulesOn === 2 ? "Follow the price and Close if it falls" : keep ? "Follow the price" : "Close if it falls"}` : ""}
                </p>
                <p className="text-xs text-ink-2">{rulesOn > 0 ? "Its rules show Watching once the Watcher on Reactive has picked them up, usually within seconds." : "No rules: add one from the position whenever you like."}</p>
              </div>
            </div>
            {/* from the receipt: what went into the position, and what came back to the wallet */}
            {(() => {
              const tok = (m: Moved) => (m.token.toLowerCase() === base.address.toLowerCase() ? base : quote);
              const fmtT = (m: Moved, x: bigint) => `${fmtAmount(Number(formatUnits(x, tok(m).decimals)))} ${tok(m).symbol}`;
              const into = phase.moved.filter((m) => m.out > m.back).map((m) => fmtT(m, m.out - m.back));
              const back = phase.moved.filter((m) => m.back > 0n).map((m) => fmtT(m, m.back));
              return (
                <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
                  <dt className="text-ink-3">In the position</dt>
                  <dd className="num"><AmountText text={into.join(" + ") || "—"} /></dd>
                  {back.length > 0 && (
                    <>
                      <dt className="text-ink-3">Came back</dt>
                      <dd className="num">
                        <AmountText text={back.join(" + ")} />
                        <span className="block text-xs text-ink-3">
                          What didn&apos;t fit the range{mode !== "both" ? ": on a thin pool the swap stops at its 1% limit, so less of the other token is bought" : ""}. It&apos;s in your wallet.
                        </span>
                      </dd>
                    </>
                  )}
                </dl>
              );
            })()}
            <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="w-fit font-mono text-xs text-signal-ink hover:underline">
              Opened in {shortHash(phase.hash)}
            </a>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {/* the range */}
            <Field>
              <FieldLabel>Range around {price != null ? fmtPrice(price) : "…"} {quote.symbol}</FieldLabel>
              <ToggleGroup type="single" variant="outline" value={width} onValueChange={(x) => x && pick(x as Width)} className="w-full" disabled={busy}>
                {WIDTHS.map((x) => (
                  <ToggleGroupItem key={x} value={x} className="flex-1 text-xs">
                    {x === "full" ? "Full range" : `±${x}%`}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {range && price != null ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    {(["low", "high"] as const).map((side) => (
                      <div key={side} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
                        <span>
                          <span className="block text-xs text-neutral2">{side === "low" ? "Low" : "High"}</span>
                          <span className="block text-sm font-medium num">{width === "full" ? (side === "low" ? "0" : "∞") : fmtPrice(side === "low" ? range.low : range.high)}</span>
                          {width !== "full" && <span className="block text-xs text-ink-3 num">{side === "low" ? `−${edge.low}%` : `+${edge.high}%`}</span>}
                        </span>
                        <span className="flex gap-1">
                          <Button type="button" size="icon-xs" variant="outline" aria-label={`${side === "low" ? "Low" : "High"} edge 1% lower`} onClick={() => nudge(side, side === "low" ? 1 : -1)} disabled={busy}>
                            <MinusIcon />
                          </Button>
                          <Button type="button" size="icon-xs" variant="outline" aria-label={`${side === "low" ? "Low" : "High"} edge 1% higher`} onClick={() => nudge(side, side === "low" ? -1 : 1)} disabled={busy}>
                            <PlusIcon />
                          </Button>
                        </span>
                      </div>
                    ))}
                  </div>
                  {detail.data ? (
                    <LiquidityBars ranges={detail.data.ranges} frame={frame} price={price} band={width === "full" ? undefined : [range.low, range.high]} height={72} />
                  ) : detail.isLoading ? (
                    <Skeleton className="h-20 w-full" />
                  ) : null}
                  <FieldDescription>
                    Narrower earns more fees per dollar while the price stays inside, and leaves the range sooner: that&apos;s what Follow the price is for.
                  </FieldDescription>
                </>
              ) : (
                <Skeleton className="h-16 w-full" />
              )}
            </Field>

            {/* the amount */}
            <Field data-invalid={problems.length > 0 && typed > 0n ? true : undefined}>
              <FieldLabel htmlFor="create-amount">Deposit</FieldLabel>
              <ToggleGroup type="single" variant="outline" value={mode} onValueChange={(x) => x && (setMode(x as typeof mode), setAmountStr(""))} className="w-full" disabled={busy}>
                <ToggleGroupItem value="both" className="flex-1 text-xs">
                  Both tokens
                </ToggleGroupItem>
                <ToggleGroupItem value="base" className="flex-1 text-xs">
                  Only {base.symbol}
                </ToggleGroupItem>
                <ToggleGroupItem value="quote" className="flex-1 text-xs">
                  Only {quote.symbol}
                </ToggleGroupItem>
              </ToggleGroup>
              <div className="flex gap-2">
                {/* the token you type in sits inside the field: "0.0" alone can't say ETH or USDC */}
                <div className="relative flex-1">
                  <Input id="create-amount" inputMode="decimal" placeholder="0.0" value={amountStr} onChange={(e) => setAmountStr(e.target.value)} className="num pr-20" disabled={busy} aria-label={`Amount in ${typedToken.symbol}`} />
                  <span className="pointer-events-none absolute top-1/2 right-2.5 flex -translate-y-1/2 items-center gap-1.5 text-sm text-ink-2">
                    <TokenLogo token={typedToken} size={16} /> {typedToken.symbol}
                  </span>
                </div>
                <Button type="button" variant="outline" size="sm" className="h-9" disabled={busy || !address} onClick={() => setAmountStr(formatUnits(balOf(typedToken.address), typedToken.decimals))}>
                  Max
                </Button>
              </div>
              {problems.length > 0 && typed > 0n ? (
                <FieldError><AmountText text={problems[0]!} /></FieldError>
              ) : (
                <FieldDescription className="num">
                  {address ? <AmountText text={`${fmtAmount(Number(formatUnits(balOf(typedToken.address), typedToken.decimals)))} ${typedToken.symbol} in your wallet`} /> : IS_TESTNET ? "Connect a wallet or try one to see your balances" : "Connect a wallet to see your balances"}
                  {mode === "both" &&
                    (typed > 0n ? (
                      <AmountText text={` · with ${fmtAmount(Number(formatUnits(other, quote.decimals)))} ${quote.symbol}, the range's ratio at today's price`} />
                    ) : (
                      ` · ${quote.symbol} goes in beside it, at the range's ratio`
                    ))}
                  {mode !== "both" && ` · the Executor swaps about half into ${mode === "base" ? quote.symbol : base.symbol} first, within 1% slippage, after checking the price hasn't moved more than 1%`}
                </FieldDescription>
              )}
            </Field>

            {/* backtest: this range and these rules replayed on the pool's own indexed prices; never a made-up result */}
            <div className="rounded-md border border-dashed px-3 py-2 text-xs text-ink-2">
              <span className="font-medium text-foreground">Backtest · </span>
              {width === "full" ? (
                "A full range is always in range: nothing to replay."
              ) : bt ? (
                <>
                  over the last {span(bt.span)} ({bt.swaps.toLocaleString("en-US")} swaps), the same width opened then would have been in range{" "}
                  <span className="font-medium text-foreground num">{Math.round(bt.inRangeShare * 100)}%</span> of the time
                  {keep && (
                    <>
                      ; following the price, <span className="font-medium text-foreground num">{Math.round(bt.keptShare * 100)}%</span>, after{" "}
                      <span className="num">{bt.reRanges}</span> re-range{bt.reRanges === 1 ? "" : "s"}
                    </>
                  )}
                  {exit && (bt.exitAt ? `; the exit would have closed it ${new Date(bt.exitAt * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : "; the exit wouldn't have fired")}
                  . Prices only: fees depend on everyone else&apos;s liquidity, so they aren&apos;t estimated.
                </>
              ) : prices.isLoading || !detail.data ? (
                "Reading the pool's history…"
              ) : (
                `Not enough pool history to replay (${span(Math.max(0, historyDays * 86_400))}, at least a day and 20 swaps needed). ${IS_TESTNET ? "Testnet pools are new." : detail.data?.pool.historySince ? `Our index began ${indexStart(Number(detail.data.pool.historySince))}.` : ""}`
              )}
            </div>

            {/* rules */}
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Continue with rules</span>
              <label className="flex items-start justify-between gap-3 rounded-lg border p-3">
                <span className="flex gap-3">
                  <RuleGlyph kind="keep" />
                  <span>
                    <span className="block text-sm font-medium">Follow the price</span>
                    <span className="block text-xs text-ink-2">When the price leaves the range for 60 s, re-range it onto the price with one swap; its rules follow.</span>
                  </span>
                </span>
                <Switch checked={keep} onCheckedChange={setKeep} disabled={busy} aria-label="Follow the price" />
              </label>
              <label className="flex items-start justify-between gap-3 rounded-lg border p-3">
                <span className="flex gap-3">
                  <RuleGlyph kind="exit-falls" />
                  <span>
                    <span className="block text-sm font-medium">Close if it falls</span>
                    <span className="flex items-center gap-1.5 text-xs text-ink-2">
                      If {base.symbol} falls
                      <Input aria-label="How far below the price to close, in percent" value={exitPct} onChange={(e) => setExitPct(e.target.value)} inputMode="decimal" className="h-6 w-12 px-1.5 text-xs num" disabled={busy || !exit} />
                      % · at {exitAt != null ? fmtPrice(exitAt) : "…"} {quote.symbol}
                    </span>
                  </span>
                </span>
                <Switch checked={exit} onCheckedChange={setExit} disabled={busy} aria-label="Close if it falls" />
              </label>
              {rulesOn > 0 && (
                <p className="text-xs text-ink-3">
                  Paid from your gas budget on {chain.name}
                  {topUp > 0n ? <> · adds {fmtAmount(Number(formatEther(topUp)), 4)} <Unit symbol="ETH" size={11} /></> : ""} ·{" "}
                  <TapTip tip="Tsuneni gets permission over your positions on this chain; revoke it any time in Settings." className="cursor-help underline decoration-dotted underline-offset-4">
                    one approval
                  </TapTip>
                </p>
              )}
            </div>

            {/* summary and steps */}
            {range && typed > 0n && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 rounded-lg bg-sunken p-4 text-sm">
                <dt className="text-ink-3">Deposit</dt>
                <dd className="num">
                  <AmountText text={[baseAmt > 0n && `${fmtAmount(Number(formatUnits(baseAmt, base.decimals)))} ${base.symbol}`, quoteAmt > 0n && `${fmtAmount(Number(formatUnits(quoteAmt, quote.decimals)))} ${quote.symbol}`].filter(Boolean).join(" + ")} />
                  {valueQuote != null && <span className="text-ink-3"> · ≈ {fmtAmount(valueQuote, 4)} <Unit symbol={quote.symbol} logo={quote.logo} size={13} /></span>}
                </dd>
                <dt className="text-ink-3">Range</dt>
                <dd className="num">{width === "full" ? "Full range" : `${fmtPrice(range.low)} – ${fmtPrice(range.high)} ${quote.symbol}`}</dd>
                <dt className="text-ink-3">Comes back</dt>
                <dd>What doesn&apos;t fit the range at the moment it opens stays in your wallet.</dd>
                <dt className="text-ink-3">Rules</dt>
                <dd>{rulesOn === 0 ? "None" : [keep && "Follow the price", exit && exitAt && `Close if it falls to ${fmtPrice(exitAt)}`].filter(Boolean).join(" · ")}</dd>
              </dl>
            )}
            {(phase.at === "running" || phase.at === "error") && (
              <ol className="flex flex-col gap-2 text-sm">
                {STEPS.filter((s) => !s.rulesOnly || rulesOn > 0).map((s, i) => (
                  <li key={s.step} className="flex items-center gap-3">
                    <StepDot
                      n={i + 1}
                      state={phase.done.includes(s.step) ? "done" : phase.at === "running" && (phase.step === s.step || (phase.step === "confirming" && s.step === "open")) ? "active" : phase.at === "error" && phase.failed === s.step ? "failed" : "todo"}
                    />
                    {s.label}
                  </li>
                ))}
              </ol>
            )}
            {phase.at === "error" && (
              <Alert variant="destructive">
                <AlertDescription>{phase.text}</AlertDescription>
              </Alert>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {phase.at === "done" ? (
            <>
              <Button variant="ghost" onClick={onClose}>
                Done
              </Button>
              {phase.tokenId != null && (
                <Button asChild>
                  <Link href={`/positions/v4/${chain.key}/${phase.tokenId}`} onClick={onClose}>
                    Open #{phase.tokenId.toString()}
                  </Link>
                </Button>
              )}
            </>
          ) : !address ? (
            <Button onClick={() => (onClose(), wayIn.open({ action: "add liquidity" }))}>{IS_TESTNET ? "Try it, or connect" : "Connect wallet"}</Button>
          ) : (
            <Button onClick={run} disabled={!ready || busy}>
              {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              {busy ? (isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm in your wallet") : rulesOn ? `Open with ${rulesOn === 2 ? "both rules" : "its rule"}` : "Open position"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
