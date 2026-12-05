"use client";
// Trade · Order: one exchange-style ticket. Buy | Sell, then the type (Sell: Take profit · Stop loss · Both; Buy: Buy
// the dip · Buy the pump), each opened with a line and an example in today's numbers. Then the price (or a trailing
// %), the amount, buy-then-protect for a buy, how long it lasts, what will happen, the fine print, and one button.
// Every conversion goes through features/ticket/levels.ts; every encoding through ./encode-order.ts.
import { executorAbi } from "@tsuneni/shared/abis/executor";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Abi, Address } from "viem";
import { InfoTip } from "@/components/marks/info-tip";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePoolPrice } from "@/features/data/hooks";
import { useNetworkFee } from "@/features/data/use-network-fee";
import { emptyPermits } from "@/features/position/add-rule/encode";
import { AmountCard, amountError, parseAmount } from "@/features/ticket/amount-card";
import { checkBoth, checkLevel, parseLevel, snapLevel, trailError, trailLevel, trailTicks } from "@/features/ticket/levels";
import { Details, Outcome, type OutcomeLine } from "@/features/ticket/outcome";
import { PriceCard, seedLevel } from "@/features/ticket/price-card";
import { FixedOrTrailing, TrailCard } from "@/features/ticket/trail-card";
import { amount as fmtAmount, price as fmtPrice, units } from "@/lib/format";
import { priceAt, tickCondition } from "@/lib/price";
import { MODE_NAME } from "@/modes/testnet";
import {
  canTrail,
  type Condition,
  DEFAULT_SLIPPAGE_BPS,
  directionOf,
  ENDS_IN_DAYS,
  MAX_UINT160,
  type OrderType,
  fillOut,
  orderInput,
  PROTECT_EXTRA_S,
  protectInputs,
  protectSize,
  SLIPPAGE_CHOICES,
  type Side,
  type TriggerAt,
} from "./encode-order";
import { nativeBase, type Pair, tradeHref, tradePairs } from "./pairs";
import { nowS, type Pull, type SaveRequest, useSave, useTopUp } from "./save";
import { Choices, Headline, Row, SideSwitch } from "./ticket-parts";
import { Saved, TicketButton } from "./ticket-button";
import { useShortfall } from "./shortfall";
import { useTokenBalance } from "./use-balance";

const TYPE_LABEL: Record<OrderType, string> = { tp: "Take profit", sl: "Stop loss", both: "Both", dip: "Buy the dip", pump: "Buy the pump" };
const SEED_PCT: Record<OrderType, number> = { tp: 5, sl: -5, both: -5, dip: -5, pump: 5 };

/** What a fill at `level` brings back, after the pool's fee: a sell gets quote, a buy gets base. */

/** A level being typed, drawn on the chart with what it is ("New stop", "Then take profit"). */
export type DraftLevel = { price: number; title: string; /** what it would sell or spend ("0.25 WETH"), on its chart tag */ size?: string };

