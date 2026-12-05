"use client";
// Add liquidity, one decision a step (Range → Deposit → Protect → Review), with a stepper you can click back through:
// a range from presets and ±1% nudges drawn on the pool's liquidity (and how often it would have stayed in range),
// then both tokens side by side (type either, the other follows the range's ratio; a press on a token puts in just
// that one, and the Executor swaps the right share first after checking the price hasn't moved past the reviewed
// tick), then rules (Follow the price, Close if it falls) saved in the same call, and a review of all of it. One
// `openWithRules` after the approvals and signatures it needs; a test wallet signs in the page.

import { TapTip } from "@/components/marks/info-tip";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { amountsForLiquidity } from "@tsuneni/shared";
import { CheckIcon, ChevronLeftIcon, Loader2Icon, MinusIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { type Address, formatEther, formatUnits, parseEther, parseUnits } from "viem";
import { useAccount } from "wagmi";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { ChainLogo, PairLogo, TokenLogo, TokenPair, AmountText } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { type DepositMode, type DepositSide, DepositCards } from "./deposit-cards";
import { useBudgets, usePoolPrice, usePrices, useWallet } from "@/features/data/hooks";
import { defaultDraft, encode, pctToTicks, seedPrice } from "@/features/position/add-rule/encode";
import { StepDot } from "@/features/position/add-rule/sign-step";
import { type Moved, type OpenStep, openWithRules } from "@/features/try/open-with-rules";
import { isTestWallet, useWayIn } from "@/features/try/way-in";
import { poolLoad } from "@/lib/chain";
import { amount as fmtAmount, price as fmtPrice, quoteValue, shortHash } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import { txError } from "@/lib/tx-error";
import { cn } from "@/lib/utils";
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
/** an amount as an input shows it: six significant digits, no subscript zeros */
const plain = (x: bigint, dec: number) => (x <= 0n ? "" : Number(Number(formatUnits(x, dec)).toPrecision(6)).toLocaleString("en-US", { maximumFractionDigits: 12 }));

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
  const [mode, setMode] = useState<DepositMode>("both");
  // which card was typed: 0 the base token's, 1 the quote token's (with one token, the one put in)
  const [field, setField] = useState<0 | 1>(0);
  const [amountStr, setAmountStr] = useState("");
  const [keep, setKeep] = useState(true);
  const [exit, setExit] = useState(true);
  const [exitPct, setExitPct] = useState("10");
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const [step, setStep] = useState(0);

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

  // amounts: the card typed, and what the range takes of the other token at today's price (its ratio); with one token,
  // the share a swap turns into the other before the position opens (by value, as the Executor sizes it)
  const base = frame.base;
  const quote = frame.quote;
  const baseIs0 = pool.key.currency0.toLowerCase() === base.address.toLowerCase();
  const typedToken = field === 1 ? quote : base;
  let typed = 0n;
  let parseError: string | null = null;
  try {
    typed = amountStr.trim() ? parseUnits(amountStr.trim().replace(/,/g, ""), typedToken.decimals) : 0n;
  } catch {
    parseError = "Not a number";
  }
  const ratio = (() => {
    if (!range || !slot.data) return null;
    const ref = amountsForLiquidity(slot.data.tick, slot.data.sqrtPriceX96, range.lower, range.upper, 10n ** 18n);
    const [rb, rq] = baseIs0 ? [ref.amount0, ref.amount1] : [ref.amount1, ref.amount0];
    return { rb, rq };
  })();
  const shareBase = (() => {
    if (!ratio || price == null) return null;
    const vb = Number(formatUnits(ratio.rb, base.decimals)) * price;
    const vq = Number(formatUnits(ratio.rq, quote.decimals));
    return vb + vq > 0 ? vb / (vb + vq) : null;
  })();
  const baseAmt = mode === "quote" ? 0n : mode === "base" || field === 0 ? typed : ratio && ratio.rq > 0n ? (typed * ratio.rb) / ratio.rq : 0n;
  const quoteAmt = mode === "base" ? 0n : mode === "quote" || field === 1 ? typed : ratio && ratio.rb > 0n ? (typed * ratio.rq) / ratio.rb : 0n;
  const amount0 = baseIs0 ? baseAmt : quoteAmt;
  const amount1 = baseIs0 ? quoteAmt : baseAmt;
  const valueQuote = price != null ? Number(formatUnits(baseAmt, base.decimals)) * price + Number(formatUnits(quoteAmt, quote.decimals)) : null;
  // with one token: about what the swap makes of it (an estimate; the position takes what it fills)
  const swapOut =
    mode === "base" && shareBase != null && price != null
      ? Number(formatUnits(typed, base.decimals)) * (1 - shareBase) * price
      : mode === "quote" && shareBase != null && price != null && price > 0
        ? (Number(formatUnits(typed, quote.decimals)) * shareBase) / price
        : null;

  const rulesOn = (keep ? 1 : 0) + (exit ? 1 : 0);
  const exitAt = price != null ? price * (1 - Number(exitPct) / 100) : null;
  const topUp = rulesOn > 0 && budget < TRY_GRANT.budget.below ? TRY_GRANT.budget.grant - budget : 0n;
  const eth = w?.eth ?? 0n;

  const problems: string[] = [];
  if (parseError) problems.push(parseError);
  // the Deposit step answers for these (each on its card, the ETH one under them); Protect for the rest
  const baseBal = balOf(base.address);
  const quoteBal = balOf(quote.address);
  const baseErr = address && baseAmt > baseBal ? `More than your ${fmtAmount(Number(formatUnits(baseBal, base.decimals)))} ${base.symbol}` : null;
  const quoteErr = address && quoteAmt > quoteBal ? `More than your ${fmtAmount(Number(formatUnits(quoteBal, quote.decimals)))} ${quote.symbol}` : null;
  if (baseErr) problems.push(baseErr);
  if (quoteErr) problems.push(quoteErr);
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
  const depositProblems = [...problems];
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

  // the Deposit step's two cards: the one typed, and the one that follows it (the range's ratio, or the swap)
  const typedIdx: 0 | 1 = mode === "quote" ? 1 : mode === "base" ? 0 : field;
  const swapText = swapOut != null && typed > 0n ? fmtAmount(swapOut) : "";
  const sides: [DepositSide, DepositSide] = [
    {
      token: base,
      text: mode === "quote" ? swapText : typedIdx === 0 ? amountStr : plain(baseAmt, base.decimals),
      balance: address ? baseBal : null,
      value: price != null ? Number(formatUnits(baseAmt, base.decimals)) * price : null,
      error: baseErr,
      follows: typedIdx !== 0,
    },
    {
      token: quote,
      text: mode === "base" ? swapText : typedIdx === 1 ? amountStr : plain(quoteAmt, quote.decimals),
      balance: address ? quoteBal : null,
      value: null,
      error: quoteErr,
      follows: typedIdx !== 1,
    },
  ];
  // what can go in of a token: a native one keeps the network fee and the gas budget back
  const spendable = (t: typeof base, bal: bigint) => (isNative(t) ? (bal > topUp + GAS_RESERVE ? bal - topUp - GAS_RESERVE : 0n) : bal);
  const onType = (which: 0 | 1, text: string) => {
    if (mode === "both") setField(which);
    setAmountStr(text);
  };
  const onMax = (which: 0 | 1) => {
    const tok = which === 0 ? base : quote;
    let most = spendable(tok, which === 0 ? baseBal : quoteBal);
    // with both tokens: the most both balances cover at the range's ratio (or this token's all, if the other has none)
    if (mode === "both" && ratio) {
      const otherTok = which === 0 ? quote : base;
      const otherBal = spendable(otherTok, which === 0 ? quoteBal : baseBal);
      const [mine, theirs] = which === 0 ? [ratio.rb, ratio.rq] : [ratio.rq, ratio.rb];
      const cap = theirs > 0n ? (otherBal * mine) / theirs : most;
      if (cap > 0n && cap < most) most = cap;
    }
    setField(which);
    setAmountStr(most > 0n ? formatUnits(most, tok.decimals) : "");
  };
  const onMode = (m: DepositMode) => {
    const idx: 0 | 1 = m === "quote" ? 1 : m === "base" ? 0 : typedIdx;
    // the card that stays typed keeps its amount; from both tokens, the other card's amount carries over
    const text = idx === typedIdx ? amountStr : mode === "both" ? formatUnits(idx === 0 ? baseAmt : quoteAmt, idx === 0 ? base.decimals : quote.decimals) : "";
    setMode(m);
    setField(idx);
    setAmountStr(text === "0" ? "" : text);
  };
  const otherDepositProblems = depositProblems.filter((x) => x !== baseErr && x !== quoteErr);
  const ruleProblems = problems.filter((x) => !depositProblems.includes(x));
  // what each step needs before Next
  const can = [!!range, typed > 0n && depositProblems.length === 0, ruleProblems.length === 0, ready];
  const STEP_NAMES = ["Range", "Deposit", "Protect", "Review"];
  const last = STEP_NAMES.length - 1;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] sm:top-[6vh] sm:max-h-[88vh] sm:translate-y-0 sm:max-w-[520px]">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <PairLogo base={base} quote={quote} chain={chain} size={36} />
            <div className="min-w-0">
              <DialogTitle>{phase.at === "done" ? "Position open" : "Add liquidity"}</DialogTitle>
              <DialogDescription className="flex items-center gap-1.5">
                {base.symbol}/{quote.symbol} · {feeTier(pool.key.fee)} · <ChainLogo chain={chain} size={12} /> {chain.name.replace(" Sepolia", "")}
                {IS_TESTNET ? ` · ${POOL_TAG}` : ""}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {phase.at === "done" ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3 rounded-2xl bg-up-soft p-4">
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
          <div className="flex min-w-0 flex-col gap-5">
            {/* the stepper: where you are, and a click back to any step you've passed */}
            <ol className="flex items-center gap-1.5" aria-label="Steps">
              {STEP_NAMES.map((name, i) => {
                const passed = i < step;
                const reachable = i <= step || can.slice(0, i).every(Boolean);
                return (
                  <li key={name} className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className={cn("h-1 rounded-full", i <= step ? "bg-accent1" : "bg-surface3")} aria-hidden />
                    <button
                      type="button"
                      disabled={busy || !reachable || i === step}
                      onClick={() => setStep(i)}
                      aria-current={i === step ? "step" : undefined}
                      className={cn("flex items-center gap-1 text-left text-xs outline-none focus-visible:underline", i === step ? "text-neutral1" : passed ? "text-neutral2 hover:text-neutral1" : "text-neutral3")}
                    >
                      {passed && <CheckIcon className="size-3" aria-hidden />}
                      {name}
                    </button>
                  </li>
                );
              })}
            </ol>

            {step === 0 && (
              <div className="flex flex-col gap-4">
                <p className="text-sm text-neutral2">
                  Earns the {feeTier(pool.key.fee)} fee on every swap while the price stays in your range.
                </p>
                <ToggleGroup type="single" variant="outline" value={width} onValueChange={(x) => x && pick(x as Width)} className="w-full" disabled={busy}>
                  {WIDTHS.map((x) => (
                    <ToggleGroupItem key={x} value={x} className="flex-1 text-xs">
                      {x === "full" ? "Full" : `±${x}%`}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                {range && price != null ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      {(["low", "high"] as const).map((side) => (
                        <div key={side} className="flex items-center justify-between gap-2 rounded-2xl bg-surface2 px-4 py-3">
                          <span>
                            <span className="block text-xs text-neutral2">{side === "low" ? "Low" : "High"}</span>
                            <span className="block text-lg num">{width === "full" ? (side === "low" ? "0" : "∞") : fmtPrice(side === "low" ? range.low : range.high)}</span>
                            {width !== "full" && <span className="block text-xs text-neutral2 num">{side === "low" ? `−${edge.low}%` : `+${edge.high}%`}</span>}
                          </span>
                          <span className="flex flex-col gap-1">
                            <Button type="button" size="icon-xs" variant="outline" aria-label={`${side === "low" ? "Low" : "High"} edge 1% higher`} onClick={() => nudge(side, side === "low" ? -1 : 1)} disabled={busy}>
                              <PlusIcon />
                            </Button>
                            <Button type="button" size="icon-xs" variant="outline" aria-label={`${side === "low" ? "Low" : "High"} edge 1% lower`} onClick={() => nudge(side, side === "low" ? 1 : -1)} disabled={busy}>
                              <MinusIcon />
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
                    {/* backtest: this width replayed on the pool's own indexed prices; never a made-up result */}
                    <p className="text-xs text-neutral2 num">
                      {width === "full" ? (
                        "A full range is always in range."
                      ) : bt ? (
                        <>
                          Opened {span(bt.span)} ago, this width would have been in range{" "}
                          <span className="text-neutral1">{Math.round(bt.inRangeShare * 100)}%</span> of the time
                          {keep && (
                            <>
                              , or <span className="text-neutral1">{Math.round(bt.keptShare * 100)}%</span> with Follow the price (step 3)
                            </>
                          )}
                          .
                        </>
                      ) : prices.isLoading || !detail.data ? (
                        "Reading the pool's history…"
                      ) : (
                        `Not enough history to replay yet (${span(Math.max(0, historyDays * 86_400))}).`
                      )}
                    </p>
                  </>
                ) : (
                  <Skeleton className="h-40 w-full" />
                )}
              </div>
            )}

            {step === 1 && (
              <div className="flex flex-col gap-3">
                <DepositCards base={base} quote={quote} mode={mode} onMode={onMode} sides={sides} onType={onType} onMax={onMax} shareBase={shareBase} total={typed > 0n ? valueQuote : null} busy={busy} />
                {otherDepositProblems.length > 0 && typed > 0n ? (
                  <p className="text-sm text-critical">
                    <AmountText text={otherDepositProblems[0]!} />
                  </p>
                ) : !address ? (
                  <p className="text-xs text-neutral2">
                    <button type="button" onClick={() => (onClose(), wayIn.open({ action: "add liquidity" }))} className="text-accent1-ink underline-offset-2 outline-none hover:underline focus-visible:underline">
                      {IS_TESTNET ? "Try it, or connect" : "Connect a wallet"}
                    </button>{" "}
                    to see your balances.
                  </p>
                ) : null}
              </div>
            )}

            {step === 2 && (
              <div className="flex flex-col gap-2">
                <p className="mb-1 text-sm text-neutral2">Rules act on it about a second after the swap that sets them off, with no bot.</p>
                <label className="flex items-start justify-between gap-3 rounded-2xl bg-surface2 p-4">
                  <span className="flex gap-3">
                    <RuleGlyph kind="keep" />
                    <span>
                      <span className="block text-sm">Follow the price</span>
                      <span className="block text-xs text-neutral2">If the price leaves the range for a minute, it moves the range onto the price.</span>
                    </span>
                  </span>
                  <Switch checked={keep} onCheckedChange={setKeep} disabled={busy} aria-label="Follow the price" />
                </label>
                <label className="flex items-start justify-between gap-3 rounded-2xl bg-surface2 p-4">
                  <span className="flex gap-3">
                    <RuleGlyph kind="exit-falls" />
                    <span>
                      <span className="block text-sm">Close if it falls</span>
                      <span className="flex flex-wrap items-center gap-1.5 text-xs text-neutral2">
                        If {base.symbol} falls
                        {/* the figure keeps its "%" beside it */}
                        <span className="inline-flex items-center gap-0.5">
                          <Input aria-label="How far below the price to close, in percent" value={exitPct} onChange={(e) => setExitPct(e.target.value)} inputMode="decimal" className="h-6 w-12 px-1.5 text-xs num" disabled={busy || !exit} />%
                        </span>
                        <span className="num">
                          · to {exitAt != null ? fmtPrice(exitAt) : "…"}&nbsp;{quote.symbol}
                        </span>
                      </span>
                    </span>
                  </span>
                  <Switch checked={exit} onCheckedChange={setExit} disabled={busy} aria-label="Close if it falls" />
                </label>
                {ruleProblems.length > 0 ? (
                  <p className="text-sm text-critical">{ruleProblems[0]}</p>
                ) : rulesOn > 0 ? (
                  <p className="text-xs text-neutral2">
                    Paid from your gas budget on {chain.name}
                    {topUp > 0n ? <> · adds {fmtAmount(Number(formatEther(topUp)), 4)}&nbsp;ETH</> : ""} ·{" "}
                    <TapTip tip="Tsuneni gets permission over your positions on this chain; revoke it any time in Settings." className="cursor-help underline decoration-dotted underline-offset-4">
                      one approval
                    </TapTip>
                  </p>
                ) : (
                  <p className="text-xs text-neutral2">No rules: you can add one from the position later.</p>
                )}
              </div>
            )}

            {step === 3 && (
              <div className="flex flex-col gap-3">
                {/* what goes in: each token with its logo and value, a swapped share marked as such */}
                <ReviewBlock title="Deposit" onEdit={phase.at === "idle" ? () => setStep(1) : undefined}>
                  <ul className="flex flex-col gap-2.5">
                    {sides.map((sd, i) =>
                      !sd.text ? null : (
                        <li key={sd.token.address} className="flex items-center gap-3">
                          <TokenLogo token={sd.token} size={28} />
                          <span className="min-w-0 flex-1">
                            <span className="block text-base num whitespace-nowrap">
                              {mode !== "both" && i !== typedIdx ? "≈ " : ""}
                              {sd.text} <span className="text-neutral2">{sd.token.symbol}</span>
                            </span>
                            {mode !== "both" && i !== typedIdx && <span className="block text-xs text-neutral2">swapped in first, within 1%</span>}
                          </span>
                          <span className="text-sm text-neutral2 num">{i === 0 && sd.value != null && (mode !== "quote") ? `≈ ${quoteValue(sd.value)} ${quote.symbol}` : ""}</span>
                        </li>
                      ),
                    )}
                  </ul>
                  {valueQuote != null && (
                    <p className="mt-3 flex items-center justify-between gap-3 border-t border-surface3 pt-3 text-sm num">
                      <span className="text-neutral2">In all</span>
                      <span>
                        ≈ {quoteValue(valueQuote)} {quote.symbol}
                      </span>
                    </p>
                  )}
                </ReviewBlock>

                {/* the range: its two edges with today's price between them */}
                <ReviewBlock title="Range" onEdit={phase.at === "idle" ? () => setStep(0) : undefined}>
                  {range && price != null ? (
                    width === "full" ? (
                      <p className="text-base">Full range · always in range</p>
                    ) : (
                      <div className="flex flex-col gap-2">
                        <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
                          <span>
                            <span className="block text-xs text-neutral2">Low</span>
                            <span className="block text-base num">{fmtPrice(range.low)}</span>
                          </span>
                          <span className="relative h-1.5 rounded-full bg-accent1/25" aria-hidden>
                            <span
                              className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface1 bg-accent1"
                              style={{ left: `${Math.max(0, Math.min(100, ((price - range.low) / (range.high - range.low)) * 100))}%` }}
                            />
                          </span>
                          <span className="text-right">
                            <span className="block text-xs text-neutral2">High</span>
                            <span className="block text-base num">{fmtPrice(range.high)}</span>
                          </span>
                        </div>
                        <p className="num text-xs text-neutral2">
                          {quote.symbol} per {base.symbol} · now {fmtPrice(price)} · −{edge.low}% to +{edge.high}%
                          <span className="block">Earns the {feeTier(pool.key.fee)} fee on every swap while the price stays in your range</span>
                        </p>
                      </div>
                    )
                  ) : (
                    <Skeleton className="h-12 w-full" />
                  )}
                </ReviewBlock>

                {/* the rules saved with it */}
                <ReviewBlock title="Rules" onEdit={phase.at === "idle" ? () => setStep(2) : undefined}>
                  {rulesOn === 0 ? (
                    <p className="text-sm text-neutral2">None: you can add one from the position later.</p>
                  ) : (
                    <ul className="flex flex-col gap-2.5">
                      {keep && (
                        <li className="flex items-start gap-3">
                          <RuleGlyph kind="keep" />
                          <span className="text-sm">
                            Follow the price
                            <span className="block text-xs text-neutral2">If the price leaves the range for a minute, it moves the range onto the price.</span>
                          </span>
                        </li>
                      )}
                      {exit && exitAt != null && (
                        <li className="flex items-start gap-3">
                          <RuleGlyph kind="exit-falls" />
                          <span className="text-sm num">
                            Close at {fmtPrice(exitAt)}
                            <span className="block text-xs text-neutral2">
                              If {base.symbol} falls {exitPct}%, it closes and both tokens come back to your wallet.
                            </span>
                          </span>
                        </li>
                      )}
                    </ul>
                  )}
                  {/* what the rules cost, as Protect said it, so nothing new appears at signing */}
                  {rulesOn > 0 && (
                    <p className="mt-3 border-t border-surface3 pt-3 text-xs text-neutral2">
                      Paid from your gas budget on {chain.name}
                      {topUp > 0n ? <> · adds {fmtAmount(Number(formatEther(topUp)), 4)}&nbsp;ETH</> : ""} ·{" "}
                      <TapTip tip="Tsuneni gets permission over your positions on this chain; revoke it any time in Settings." className="cursor-help underline decoration-dotted underline-offset-4">
                        one approval
                      </TapTip>
                    </p>
                  )}
                </ReviewBlock>

                <p className="text-xs text-neutral2">The position stays in your wallet. What doesn&apos;t fit the range when it opens comes back to your wallet.</p>
                {problems.length > 0 && phase.at === "idle" && (
                  <p className="text-sm text-critical">
                    <AmountText text={problems[0]!} />
                  </p>
                )}
                {(phase.at === "running" || phase.at === "error") && (
                  <ol className="flex flex-col gap-2 text-sm">
                    {STEPS.filter((x) => !x.rulesOnly || rulesOn > 0).map((x, i) => (
                      <li key={x.step} className="flex items-center gap-3">
                        <StepDot
                          n={i + 1}
                          state={phase.done.includes(x.step) ? "done" : phase.at === "running" && (phase.step === x.step || (phase.step === "confirming" && x.step === "open")) ? "active" : phase.at === "error" && phase.failed === x.step ? "failed" : "todo"}
                        />
                        {x.label}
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
          </div>
        )}

        <DialogFooter className="flex-row gap-2">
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
          ) : (
            <>
              {step > 0 && (
                <Button variant="outline" className="h-12! flex-none! rounded-2xl px-4" onClick={() => setStep(step - 1)} disabled={busy} aria-label="Back">
                  <ChevronLeftIcon />
                </Button>
              )}
              {step < last ? (
                <Button variant="signal" className="h-12! flex-1 rounded-2xl text-base" onClick={() => setStep(step + 1)} disabled={!can[step]}>
                  {step === 1 && typed === 0n ? "Enter an amount" : `Next: ${STEP_NAMES[step + 1]}`}
                </Button>
              ) : !address ? (
                <Button variant="signal" className="h-12! flex-1 rounded-2xl text-base" onClick={() => (onClose(), wayIn.open({ action: "add liquidity" }))}>
                  {IS_TESTNET ? "Try it, or connect" : "Connect wallet"}
                </Button>
              ) : (
                <Button variant="signal" className="h-12! flex-1 rounded-2xl text-base" onClick={run} disabled={!ready || busy}>
                  {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                  {busy ? (isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm in your wallet") : rulesOn ? `Open with ${rulesOn === 2 ? "both rules" : "its rule"}` : "Open position"}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One part of the review: its name, an Edit back to its step, and what was chosen. */
function ReviewBlock({ title, onEdit, children }: { title: string; onEdit?: () => void; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-surface3 p-4" aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm text-neutral2">{title}</h3>
        {onEdit && (
          <button type="button" onClick={onEdit} className="text-xs text-accent1-ink outline-none hover:underline focus-visible:underline">
            Edit
          </button>
        )}
      </div>
      {children}
    </section>
  );
}
