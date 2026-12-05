"use client";
// Trade · Recurring: buy (or sell) a fixed amount on a clock, until a total is spent. "Buy ETH with 50 USDC every day,
// 10 times." The Watcher checks a schedule on the pool's swaps and on Reactive's slow clock (about every 18 minutes),
// at most once per interval; the first buy runs one interval after saving. It completes on the amount spent, so a part
// fill or a skipped day leaves the rest for later.
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { useState } from "react";
import type { Abi, Address } from "viem";
import { usePoolPrice } from "@/features/data/hooks";
import { useNetworkFee } from "@/features/data/use-network-fee";
import { emptyPermits } from "@/features/position/add-rule/encode";
import { AmountCard, amountError, parseAmount } from "@/features/ticket/amount-card";
import { Details, Outcome } from "@/features/ticket/outcome";
import { amount as fmtAmount, units } from "@/lib/format";
import { priceAt } from "@/lib/price";
import { MODE_NAME } from "@/modes/testnet";
import { DEFAULT_SLIPPAGE_BPS, EVERY, type Every, recurringInput, recurringLifetime, SLIPPAGE_CHOICES, type Side } from "./encode-order";
import { nativeBase, type Pair } from "./pairs";
import { nowS, useSave, useTopUp } from "./save";
import { Choices, Headline, Row, SideSwitch } from "./ticket-parts";
import { Saved, TicketButton } from "./ticket-button";
import { useShortfall } from "./shortfall";
import { useTokenBalance } from "./use-balance";

const TIMES = [5, 10, 30] as const;