export function OrderForm({ pair, owner, side, type, onSide, onType, onLevel }: { pair: Pair; owner: Address | undefined; side: Side; type: OrderType; onSide: (s: Side) => void; onType: (t: OrderType) => void; onLevel?: (levels: DraftLevel[]) => void }) {
  const { chain, pool, frame } = pair;
  const { base, quote } = frame;
  const slot = usePoolPrice(chain.id, pool.id);
  const market = slot.data ? priceAt(frame, slot.data.tick) : null;
  const noSell = nativeBase(frame);

  // where it reads its price: this pool, or another we watch (same chain or the other one)
  const others = tradePairs().filter((p) => p.pool.id.toLowerCase() !== pool.id.toLowerCase());
  const [watchKey, setWatch] = useState("self");
  const watched = others.find((p) => `${p.chain.key}:${p.pool.id}` === watchKey) ?? null;
  const w = watched ?? pair;
  const wSlot = usePoolPrice(w.chain.id, w.pool.id);
  const wMarket = wSlot.data ? priceAt(w.frame, wSlot.data.tick) : null;
  const wTick = wSlot.data?.tick;
  const wSpacing = w.pool.key.tickSpacing;
  const wFailed = wSlot.isError && !wSlot.data;
  const crossChain = !!watched && watched.chain.id !== chain.id;

  const [trailing, setTrailing] = useState(false);
  const trail = trailing && canTrail(type) && !crossChain;
  const [level, setLevel] = useState("");
  const [level2, setLevel2] = useState("");
  const [trailPct, setTrailPct] = useState("5");
  const [amountText, setAmount] = useState("");
  const [all, setAll] = useState(false);
  const [days, setDays] = useState<(typeof ENDS_IN_DAYS)[number]>(30);
  const [slip, setSlip] = useState<number>(DEFAULT_SLIPPAGE_BPS);
  const [protect, setProtect] = useState(false);
  const [tpText, setTp] = useState("");
  const [slText, setSl] = useState("");

  // the levels start a few % from today's price in the type's direction, once it's known (and again on a new pool or type)
  const seedKey = `${w.pool.id}-${type}`;
  const [seeded, setSeeded] = useState("");
  if (wMarket && seeded !== seedKey) {
    setSeeded(seedKey);
    setLevel(seedLevel(wMarket, SEED_PCT[type], { frame: w.frame, direction: type === "both" ? "falls" : directionOf(type), spacing: wSpacing }));
    setLevel2(seedLevel(wMarket, 5, { frame: w.frame, direction: "rises", spacing: wSpacing }));
    const at = wMarket * (1 + SEED_PCT[type] / 100);
    setTp(seedLevel(at, 10, { frame, direction: "rises", spacing: pool.key.tickSpacing }));
    setSl(seedLevel(at, -5, { frame, direction: "falls", spacing: pool.key.tickSpacing }));
  }

  // the levels, checked as typed against the watched pool's price and its price steps
  const one = type !== "both" && !trail ? checkLevel(w.frame, wSpacing, wTick, wMarket, directionOf(type), level) : null;
  const both = type === "both" ? checkBoth(w.frame, wSpacing, wTick, wMarket, level, level2) : null;
  const pctNum = Number(trailPct.replace(",", "."));
  const trailErr = trail ? trailError(pctNum) : null;
  const levelErr = one?.error ?? both?.fall.error ?? both?.rise.error ?? both?.clash ?? trailErr;
  const firesAt = one?.firesAt ?? null;
  const trailAt = trail && wMarket && !trailErr ? trailLevel(side, wMarket, pctNum) : null;

  // the amount: a sell spends the base token (or all of it when it fires), a buy spends the quote token
  const tokenIn = side === "sell" ? base : quote;
  const balance = useTokenBalance(chain.id, tokenIn, owner);
  const raw = parseAmount(amountText, tokenIn.decimals);
  const sellAll = side === "sell" && all;
  const amtErr = amountError(raw, owner ? balance : undefined, tokenIn, sellAll);
  const amt = raw > 0n ? Number(raw) / 10 ** tokenIn.decimals : 0;

  // buy, then protect: sells what the buy brings, at a take profit above the buy and a stop below it
  const canProtect = side === "buy" && !trail && !noSell;
  const protecting = canProtect && protect;
  const buyAt = firesAt;
  const tp = parseLevel(tpText);
  const sl = parseLevel(slText);
  const tpErr = !protecting ? null : !(tp > 0) ? "Enter a take-profit price" : buyAt && tp <= buyAt ? `Set it above the buy at ${fmtPrice(buyAt)}` : null;
  const slErr = !protecting ? null : !(sl > 0) ? "Enter a stop price" : buyAt && sl >= buyAt ? `Set it below the buy at ${fmtPrice(buyAt)}` : null;
  const tpFires = protecting && !tpErr && tp > 0 ? tickCondition(frame, "rises", tp, pool.key.tickSpacing) : null;
  const slFires = protecting && !slErr && sl > 0 ? tickCondition(frame, "falls", sl, pool.key.tickSpacing) : null;
  const protectClash = tpFires && slFires && tpFires.tick === slFires.tick ? "The two prices land on the same price step" : null;
  const sellAmount = protecting && buyAt && raw > 0n ? protectSize(raw, quote.decimals, base.decimals, buyAt, slip, pool.key.fee) : 0n;
  const protectErr = tpErr ?? slErr ?? protectClash;

  const { topUp, ready: budgetRead } = useTopUp(owner, chain.id);
  const save = useSave();
  const short = useShortfall({ pair, token: tokenIn, need: sellAll ? 0n : raw, balance: owner ? balance : undefined, owner, testWallet: save.testWallet });

  // the levels drawn on the chart while you type (in this pool's frame, so only when it's this pool's price)
  const oneName = side === "buy" ? "New buy" : type === "tp" ? "New take profit" : "New stop";
  // each tag says how much it would sell or spend, once there's an amount
  const size = sellAll ? `all your ${base.symbol}` : raw > 0n && !amtErr ? `${amountText} ${tokenIn.symbol}` : undefined;
  const thenSize = protecting && sellAmount > 0n ? `${units(sellAmount, base.decimals, 4)} ${base.symbol}` : undefined;
  const drawn: DraftLevel[] = !watched
    ? (
        [
          // a level whose card shows an error isn't drawn: its step would sit on the wrong side of the market
          [one && !one.error ? one.firesAt : null, oneName, size],
          [both && !both.rise.error && !both.clash ? both.rise.firesAt : null, "New take profit", size],
          [both && !both.fall.error && !both.clash ? both.fall.firesAt : null, "New stop", size],
          [trailAt, side === "sell" ? "New trailing stop" : "New trailing buy", size],
          [protecting && !tpErr && !protectClash ? tp : null, "Then take profit", thenSize],
          [protecting && !slErr && !protectClash ? sl : null, "Then stop", thenSize],
        ] as const
      )
        .filter(([x]) => !!x && x > 0)
        .map(([price, title, sz]) => ({ price: price!, title, size: sz }))
    : [];
  const drawnKey = JSON.stringify(drawn.map((d) => [Number(d.price.toFixed(6)), d.title, d.size ?? ""]));
  useEffect(
    () =>
      onLevel?.((JSON.parse(drawnKey) as [number, string, string][]).map(([price, title, sz]) => ({ price, title, size: sz || undefined }))),
    [drawnKey, onLevel],
  );

  const condition = (): Condition | null => {
    if (trail) return trailErr ? null : { kind: "trail", ticks: trailTicks(side, pctNum, w.frame) };
    if (both) return both.fall.fires && both.rise.fires && !both.clash ? { kind: "both", below: both.below, above: both.above } : null;
    return one?.fires ? { kind: "one", fires: one.fires } : null;
  };
  const cond = condition();
  const trigger: TriggerAt = watched ? { chainId: watched.chain.id, poolId: watched.pool.id } : null;
  // a level is only checked against the market once the price is in (unread, a stop could sit past it and act at once)
  const ready = wTick != null && !!cond && !amtErr && !protectErr && (!protecting || sellAmount > 0n) && budgetRead && !(side === "sell" && noSell);

  const build = (expiresAt: (u: number) => number, until: number) => {
    const spec = { chainId: chain.id, pool: pool.key, tokenIn: tokenIn.address, condition: cond!, amount: raw, all: sellAll, slippageBps: slip, expiresAt: expiresAt(until), trigger };
    if (!protecting) return [orderInput(spec)];
    const [below, above] = [Math.min(tpFires!.tick, slFires!.tick), Math.max(tpFires!.tick, slFires!.tick)];
    return protectInputs(spec, { below, above, tokenIn: base.address, amount: sellAmount, slippageBps: slip, expiresAt: expiresAt(until + PROTECT_EXTRA_S) });
  };
  const feeCall = ready && owner ? { address: chain.executor, abi: executorAbi as Abi, functionName: "createRules", args: [build(() => 0, 0), emptyPermits], value: topUp, chainId: chain.id } : null;
  const fee = useNetworkFee(feeCall, owner);

  const run = () => {
    if (!owner || !ready) return;
    const until = nowS() + days * 86_400;
    const pulls: Pull[] = sellAll ? [{ token: base, amount: MAX_UINT160, approve: 1n << 255n }] : [{ token: tokenIn, amount: raw }];
    if (protecting) pulls.push({ token: base, amount: sellAmount });
    const req: SaveRequest = { chain, owner, pulls, until: protecting ? until + PROTECT_EXTRA_S : until, inputs: (exp) => build(exp, until), summary: label };
    void save.run(req, topUp);
  };

  // the words: the headline and example, the button, what will happen
  const at = (x: number | null | undefined) => (x ? fmtPrice(x) : "…");
  const m = wMarket;
  const ex = (pct: number) => (m ? fmtPrice(m * (1 + pct / 100)) : "…");
  // a fixed level in an example is the price step it would really act at, as the price card shows it
  const exStep = (pct: number) => (m ? fmtPrice(snapLevel(w.frame, pct < 0 ? "falls" : "rises", m * (1 + pct / 100), wSpacing)) : "…");
  const head: Record<OrderType, { title: string; example: string | null }> = {
    tp: { title: `Sells your ${base.symbol} when it rises to your price.`, example: m ? `At ${fmtPrice(m)} today, set ${exStep(5)}: it sells near ${exStep(5)}.` : null },
    sl: trail
      ? { title: `Your stop rises with ${base.symbol} and never falls back.`, example: m ? `From ${fmtPrice(m)}, a 5% trail sells near ${ex(-5)}, and the stop rises with the price.` : null }
      : { title: `Sells your ${base.symbol} if it falls to your stop.`, example: m ? `At ${fmtPrice(m)} today, set ${exStep(-5)}: it sells near ${exStep(-5)}.` : null },
    both: { title: "Sells at your profit or your stop, whichever comes first.", example: m ? `At ${fmtPrice(m)}, set ${exStep(5)} and ${exStep(-5)}.` : null },
    dip: trail
      ? { title: `Your buy level falls with ${base.symbol} and never rises back.`, example: m ? `From ${fmtPrice(m)}, a 5% trail buys near ${ex(5)}, and the level falls with the price.` : null }
      : { title: `Buys ${base.symbol} when it falls to your price.`, example: m ? `At ${fmtPrice(m)} today, set ${exStep(-5)}: it buys near ${exStep(-5)}.` : null },
    pump: { title: `Buys ${base.symbol} when it rises to your price.`, example: m ? `At ${fmtPrice(m)} today, set ${exStep(5)}: it buys near ${exStep(5)}.` : null },
  };
  // the button says the whole order: how much, its share of the wallet, and when ("Sell 0.25 WETH (50%) if it falls to 4,100")
  const share = !sellAll && owner && balance && balance > 0n && raw > 0n && raw <= balance ? Number((raw * 1000n) / balance) / 10 : null;
  // no-break spaces keep the amount, its token and its share on one line when the button wraps
  const shareWords = share == null ? "" : share >= 99.95 ? "\u00a0(100%)" : share < 1 ? "\u00a0(<1%)" : `\u00a0(${Math.round(share)}%)`;
  const amtWords = sellAll ? `all your ${base.symbol}` : `${amountText || "…"}\u00a0${tokenIn.symbol}${shareWords}`;
  const whenWords = trail
    ? side === "sell"
      ? `if it drops ${trailPct || "…"}% from its peak`
      : `if it bounces ${trailPct || "…"}% from its low`
    : type === "both"
      ? `at ${at(both?.rise.firesAt)} or ${at(both?.fall.firesAt)}`
      : `if it ${directionOf(type) === "falls" ? "falls" : "rises"} to ${at(firesAt)}`;
  const label = side === "sell" ? `Sell ${amtWords} ${whenWords}` : `Buy ${base.symbol} with ${amtWords} ${whenWords}`;
  // what the whole balance comes to at the order's price, for the amount card's "Max sell / Max buy" row
  const worthAt = (trail ? trailAt : type === "both" ? both?.fall.firesAt : firesAt) ?? market;
  const worth = worthAt ? (side === "sell" ? { perUnit: worthAt, symbol: quote.symbol, at: worthAt, verb: "Max sell" } : { perUnit: 1 / worthAt, symbol: base.symbol, at: worthAt, verb: "Max buy" }) : null;

  const fee6 = pool.key.fee;
  const get = (lvl: number | null | undefined) => (lvl && amt > 0 ? fillOut(side, amt, lvl, fee6) : null);
  const getWords = (lvl: number | null | undefined) => {
    if (sellAll) return `sells all your ${base.symbol} then`;
    const g = get(lvl);
    return g == null ? "enter an amount" : side === "sell" ? `you get ≈ ${fmtAmount(g, 6)} ${quote.symbol}` : `you get ≈ ${fmtAmount(g, 6)} ${base.symbol}`;
  };
  const lines: OutcomeLine[] = [];
  if (trail) lines.push({ when: side === "sell" ? `If ${base.symbol} drops ${trailPct}% from its peak (today ${at(trailAt)})` : `If ${base.symbol} bounces ${trailPct}% from its low (today ${at(trailAt)})`, then: getWords(trailAt), tone: side === "sell" ? "down" : "up" });
  else if (type === "both") {
    lines.push({ when: `If ${base.symbol} rises to ${at(both?.rise.firesAt)}`, then: getWords(both?.rise.firesAt), tone: "up" });
    lines.push({ when: `If it falls to ${at(both?.fall.firesAt)}`, then: getWords(both?.fall.firesAt), tone: "down" });
  } else lines.push({ when: `If ${base.symbol} ${directionOf(type) === "falls" ? "falls" : "rises"} to ${at(firesAt)}`, then: getWords(firesAt), tone: side === "sell" ? (type === "tp" ? "up" : "down") : "up" });
  if (protecting) {
    const s = Number(sellAmount) / 10 ** base.decimals;
    const sells = (lvl: number) => (s > 0 ? `sells ≤ ${fmtAmount(s, 6)} ${base.symbol}, ≈ ${fmtAmount(s * lvl * (1 - fee6 / 1e6), 6)} ${quote.symbol}` : raw > 0n ? "sells what the buy brings" : "enter an amount");
    lines.push({ when: `Then if it rises to ${at(tp)}`, then: sells(tp), tone: "up" });
    lines.push({ when: `or falls to ${at(sl)}`, then: sells(sl), tone: "down" });
  }

  if (save.phase.at === "done" || save.phase.at === "fixing") {
    const ph = save.phase;
    return (
      <Saved
        chain={chain}
        phase={ph}
        title={protecting ? "Order and its protection saved" : "Order saved"}
        line={`${label}. Watching from the next swap${watched ? ` of ${watched.chain.name}'s ${watched.pool.label} pool` : ""}; your ${tokenIn.symbol} stays in your wallet until it fills.`}
        onFix={() => ph.at === "done" && void save.fix(chain, ph.short, ph.until, ph.hash)}
        onAnother={() => {
          save.reset();
          setAmount("");
          setSeeded("");
        }}
      />
    );
  }

  const sellTypes = [
    { key: "tp" as const, label: TYPE_LABEL.tp },
    { key: "sl" as const, label: TYPE_LABEL.sl },
    { key: "both" as const, label: TYPE_LABEL.both },
  ];
  const buyTypes = [
    { key: "dip" as const, label: TYPE_LABEL.dip },
    { key: "pump" as const, label: TYPE_LABEL.pump },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div data-tour="ticket-side">
      <SideSwitch
        side={side}
        onSide={onSide}
        sellDisabled={noSell}
        sellReason={`An order can't sell native ${base.symbol}: it draws what it sells through Permit2, which moves tokens like USDC only.`}
        hints={{ buy: `With ${quote.symbol}`, sell: `${base.symbol} you hold` }}
      />
      </div>
      {noSell && (
        <p role="note" className="px-1 text-sm text-neutral2">
          Orders can buy {base.symbol} here, not sell it{" "}
          <InfoTip label={`Why orders can't sell ${base.symbol} here`}>An order draws what it sells through Permit2, which moves tokens like USDC only. This pool trades native {base.symbol}.</InfoTip> ·{" "}
          <Link href={tradeHref(pair, { tab: "swap" })} className="whitespace-nowrap text-accent1-ink hover:underline">
            Swap it now
          </Link>
        </p>
      )}
      <div data-tour="ticket-type">
        <Choices label="Order type" value={type} options={side === "sell" ? sellTypes : buyTypes} onPick={onType} />
      </div>
      <Headline {...head[type]} />

      {canTrail(type) && (
        <div className="flex items-center justify-between gap-3 px-1">
          <FixedOrTrailing value={trail ? "trailing" : "fixed"} onChange={(v) => setTrailing(v === "trailing")} />
          {crossChain && <span className="text-xs text-neutral2">Trailing reads this chain&apos;s pools</span>}
        </div>
      )}

      <div className="flex flex-col gap-1">
        <div data-tour="ticket-price" className="flex flex-col gap-1">
        {trail ? (
          <TrailCard side={side} frame={w.frame} market={wMarket} value={trailPct} onChange={setTrailPct} />
        ) : type === "both" ? (
          <>
            <PriceCard label={{ before: "Take profit when", after: "rises to" }} frame={w.frame} market={wMarket} direction="rises" value={level2} onChange={setLevel2} error={both?.rise.error ?? both?.clash} spacing={wSpacing} marketFailed={wFailed} />
            <PriceCard label={{ before: "Stop when", after: "falls to" }} frame={w.frame} market={wMarket} direction="falls" value={level} onChange={setLevel} error={both?.fall.error} spacing={wSpacing} marketFailed={wFailed} />
          </>
        ) : (
          <PriceCard
            label={{ before: side === "sell" ? "Sell when" : protecting ? "1 · Buy when" : "Buy when", after: directionOf(type) === "falls" ? "falls to" : "rises to" }}
            frame={w.frame}
            market={wMarket}
            direction={directionOf(type)}
            value={level}
            onChange={setLevel}
            error={one?.error}
            spacing={wSpacing}
            marketFailed={wFailed}
          />
        )}
        </div>
        <div data-tour="ticket-amount">
        <AmountCard
          label={side === "sell" ? "Sell" : "Spend"}
          token={tokenIn}
          value={amountText}
          onChange={setAmount}
          balance={owner ? balance : undefined}
          valueInQuote={side === "sell" ? (worthAt ? amt * worthAt : null) : amt}
          quoteSymbol={quote.symbol}
          error={amtErr}
          fix={short.fix}
          all={side === "sell" ? all : undefined}
          onAll={side === "sell" ? setAll : undefined}
          connected={!!owner}
          worth={worth}
        />
        </div>
        {short.dialogs}
      </div>

      {side === "buy" && (
        <div className="flex flex-col gap-3 rounded-xl border border-surface3 p-4">
          <label className="flex items-center justify-between gap-3 text-sm">
            <span className="flex flex-col">
              <span className="text-neutral1">Then protect what you buy</span>
              <span className="text-neutral2">{canProtect ? "After it fills, sell it at a take profit or a stop, whichever comes first." : noSell ? `An order can't sell native ${base.symbol}.` : "With a trailing buy the fill price isn't known yet: protect it after it fills."}</span>
            </span>
            <Switch checked={protecting} onCheckedChange={setProtect} disabled={!canProtect} aria-label="Then protect what you buy" />
          </label>
          {protecting && (
            <div className="flex flex-col gap-1">
              <PriceCard label={{ before: "2 · Then sell when", after: "rises to" }} frame={frame} market={buyAt} direction="rises" value={tpText} onChange={setTp} error={tpErr ?? protectClash} presets={[5, 10, 20]} spacing={pool.key.tickSpacing} from="the buy at" />
              <PriceCard label={{ before: "Or when", after: "falls to" }} frame={frame} market={buyAt} direction="falls" value={slText} onChange={setSl} error={slErr} presets={[3, 5, 10]} spacing={pool.key.tickSpacing} from="the buy at" />
              <p className="num px-1 pt-1 text-xs text-pretty text-neutral2">
                Sells at most {sellAmount > 0n ? `${units(sellAmount, base.decimals, 6)} ${base.symbol}` : `what the buy brings`}, which can include {base.symbol}{"\u00a0you\u00a0held\u00a0"}
                <InfoTip label="How much the protection sells">
                  The take profit and stop are read from the buy at {at(buyAt)}. They sell at most what the buy should bring at its worst fill. If the buy gets less (a part fill, or the price moved before it filled), that can include {base.symbol} you already held.
                </InfoTip>
              </p>
            </div>
          )}
        </div>
      )}

      <Row label="Ends in">
        <Choices label="Ends in" value={days} options={ENDS_IN_DAYS.map((d) => ({ key: d, label: `${d} days` }))} onPick={setDays} />
      </Row>

      <Outcome lines={sellAll || (raw > 0n && !amtErr) ? lines : lines.map((l) => ({ ...l, tone: undefined }))} note={type === "both" ? "When one sells, the other is cancelled." : protecting ? "The protection starts only once the buy fills." : undefined} />

      <Details
        rows={[
          {
            label: "Max slippage",
            value: <Choices label="Max slippage" value={slip} options={SLIPPAGE_CHOICES.map((b) => ({ key: b, label: `${b / 100}%` }))} onPick={setSlip} className="justify-end" />,
            tip: `It fills within this of the level, all at once. What can't fill stays in your wallet and the order stays armed.`,
          },
          {
            label: "Watching",
            value: (
              <Select value={watchKey} onValueChange={setWatch}>
                <SelectTrigger size="sm" className="max-w-56" aria-label="Which pool's price it watches">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  <SelectGroup>
                    <SelectItem value="self">This pool&apos;s price</SelectItem>
                    {others.map((p) => (
                      <SelectItem key={`${p.chain.key}:${p.pool.id}`} value={`${p.chain.key}:${p.pool.id}`}>
                        {p.chain.name.replace(" Sepolia", "")} · {p.pool.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            ),
            tip: "It can act on another pool's price, on this chain or the other one; it still trades in this pool.",
          },
          { label: "Gas budget", value: !owner ? "With a wallet" : topUp > 0n ? `Tops up ${units(topUp, 18, 3)} ETH` : budgetRead ? "Covered" : "Reading…", tip: "Each time it acts, the action's gas comes from your budget with Tsuneni on this chain." },
          { label: "Network fee", value: fee.data != null ? `≈ ${units(fee.data, 18, 2)} ETH · ${MODE_NAME}` : "When you sign" },
          { label: "Permission", value: !sellAll && raw <= 0n ? "—" : `${sellAll ? `Your ${base.symbol}` : `${amountText} ${tokenIn.symbol}`}${protecting ? ` and ≤ ${units(sellAmount, base.decimals, 4)} ${base.symbol}` : ""} for ${days} days`, tip: "One Permit2 signature lets Tsuneni's Executor pull this amount when it fills, and no more. Revoke it in Settings." },
        ]}
      />

      <div data-tour="ticket-place">
      <TicketButton
        phase={save.phase}
        connected={!!owner}
        ready={ready}
        label={levelErr ? "Check the price" : amtErr && raw !== 0n ? "Check the amount" : !raw && !sellAll ? "Enter an amount" : protectErr ? "Check the protection" : label}
        blocked={side === "sell" && noSell ? `Can't sell native ${base.symbol} by order` : null}
        tone={side === "buy" ? "buy" : "sell"}
        testWallet={save.testWallet}
        action="place an order"
        onRun={run}
      />
      </div>
    </div>
  );
}
