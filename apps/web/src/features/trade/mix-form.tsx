"use client";
// Trade · Keep a mix: hold your two tokens at a split by value ("half ETH, half USDC"). When the split drifts past the
// band, it sells the excess side back to the target, within what you allow it to sell. Checked on the pool's swaps and
// on Reactive's slow clock (about every 18 minutes), at most once per "Act at most every". Two ERC-20s only: it
// reads balances, so a native-ETH pool can't be kept (it says why).
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { useState } from "react";
import { type Abi, type Address, formatUnits } from "viem";
import { InfoTip } from "@/components/marks/info-tip";
import { Slider } from "@/components/ui/slider";
import { usePoolPrice } from "@/features/data/hooks";
import { useNetworkFee } from "@/features/data/use-network-fee";
import { emptyPermits } from "@/features/position/add-rule/encode";
import { Details, Outcome } from "@/features/ticket/outcome";
import { card } from "@/features/ticket/price-card";
import { amount as fmtAmount, units } from "@/lib/format";
import { priceAt } from "@/lib/price";
import { cn } from "@/lib/utils";
import { MODE_NAME } from "@/modes/testnet";
import { ENDS_IN_DAYS, MIX_EVERY, mixInput } from "./encode-order";
import { nativeBase, type Pair } from "./pairs";
import { nowS, type Pull, useSave, useTopUp } from "./save";
import { Choices, Headline, Row } from "./ticket-parts";
import { Saved, TicketButton } from "./ticket-button";
import { useTokenBalance } from "./use-balance";

const BANDS = [2, 5, 10] as const;

