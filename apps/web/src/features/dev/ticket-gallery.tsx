"use client";
// The ticket's pieces in their states, on the demo pool's live price: price card (seeded, past the market, too close,
// flipped), amount card (typed, over the balance, 100% with what you add, no wallet), trailing (sell and buy), outcome, details,
// and the hover cards on a real action of the demo wallet's. A review tool for /dev only.
import { useState } from "react";
import { parseUnits } from "viem";
import { usePoolPrice } from "@/features/data/hooks";
import { useAccountIndex } from "@/features/data/hooks";
import { frameFor, priceAt } from "@/lib/price";
import { testnet } from "@/modes/testnet";
import { ActionHover, RuleHover } from "@/features/ticket/action-hover";
import { AmountCard, amountError, parseAmount } from "@/features/ticket/amount-card";
import { checkLevel } from "@/features/ticket/levels";
import { Details, Outcome } from "@/features/ticket/outcome";
import { PriceCard, seedLevel } from "@/features/ticket/price-card";
import { FixedOrTrailing, TrailCard } from "@/features/ticket/trail-card";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-surface3 pt-6">
      <h2 className="text-sm text-neutral2">{title}</h2>
      {children}
    </section>
  );
}

export function TicketGallery() {
  const chain = testnet.chains.base;
  const pool = chain.pools[0]!;
  const frame = frameFor(chain, pool.key.currency0, pool.key.currency1)!;
  const slot = usePoolPrice(chain.id, pool.id);
  const market = slot.data ? priceAt(frame, slot.data.tick) : null;
  const tick = slot.data?.tick;
  const sp = pool.key.tickSpacing;
  const [seeded, setSeeded] = useState("");
  const [typed, setTyped] = useState("");
  const [amt, setAmt] = useState("0.25");
  const [over, setOver] = useState("12");
  const [all, setAll] = useState(true);
  const [full, setFull] = useState("0.5");
  const [mode, setMode] = useState<"fixed" | "trailing">("trailing");
  const [trail, setTrail] = useState("5");
  const [trailBuy, setTrailBuy] = useState("3");
  if (market && !seeded) setSeeded(seedLevel(market, -5));
  const ok = checkLevel(frame, sp, tick, market, "falls", seeded);
  const past = checkLevel(frame, sp, tick, market, "falls", market ? seedLevel(market, 2) : "");
  const close = checkLevel(frame, sp, tick, market, "falls", market ? String(market * 0.99995) : "");
  const balance = parseUnits("0.5", 18);
  const worthSell = market ? { perUnit: market * 0.95, symbol: frame.quote.symbol, at: market * 0.95, verb: "Max sell" } : null;
  const demo = useAccountIndex(testnet.demoWallet);
  const acted = demo.data?.actions.find((a) => a.kind === "reactive" && a.status === 0 && a.swappedIn !== "0" && a.proof?.callbackTx);
  const ruleOf = (key: string | null) => demo.data?.rules.find((r) => r.id === key);
  const notFilled = demo.data?.actions.find((a) => a.status === 0 && a.swappedIn === "0");
  const someRule = demo.data?.rules[0];
  return (
    <div className="flex flex-col gap-10">
      <Section title="Price card · seeded −5% · past the market · too close for the pool's steps">
        <div className="grid gap-4 lg:grid-cols-3">
          <PriceCard label={{ before: "Sell when", after: "falls to" }} frame={frame} market={market} direction="falls" value={seeded} onChange={setSeeded} error={ok.error} />
          <PriceCard label={{ before: "Sell when", after: "falls to" }} frame={frame} market={market} direction="falls" value={market ? seedLevel(market, 2) : ""} onChange={() => {}} error={past.error} />
          <PriceCard label={{ before: "Buy when", after: "rises to" }} frame={frame} market={market} direction="rises" value={market ? String(market * 0.99995) : ""} onChange={() => {}} error={close.error ?? "Too close to today's price: on this pool's price steps it would act at once"} />
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <PriceCard label={{ before: "Buy when", after: "falls to" }} frame={frame} market={null} direction="falls" value="" onChange={() => {}} />
          <PriceCard label={{ before: "Sell when", after: "rises to" }} frame={frame} market={market} direction="rises" value={typed} onChange={setTyped} error={typed ? checkLevel(frame, sp, tick, market, "rises", typed).error : null} />
        </div>
      </Section>

      <Section title="Amount card · typed · over the balance (with each way to get it) · 100% with what you add · no wallet">
        <div className="grid gap-4 lg:grid-cols-2">
          <AmountCard label="Sell" token={frame.base} value={amt} onChange={setAmt} balance={balance} valueInQuote={market ? Number(amt || 0) * market : null} quoteSymbol={frame.quote.symbol} error={amountError(parseAmount(amt, 18), balance, frame.base)} worth={worthSell} />
          <AmountCard label="Sell" token={frame.base} value={over} onChange={setOver} balance={balance} valueInQuote={null} quoteSymbol={frame.quote.symbol} error={amountError(parseAmount(over, 18), balance, frame.base)} fix={{ label: "Wrap ETH", onClick: () => {} }} />
          <AmountCard label="Sell" token={frame.base} value={over} onChange={setOver} balance={balance} valueInQuote={null} quoteSymbol={frame.quote.symbol} error={amountError(parseAmount(over, 18), balance, frame.base)} fix={{ label: `Swap ${frame.quote.symbol} for ${frame.base.symbol}`, href: "/trade?tab=swap&side=buy" }} />
          <AmountCard label="Sell" token={frame.base} value={over} onChange={setOver} balance={balance} valueInQuote={null} quoteSymbol={frame.quote.symbol} error={amountError(parseAmount(over, 18), balance, frame.base)} fix={{ label: "Get test funds", onClick: () => {} }} />
          <AmountCard label="Sell" token={frame.base} value={full} onChange={setFull} balance={balance} valueInQuote={market ? Number(full || 0) * market : null} quoteSymbol={frame.quote.symbol} all={all} onAll={setAll} error={null} worth={worthSell} />
          <AmountCard label="Spend" token={frame.quote} value="" onChange={() => {}} balance={undefined} valueInQuote={null} quoteSymbol={frame.quote.symbol} connected={false} worth={market ? { perUnit: 1 / market, symbol: frame.base.symbol, at: market, verb: "Max buy" } : null} />
        </div>
      </Section>

      <Section title="Fixed or trailing · trailing sell · trailing buy">
        <FixedOrTrailing value={mode} onChange={setMode} />
        <div className="grid gap-4 lg:grid-cols-2">
          <TrailCard side="sell" frame={frame} market={market} value={trail} onChange={setTrail} />
          <TrailCard side="buy" frame={frame} market={market} value={trailBuy} onChange={setTrailBuy} />
        </div>
      </Section>

      <Section title="Outcome and Details">
        <div className="grid max-w-md gap-4">
          <Outcome
            lines={[
              { when: `If ETH rises to ${market ? (market * 1.05).toFixed(0) : "…"}`, then: "you get ≈ 2,351 USDC", tone: "up" },
              { when: `If ETH falls to ${market ? (market * 0.95).toFixed(0) : "…"}`, then: "you get ≈ 2,127 USDC", tone: "down" },
            ]}
            note="Whichever comes first; the other is cancelled."
          />
          <Details
            defaultOpen
            rows={[
              { label: "Fills", value: "Within 1% of the level", tip: "A price limit: what can't fill within it stays in your wallet and the order stays armed" },
              { label: "Gas budget", value: "Tops up 0.0003 ETH" },
              { label: "Network fee", value: "≈ 0.000004 ETH" },
              { label: "Ends", value: "in 30 days" },
            ]}
          />
        </div>
      </Section>

      <Section title="Hover cards · an action · a not filled · a rule (hover or tap the words)">
        <div className="flex flex-wrap items-center gap-6 text-sm">
          {acted ? <ActionHover action={acted} rule={ruleOf(acted.ruleKey)} /> : <span className="text-neutral3">reading the demo wallet&apos;s actions…</span>}
          {notFilled && <ActionHover action={notFilled} rule={ruleOf(notFilled.ruleKey)} />}
          {someRule && <RuleHover rule={someRule} />}
        </div>
      </Section>
    </div>
  );
}