const dateIn = (s: number) => new Date(Date.now() + s * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const everyWords = (s: Every) => EVERY.find((e) => e.s === s)!.label;

export function RecurringForm({ pair, owner, side, onSide }: { pair: Pair; owner: Address | undefined; side: Side; onSide: (s: Side) => void }) {
  const { chain, pool, frame } = pair;
  const { base, quote } = frame;
  const noSell = nativeBase(frame);
  const slot = usePoolPrice(chain.id, pool.id);
  const market = slot.data ? priceAt(frame, slot.data.tick) : null;
  const tokenIn = side === "sell" ? base : quote;
  const balance = useTokenBalance(chain.id, tokenIn, owner);
  const [text, setText] = useState("");
  const [every, setEvery] = useState<Every>(86_400);
  const [times, setTimes] = useState<number>(10);
  const [slip, setSlip] = useState<number>(DEFAULT_SLIPPAGE_BPS);
  const per = parseAmount(text, tokenIn.decimals);
  const total = per > 0n ? per * BigInt(times) : 0n;
  // the first buy needs only one buy's worth in the wallet; each later one draws what's there then
  const err = amountError(per, owner ? balance : undefined, tokenIn);
  const perNum = per > 0n ? Number(per) / 10 ** tokenIn.decimals : 0;
  const life = recurringLifetime(per, total, every);
  const { topUp, ready: budgetRead } = useTopUp(owner, chain.id);
  const save = useSave();
  const short = useShortfall({ pair, token: tokenIn, need: per, balance: owner ? balance : undefined, owner, testWallet: save.testWallet });
  const ready = per > 0n && !err && budgetRead && !(side === "sell" && noSell);

  const build = (expiresAt: number) => [recurringInput({ chainId: chain.id, pool: pool.key, tokenIn: tokenIn.address, perBuy: per, total, interval: every, expiresAt, slippageBps: slip })];
  const fee = useNetworkFee(ready && owner ? { address: chain.executor, abi: executorAbi as Abi, functionName: "createRules", args: [build(0), emptyPermits], value: topUp, chainId: chain.id } : null, owner);

  const verb = side === "buy" ? "Buy" : "Sell";
  const label = side === "buy" ? `Buy ${base.symbol} with ${text || "…"} ${quote.symbol} every ${everyWords(every)}` : `Sell ${text || "…"} ${base.symbol} every ${everyWords(every)}`;
  const each = perNum && market ? (side === "buy" ? perNum / market : perNum * market) * (1 - pool.key.fee / 1e6) : null;

  if (save.phase.at === "done" || save.phase.at === "fixing") {
    const ph = save.phase;
    return (
      <Saved
        chain={chain}
        phase={ph}
        title="Recurring order saved"
        line={`${label}, ${times} times. The first runs in 1 ${everyWords(every)}; your ${tokenIn.symbol} stays in your wallet until each one.`}
        onFix={() => ph.at === "done" && void save.fix(chain, ph.short, ph.until, ph.hash)}
        onAnother={() => {
          save.reset();
          setText("");
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <SideSwitch
        side={side}
        onSide={onSide}
        sellDisabled={noSell}
        sellReason={`A recurring order can't sell native ${base.symbol}: Permit2 moves tokens like USDC only.`}
        hints={{ buy: `With ${quote.symbol}`, sell: `${base.symbol} you hold` }}
      />
      <Headline
        title={side === "buy" ? `Buys ${base.symbol} with the same amount on a clock.` : `Sells the same amount of ${base.symbol} on a clock.`}
        example={market ? (side === "buy" ? `50 ${quote.symbol} a day buys ≈ ${fmtAmount(50 / market, 4)} ${base.symbol} at today's price.` : `0.01 ${base.symbol} a day sells for ≈ ${fmtAmount(0.01 * market, 4)} ${quote.symbol} at today's price.`) : null}
      />
      <AmountCard
        label={side === "buy" ? "Spend each time" : "Sell each time"}
        token={tokenIn}
        value={text}
        onChange={setText}
        balance={owner ? balance : undefined}
        valueInQuote={side === "sell" ? (market ? perNum * market : null) : perNum}
        quoteSymbol={quote.symbol}
        error={err}
        fix={short.fix}
        connected={!!owner}
        worth={market ? (side === "sell" ? { perUnit: market, symbol: quote.symbol, at: market, verb: "Max sell" } : { perUnit: 1 / market, symbol: base.symbol, at: market, verb: "Max buy" }) : null}
      />
      {short.dialogs}
      <Row label="Every">
        <Choices label="Every" value={every} options={EVERY.map((e) => ({ key: e.s, label: e.label }))} onPick={setEvery} />
      </Row>
      <Row label="How many times">
        <Choices label="How many times" value={times} options={TIMES.map((t) => ({ key: t, label: `${t}×` }))} onPick={setTimes} />
      </Row>
      <Outcome
        lines={[
          { when: `Each ${everyWords(every)}, ${times} times`, then: each ? `≈ ${fmtAmount(each, 6)} ${side === "buy" ? base.symbol : quote.symbol} at today's price` : "enter an amount", tone: each ? (side === "buy" ? "up" : "down") : undefined },
          { when: "In all", then: total > 0n ? `${units(total, tokenIn.decimals, 6)} ${tokenIn.symbol}` : "—" },
          { when: "First, then last", then: `${dateIn(every)} → about ${dateIn(every * times)}` },
        ]}
        note={`The first ${side === "buy" ? "buy" : "sale"} runs one ${everyWords(every)} after you save.`}
      />
      <Details
        rows={[
          { label: "Max slippage", value: <Choices label="Max slippage" value={slip} options={SLIPPAGE_CHOICES.map((b) => ({ key: b, label: `${b / 100}%` }))} onPick={setSlip} className="justify-end" />, tip: "Each one fills within this of the price then; what can't fill stays in your wallet. A skipped one (an empty wallet, a thin pool) waits for the next." },
          { label: "Gas budget", value: !owner ? "With a wallet" : topUp > 0n ? `Tops up ${units(topUp, 18, 3)} ETH` : budgetRead ? "Covered" : "Reading…", tip: `Each ${verb.toLowerCase()} pays its gas from your budget with Tsuneni on this chain.` },
          { label: "Network fee", value: fee.data != null ? `≈ ${units(fee.data, 18, 2)} ETH · ${MODE_NAME}` : "When you sign" },
          { label: "Permission", value: total > 0n ? `${units(total, tokenIn.decimals, 6)} ${tokenIn.symbol} until ${dateIn(life)}` : "—", tip: "One Permit2 signature for the total, lasting until the last one can run. Revoke it in Settings." },
        ]}
      />
      <TicketButton
        phase={save.phase}
        connected={!!owner}
        ready={ready}
        label={!per ? "Enter an amount" : err ? "Check the amount" : `${label}, ${times}×`}
        blocked={side === "sell" && noSell ? `Can't sell native ${base.symbol} on a schedule` : null}
        tone={side === "buy" ? "buy" : "sell"}
        testWallet={save.testWallet}
        action="start a recurring order"
        onRun={() => {
          if (!owner || !ready) return;
          const until = nowS() + life;
          void save.run({ chain, owner, pulls: [{ token: tokenIn, amount: total }], until, inputs: (exp) => build(exp(until)), summary: `${label}, ${times}×` }, topUp);
        }}
      />
    </div>
  );
}