export function MixForm({ pair, owner }: { pair: Pair; owner: Address | undefined }) {
  const { chain, pool, frame } = pair;
  const { base, quote } = frame;
  const blocked = nativeBase(frame) ? `Not available in a native ${base.symbol} pool` : null;
  const slot = usePoolPrice(chain.id, pool.id);
  const market = slot.data ? priceAt(frame, slot.data.tick) : null;
  const baseBal = useTokenBalance(chain.id, base, owner);
  const quoteBal = useTokenBalance(chain.id, quote, owner);
  const [quotePct, setQuotePct] = useState(50);
  const [band, setBand] = useState<number>(5);
  const [every, setEvery] = useState<number>(21_600);
  const [days, setDays] = useState<(typeof ENDS_IN_DAYS)[number]>(30);
  const { topUp, ready: budgetRead } = useTopUp(owner, chain.id);
  const save = useSave();

  // the wallet now, valued in the quote token at the pool's price
  const b = baseBal != null ? Number(formatUnits(baseBal, base.decimals)) : null;
  const q = quoteBal != null ? Number(formatUnits(quoteBal, quote.decimals)) : null;
  const total = b != null && q != null && market ? b * market + q : null;
  const nowPct = total ? (q! / total) * 100 : null;
  const off = nowPct != null ? nowPct - quotePct : null;
  const acts = off != null && Math.abs(off) > band;
  // it may sell up to what the wallet holds of each today (it can never sell more than is there)
  const cap0 = base.address.toLowerCase() === pool.key.currency0.toLowerCase() ? (baseBal ?? 0n) : (quoteBal ?? 0n);
  const cap1 = base.address.toLowerCase() === pool.key.currency1.toLowerCase() ? (baseBal ?? 0n) : (quoteBal ?? 0n);
  const empty = baseBal === 0n && quoteBal === 0n;
  const ready = !blocked && budgetRead && baseBal != null && quoteBal != null && !empty;

  const build = (expiresAt: number) => [mixInput({ pool: pool.key, inverted: frame.inverted, quotePct, driftPct: band, interval: every, cap0, cap1, expiresAt })];
  const fee = useNetworkFee(ready && owner ? { address: chain.executor, abi: executorAbi as Abi, functionName: "createRules", args: [build(0), emptyPermits], value: topUp, chainId: chain.id } : null, owner);
  const label = `Keep ${100 - quotePct} % ${base.symbol} · ${quotePct} % ${quote.symbol}`;

  const today =
    total == null || nowPct == null
      ? owner
        ? "Reading your wallet…"
        : "Your split shows with a wallet"
      : total === 0
        ? `Nothing to keep yet: it acts once ${base.symbol} or ${quote.symbol} arrives`
        : !acts
          ? `Today ${(100 - nowPct).toFixed(0)} / ${nowPct.toFixed(0)}: inside the band`
          : off! > 0
            ? `Today ${(100 - nowPct).toFixed(0)} / ${nowPct.toFixed(0)}: it would buy ≈ ${fmtAmount(((off! / 100) * total) / market!, 4)} ${base.symbol}`
            : `Today ${(100 - nowPct).toFixed(0)} / ${nowPct.toFixed(0)}: it would sell ≈ ${fmtAmount(((-off! / 100) * total) / market!, 4)} ${base.symbol}`;

  if (save.phase.at === "done" || save.phase.at === "fixing") {
    const ph = save.phase;
    return (
      <Saved
        chain={chain}
        phase={ph}
        title="Mix saved"
        line={`${label}, ±${band} %. Checked from the next swap; your tokens stay in your wallet.`}
        onFix={() => ph.at === "done" && void save.fix(chain, ph.short, ph.until, ph.hash)}
        onAnother={save.reset}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {blocked && (
        <p role="note" className="rounded-xl bg-surface2 p-3 text-sm text-neutral1">
          Can&apos;t keep a mix in a native {base.symbol} pool{" "}
          <InfoTip label="Why a mix can't be kept here">Keep a mix draws both tokens through Permit2, which moves tokens like WETH and USDC only. This pool trades native {base.symbol}.</InfoTip>
        </p>
      )}
      <Headline title={`Holds your ${base.symbol} and ${quote.symbol} at a split by value.`} example={market ? `At 50 / 50 with a 5 % band, a rally that takes you to 56 / 44 sells the 6 % back to ${quote.symbol}. It trades only the excess.` : null} />
      {/* in a pool it can't keep, the controls stay visible (so it's clear what it would do) but can't be set */}
      <fieldset disabled={!!blocked} className="contents">
      <div className={cn(card, blocked && "pointer-events-none opacity-50")} aria-disabled={!!blocked}>
        <div className="flex items-center justify-between text-sm text-neutral2">
          <span>Keep</span>
          <span className="num">
            {nowPct != null && `today ${(100 - nowPct).toFixed(0)} / ${nowPct.toFixed(0)}`}
          </span>
        </div>
        <p className="num text-[36px] leading-[44px] font-[485] text-neutral1">
          {100 - quotePct} <span className="text-neutral2">/</span> {quotePct}
        </p>
        <div className="num flex justify-between text-sm text-neutral2">
          <span>
            {base.symbol} {100 - quotePct} %
          </span>
          <span>
            {quotePct} % {quote.symbol}
          </span>
        </div>
        <Slider className="mt-3" value={[100 - quotePct]} min={0} max={100} step={5} disabled={!!blocked} onValueChange={([v]) => setQuotePct(100 - (v ?? 50))} aria-label={`Share kept in ${base.symbol}`} />
      </div>
      <Row label="Act when off by">
        <Choices label="Act when off by" value={band} options={BANDS.map((x) => ({ key: x, label: `${x} %` }))} onPick={setBand} />
      </Row>
      <Row label="Act at most every">
        <Choices label="Act at most every" value={every} options={MIX_EVERY.map((e) => ({ key: e.s, label: e.label }))} onPick={setEvery} />
      </Row>
      <Row label="Ends in">
        <Choices label="Ends in" value={days} options={ENDS_IN_DAYS.map((d) => ({ key: d, label: `${d} days` }))} onPick={setDays} />
      </Row>
      </fieldset>
      {!blocked && <Outcome lines={[{ when: "Now", then: today }]} />}
      <Details
        rows={[
          { label: "Checked", value: "On every swap, and about every 18 min", tip: "Reactive's slow clock checks it about every 18 minutes too; it acts at most once per “Act at most every”." },
          { label: "May sell", value: baseBal != null && quoteBal != null ? `≤ ${units(baseBal, base.decimals, 5)} ${base.symbol} and ≤ ${units(quoteBal, quote.decimals, 2)} ${quote.symbol}` : "—", tip: "What your wallet holds today: it never sells more than this of either." },
          { label: "Gas budget", value: !owner ? "With a wallet" : topUp > 0n ? `Tops up ${units(topUp, 18, 3)} ETH` : budgetRead ? "Covered" : "Reading…" },
          { label: "Network fee", value: fee.data != null ? `≈ ${units(fee.data, 18, 2)} ETH · ${MODE_NAME}` : "When you sign" },
        ]}
      />
      <TicketButton
        phase={save.phase}
        connected={!!owner}
        ready={ready}
        label={empty ? `No ${base.symbol} or ${quote.symbol} to keep yet` : label}
        blocked={blocked}
        testWallet={save.testWallet}
        action="keep a mix"
        onRun={() => {
          if (!owner || !ready) return;
          const until = nowS() + days * 86_400;
          const pulls: Pull[] = [
            ...(baseBal! > 0n ? [{ token: base, amount: baseBal! }] : []),
            ...(quoteBal! > 0n ? [{ token: quote, amount: quoteBal! }] : []),
          ];
          void save.run({ chain, owner, pulls, until, inputs: (exp) => build(exp(until)), summary: label }, topUp);
        }}
      />
    </div>
  );
}
