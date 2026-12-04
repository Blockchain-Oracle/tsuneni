"use client";
// A token order (J4): sell a token from your wallet for the pool's other token when the price reaches a level, a
// stop-loss or take-profit on a holding, or a buy on a dip. It's a rule like any other (action SWAP, no position):
// the Watcher fires it on the pool's swaps, and the Executor pulls the amount through Permit2 at that moment, so
// the tokens stay in your wallet until then. One Permit2 approval per token (once), one signature, one transaction.

import { useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { Loader2Icon } from "lucide-react";
import { useState } from "react";
import { type Abi, type Address, type Hex, erc20Abi, formatUnits, parseEther, parseUnits, zeroAddress } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { NetworkLogo, TokenLogo, AmountText } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useBudgets, usePoolPrice } from "@/features/data/hooks";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { useNetworkFee } from "@/features/data/use-network-fee";
import { emptyPermits, GEN5_OFF, pctFallToTicks, pctToTicks, seedPrice, parsePrice, type RuleInputArg } from "@/features/position/add-rule/encode";
import { isTestWallet } from "@/features/try/way-in";
import { amount as fmtAmount, pct, price as fmtPrice, shortHash, units } from "@/lib/format";
import { approvePermit2, needsPermit2Approval, signPermit2Batch } from "@/lib/permit2";
import { frameFor, priceAt, tickCondition } from "@/lib/price";
import { ACTION, TRIGGER } from "@/lib/rules";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { chainById, chainList, explorerTx, MODE_NAME } from "@/modes/testnet";
import { TRY_RULE_TTL_S } from "@/modes/try";

const ZERO32 = `0x${"0".repeat(64)}` as Hex;
const DAYS = [7, 30, 90] as const; // how long the order stays active (its Permit2 expiry and the rule's)
const MAX_UINT128 = (1n << 128n) - 1n;
const MAX_UINT160 = (1n << 160n) - 1n;
const SHORT_BUDGET = parseEther("0.0001");
const TOP_UP = parseEther("0.0003");
/** Seconds now, read at send time (outside render). */
const nowS = () => Math.floor(Date.now() / 1000);

type Phase = { at: "idle" } | { at: "approving" } | { at: "signing" } | { at: "saving" } | { at: "confirming"; hash: Hex } | { at: "done"; hash: Hex } | { at: "error"; text: string };

function words(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  if (/reject|denied|declined/i.test(m)) return "You declined in your wallet. Nothing was saved.";
  return m.split("\n")[0]!.slice(0, 200);
}

export function OrderDialog({ owner, onClose, initial }: { owner: Address; onClose: () => void; initial?: { chainId: number; side: "sell" | "buy" } }) {
  const qc = useQueryClient();
  const { connector } = useAccount();
  // from a token's home: its chain, selling it (WETH) or buying WETH with it (USDC)
  const [chainId, setChainId] = useState<number>(initial?.chainId ?? chainList[0]!.id);
  const chain = chainById(chainId)!;
  const pools = [...chain.pools, ...chain.tryPools].filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i);
  const [poolId, setPoolId] = useState<string>(pools[0]!.id);
  const pool = pools.find((p) => p.id === poolId) ?? pools[0]!;
  const frame = frameFor(chain, pool.key.currency0, pool.key.currency1)!;
  const slot = usePoolPrice(chain.id, pool.id);
  const price = slot.data ? priceAt(frame, slot.data.tick) : null;
  const [picked, setSide] = useState<"sell" | "buy">(initial?.side ?? "sell");
  // an order draws what it sells through Permit2, which moves ERC-20s only: in a native-ETH pool (Mainnet) it can buy
  // ETH with USDC but can't sell ETH itself
  const baseNative = frame.base.address.toLowerCase() === zeroAddress;
  const side = baseNative ? "buy" : picked;
  const [when, setWhen] = useState<"falls" | "rises" | "either" | "trailing">("falls");
  const [level, setLevel] = useState("");
  // whichever first: `level` is the fall, `level2` the rise; trailing: how far from its best (or low)
  const [level2, setLevel2] = useState("");
  const [trailPct, setTrailPct] = useState("5");
  const [allOfIt, setAllOfIt] = useState(false);
  const [days, setDays] = useState<(typeof DAYS)[number]>(30);
  const [amountStr, setAmountStr] = useState("");
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const tokenIn = side === "sell" ? frame.base : frame.quote;
  const tokenOut = side === "sell" ? frame.quote : frame.base;

  // the level starts 3 % from the price in the direction chosen, once the pool's price is known
  const seedKey = `${pool.id}-${when}`;
  const [seededFor, setSeededFor] = useState("");
  if (price && seededFor !== seedKey) {
    setSeededFor(seedKey);
    setLevel(seedPrice(price * (when === "rises" ? 1.03 : 0.97)));
    setLevel2(seedPrice(price * 1.03));
  }

  const balance = useReadContract({ address: tokenIn.address, abi: erc20Abi, functionName: "balanceOf", args: [owner], chainId: chain.id });
  const budgets = useBudgets(owner);
  const current = budgets.find((q) => q.data?.[0]?.chain.id === chain.id)?.data?.find((b) => b.current);
  // a top-up first repays what's owed (the Executor's _credit), so it carries that too; and Save waits for the read,
  // so a pending one never reads as "no top-up needed"
  const topUp = current && current.balance < SHORT_BUDGET ? TOP_UP + current.owed : 0n;

  const lvl = parsePrice(level);
  let amt = 0n;
  try {
    amt = amountStr.trim() ? parseUnits(amountStr.trim(), tokenIn.decimals) : 0n;
  } catch {
    amt = -1n;
  }
  const lvl2 = parsePrice(level2);
  const trail = Number(trailPct);
  const sp = pool.key.tickSpacing;
  const levelError =
    when === "trailing"
      ? !(trail >= 0.1 && trail <= 50)
        ? "Between 0.1% and 50%"
        : null
      : !(lvl > 0)
        ? "Enter a price"
        : price && (when === "falls" || when === "either") && lvl >= price
          ? "Below the price now, or it acts at once"
          : price && when === "rises" && lvl <= price
            ? "Above the price now, or it acts at once"
            : null;
  const level2Error = when !== "either" ? null : !(lvl2 > 0) ? "Enter a price" : price && lvl2 <= price ? "Above the price now, or it acts at once" : null;
  const amountError = allOfIt
    ? balance.data === 0n
      ? `No ${tokenIn.symbol} in your wallet yet: it sells what's there when it fires`
      : null
    : amt < 0n
      ? "Not a number"
      : amt === 0n
        ? "Enter an amount"
        : balance.data != null && amt > balance.data
          ? `More than your ${fmtAmount(Number(formatUnits(balance.data, tokenIn.decimals)))} ${tokenIn.symbol}`
          : null;
  const fires = when === "falls" || when === "rises" ? (lvl > 0 ? tickCondition(frame, when, lvl, sp) : null) : when === "either" ? (lvl > 0 ? tickCondition(frame, "falls", lvl, sp) : null) : null;
  const fires2 = when === "either" && lvl2 > 0 ? tickCondition(frame, "rises", lvl2, sp) : null;
  const firesAt = fires ? priceAt(frame, fires.tick) : null;
  const firesAt2 = fires2 ? priceAt(frame, fires2.tick) : null;
  // on the pool's levels (snapped to its spacing), a level that lands on or past the live tick acts at once
  const tick = slot.data?.tick;
  const snapsNow = (c: typeof fires) => c != null && tick != null && (c.trigger === "BELOW" ? tick <= c.tick : tick >= c.tick);
  const snapError =
    when !== "trailing" && (snapsNow(fires) || snapsNow(fires2))
      ? "Too close to the price: on this pool's levels it would act at once"
      : when === "either" && fires && fires2 && fires.tick === fires2.tick
        ? "Too close together for this pool: they land on the same level"
        : null;
  const ready = !levelError && !level2Error && !snapError && !amountError && (when === "trailing" || (!!fires && (when !== "either" || !!fires2))) && !!current;
  // the save's own network fee for the read-back, estimated without the Permit2 signature (it adds little)
  const feeInput = ready && fires
    ? ({
        trigger: fires.trigger === "BELOW" ? TRIGGER.BELOW : TRIGGER.ABOVE, action: ACTION.SWAP, payout: 0, options: 0, slippageBps: 100, maxPerDay: 6, interval: 0, expiresAt: 0,
        below: fires.trigger === "BELOW" ? fires.tick : 0, above: fires.trigger === "ABOVE" ? fires.tick : 0, trail: 0, buffer: 0, maxDrift: pctToTicks(1), tokenId: 0n, triggerChainId: 0n,
        triggerPool: ZERO32, orderPool: pool.key, tokenIn: tokenIn.address, amount: 0n, limit: amt > 0n ? amt : 1n, minFees: 0n, nextIndex: 0, destChainId: 0n, moveId: ZERO32, maxFeeBps: 0,
        targetBps: 0, driftBps: 0, wait: 0, maxGasPrice: 0n, ...GEN5_OFF,
      } satisfies RuleInputArg)
    : null;
  const saveFee = useNetworkFee(feeInput ? { address: chain.executor, abi: executorAbi as Abi, functionName: "createRules", args: [[feeInput], emptyPermits], value: topUp, chainId: chain.id } : null, owner);
  const busy = phase.at === "approving" || phase.at === "signing" || phase.at === "saving" || phase.at === "confirming";

  const run = async () => {
    if (!ready) return;
    try {
      await onChain(chain.id);
      // "All of it" sells whatever the wallet holds when it fires: that needs the unlimited approval to Permit2, not
      // one sized to today's balance
      if (await needsPermit2Approval(chain.id, owner, tokenIn.address, allOfIt ? 1n << 255n : amt, chain.executor)) {
        setPhase({ at: "approving" });
        await approvePermit2(chain.id, tokenIn.address);
      }
      setPhase({ at: "signing" });
      const now = nowS();
      const until = now + days * 86_400;
      // "All of it": no limit of its own; the order still never sells more than the wallet holds when it fires
      const { batch, batchSig } = await signPermit2Batch(chain.id, owner, chain.executor, [{ token: tokenIn.address, amount: allOfIt ? MAX_UINT160 : amt }], until);
      // a sell trails a fall from the best price, a buy a rise from the low: each converted its own way
      const ticks = side === "sell" ? pctFallToTicks(trail) : pctToTicks(trail);
      // a sell trails the best price and fires on the way down; a buy trails the low and fires on the way up (in an
      // inverted frame a falling price is a rising tick, so the sign flips, as Add rule's trailing exit does)
      const trailTicks = side === "sell" ? (frame.inverted ? -ticks : ticks) : frame.inverted ? ticks : -ticks;
      const cond =
        when === "trailing"
          ? { trigger: TRIGGER.TRAILING, below: 0, above: 0, trail: trailTicks }
          : when === "either"
            ? (() => {
                const below = fires!.trigger === "BELOW" ? fires!.tick : fires2!.tick;
                const above = fires!.trigger === "ABOVE" ? fires!.tick : fires2!.tick;
                return { trigger: TRIGGER.EITHER, below, above, trail: 0 };
              })()
            : { trigger: fires!.trigger === "BELOW" ? TRIGGER.BELOW : TRIGGER.ABOVE, below: fires!.trigger === "BELOW" ? fires!.tick : 0, above: fires!.trigger === "ABOVE" ? fires!.tick : 0, trail: 0 };
      const input: RuleInputArg = {
        trigger: cond.trigger,
        action: ACTION.SWAP,
        payout: 0,
        options: 0,
        slippageBps: 100,
        maxPerDay: 6,
        interval: 0,
        // a test wallet's rules renew weekly on each visit; your own wallet's order ends with its allowance
        expiresAt: isTestWallet(connector) ? now + TRY_RULE_TTL_S : until,
        below: cond.below,
        above: cond.above,
        trail: cond.trail,
        buffer: 0,
        maxDrift: pctToTicks(1),
        tokenId: 0n,
        triggerChainId: 0n,
        triggerPool: ZERO32,
        orderPool: pool.key,
        tokenIn: tokenIn.address,
        amount: 0n, // no per-fire cap: the whole order fills at once
        limit: allOfIt ? MAX_UINT128 : amt,
        minFees: 0n,
        nextIndex: 0,
        destChainId: 0n,
        moveId: ZERO32,
        maxFeeBps: 0,
        targetBps: 0,
        driftBps: 0,
        wait: 0,
        maxGasPrice: 0n,
        ...GEN5_OFF,
      };
      setPhase({ at: "saving" });
      const call = { address: chain.executor, abi: executorAbi, functionName: "createRules", args: [[input], { ...emptyPermits, batch, batchSig }], value: topUp, chainId: chain.id } as const;
      const hash = await writeContract(wagmiConfig, { ...call, gas: await executorGas(call) });
      setPhase({ at: "confirming", hash });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on-chain. Nothing was saved.");
      await refreshWhenIndexed(qc, chain.id, receipt.blockNumber, [["account"], ["budgets"]]);
      setPhase({ at: "done", hash });
    } catch (e) {
      setPhase({ at: "error", text: words(e) });
    }
  };

  const howMuch = allOfIt ? `all the ${tokenIn.symbol}` : `${amountStr || "…"} ${tokenIn.symbol}`;
  const at = (x: number | null) => (x ? fmtPrice(x) : "…");
  const trigger =
    when === "trailing"
      ? side === "sell"
        ? `${frame.base.symbol} falls ${trailPct}% from its best`
        : `${frame.base.symbol} rises ${trailPct}% from its low`
      : when === "either"
        ? `${frame.base.symbol} falls to ${at(firesAt)} or rises to ${at(firesAt2)} ${frame.quote.symbol}, whichever comes first`
        : `${frame.base.symbol} ${when === "falls" ? "falls to" : "rises to"} ${at(firesAt)} ${frame.quote.symbol}`;
  const sentence = `${side === "sell" ? `Sell ${howMuch} for ${tokenOut.symbol}` : `Buy ${frame.base.symbol} with ${howMuch}`} when ${trigger}`;
  const signing = isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm in your wallet";

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] sm:top-[8vh] sm:max-h-[84vh] sm:translate-y-0 sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{phase.at === "done" ? "Order saved" : "New order"}</DialogTitle>
          <DialogDescription>
            {phase.at === "done" ? `${sentence}. The tokens stay in your wallet until it fills.` : "Sell or buy at a price. The tokens stay in your wallet until it fills."}
          </DialogDescription>
        </DialogHeader>

        {phase.at === "done" ? (
          <div className="flex flex-col gap-2 rounded-md bg-up-soft p-4 text-sm">
            <p className="font-medium text-up">Watching from the next swap of {chain.name}&apos;s {pool.label} pool</p>
            <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal-ink hover:underline">
              <span className="font-mono">{shortHash(phase.hash)}</span> on {chain.name}&apos;s explorer
            </a>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>Chain</FieldLabel>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={String(chainId)}
                  onValueChange={(v) => {
                    if (!v) return;
                    const c = chainById(Number(v))!;
                    setChainId(c.id);
                    setPoolId([...c.pools, ...c.tryPools][0]!.id);
                  }}
                  className="w-full"
                >
                  {chainList.map((c) => (
                    <ToggleGroupItem key={c.id} value={String(c.id)} className="flex-1 gap-1.5 text-xs">
                      <NetworkLogo chain={c} size={12} /> {c.name.replace(" Sepolia", "")}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </Field>
              <Field>
                <FieldLabel>Pool</FieldLabel>
                <Select value={pool.id} onValueChange={setPoolId}>
                  <SelectTrigger className="w-full" aria-label="Pool">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {pools.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field>
              <FieldLabel>Order</FieldLabel>
              <ToggleGroup type="single" variant="outline" size="sm" value={side} onValueChange={(v) => v && setSide(v as typeof side)} className="w-full">
                <ToggleGroupItem value="sell" className="flex-1 text-xs" disabled={baseNative}>
                  Sell {frame.base.symbol}
                </ToggleGroupItem>
                <ToggleGroupItem value="buy" className="flex-1 text-xs">
                  Buy {frame.base.symbol}
                </ToggleGroupItem>
              </ToggleGroup>
              {baseNative && <FieldDescription>An order can buy native {frame.base.symbol} but not sell it: it draws what it sells through Permit2, which moves tokens like USDC only.</FieldDescription>}
            </Field>
            <Field>
              <FieldLabel>When {frame.base.symbol}</FieldLabel>
              <ToggleGroup type="single" variant="outline" size="sm" value={when} onValueChange={(v) => v && setWhen(v as typeof when)} className="w-full">
                <ToggleGroupItem value="falls" className="flex-1 text-xs">
                  falls to
                </ToggleGroupItem>
                <ToggleGroupItem value="rises" className="flex-1 text-xs">
                  rises to
                </ToggleGroupItem>
                <ToggleGroupItem value="either" className="flex-1 text-xs">
                  whichever first
                </ToggleGroupItem>
                <ToggleGroupItem value="trailing" className="flex-1 text-xs">
                  trailing
                </ToggleGroupItem>
              </ToggleGroup>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              {when === "trailing" ? (
                <Field data-invalid={!!levelError || undefined}>
                  <FieldLabel htmlFor="order-trail">{side === "sell" ? "Falls from its best by (%)" : "Rises from its low by (%)"}</FieldLabel>
                  <Input id="order-trail" inputMode="decimal" value={trailPct} onChange={(e) => setTrailPct(e.target.value)} className="num" aria-invalid={!!levelError || undefined} />
                  {levelError ? (
                    <FieldError>{levelError}</FieldError>
                  ) : (
                    <FieldDescription className="num">
                      {price ? `From ${fmtPrice(price)} now: ${side === "sell" ? "it sells at" : "it buys at"} ${fmtPrice(price * (side === "sell" ? 1 - trail / 100 : 1 + trail / 100))}, and the level follows the price` : "Reading the pool's price…"}
                    </FieldDescription>
                  )}
                </Field>
              ) : (
                <div className="flex flex-col gap-3">
                  <Field data-invalid={!!levelError || undefined}>
                    <FieldLabel htmlFor="order-level">{when === "either" ? "Falls to" : "Price"} ({frame.quote.symbol})</FieldLabel>
                    <Input id="order-level" inputMode="decimal" value={level} onChange={(e) => setLevel(e.target.value)} className="num" aria-invalid={!!levelError || undefined} />
                    {levelError || snapError ? (
                      <FieldError>{levelError ?? snapError}</FieldError>
                    ) : (
                      <FieldDescription className="num">
                        {price ? `${pct(((lvl - price) / price) * 100, true)} from ${fmtPrice(price)} now${firesAt ? ` · fires at ${fmtPrice(firesAt)}` : ""}` : "Reading the pool's price…"}
                      </FieldDescription>
                    )}
                  </Field>
                  {when === "either" && (
                    <Field data-invalid={!!level2Error || undefined}>
                      <FieldLabel htmlFor="order-level2">Rises to ({frame.quote.symbol})</FieldLabel>
                      <Input id="order-level2" inputMode="decimal" value={level2} onChange={(e) => setLevel2(e.target.value)} className="num" aria-invalid={!!level2Error || undefined} />
                      {level2Error ? (
                        <FieldError>{level2Error}</FieldError>
                      ) : (
                        <FieldDescription className="num">{price && lvl2 > 0 ? `${pct(((lvl2 - price) / price) * 100, true)} from now${firesAt2 ? ` · fires at ${fmtPrice(firesAt2)}` : ""}` : ""}</FieldDescription>
                      )}
                    </Field>
                  )}
                </div>
              )}
              <Field data-invalid={!!amountError || undefined}>
                <FieldLabel htmlFor="order-amount">
                  {side === "sell" ? "Sell" : "Spend"} ({tokenIn.symbol})
                </FieldLabel>
                <ToggleGroup type="single" variant="outline" size="sm" value={allOfIt ? "all" : "amount"} onValueChange={(v) => v && setAllOfIt(v === "all")} className="w-full">
                  <ToggleGroupItem value="amount" className="flex-1 text-xs">
                    An amount
                  </ToggleGroupItem>
                  <ToggleGroupItem value="all" className="flex-1 text-xs">
                    All of it
                  </ToggleGroupItem>
                </ToggleGroup>
                <div className={allOfIt ? "hidden" : "flex gap-2"}>
                  <Input id="order-amount" inputMode="decimal" value={amountStr} onChange={(e) => setAmountStr(e.target.value)} className="num" aria-invalid={!!amountError || undefined} />
                  <Button type="button" variant="outline" size="sm" className="h-9" disabled={!balance.data} onClick={() => balance.data != null && setAmountStr(formatUnits(balance.data, tokenIn.decimals))}>
                    Max
                  </Button>
                </div>
                {amountError && (amountStr || allOfIt) ? (
                  <FieldError>{amountError}</FieldError>
                ) : (
                  <FieldDescription className="num flex items-center gap-1">
                    <TokenLogo token={tokenIn} size={12} /> {balance.data != null ? `${fmtAmount(Number(formatUnits(balance.data, tokenIn.decimals)))} in your wallet${allOfIt ? " now; it sells what's there when it fires" : ""}` : "…"}
                  </FieldDescription>
                )}
              </Field>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-lg border p-4 text-sm">
              <dt className="text-ink-3">Order</dt>
              <dd><AmountText text={sentence} size={13} /></dd>
              <dt className="text-ink-3">Fills</dt>
              <dd>All at once, within 1% slippage; what can&apos;t fill comes back</dd>
              <dt className="self-center text-ink-3">Active for</dt>
              <dd>
                <ToggleGroup type="single" variant="outline" size="sm" value={String(days)} onValueChange={(v) => v && setDays(Number(v) as (typeof DAYS)[number])}>
                  {DAYS.map((d) => (
                    <ToggleGroupItem key={d} value={String(d)} className="text-xs">
                      {d} days
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <span className="mt-1 block text-xs text-ink-3">
                  It may pull {allOfIt ? `your ${tokenIn.symbol}` : "this amount"} for {days} days through Permit2{isTestWallet(connector) ? "; a test wallet's order renews weekly while you visit" : ", then it ends"}.
                </span>
              </dd>
              <dt className="text-ink-3">Gas</dt>
              <dd><AmountText text={topUp > 0n ? `Tops up your gas budget on ${chain.name} with ${units(topUp, 18, 3)} ETH` : `From your gas budget on ${chain.name}`} size={13} /></dd>
              <dt className="text-ink-3">Network fee</dt>
              <dd className="num"><AmountText text={saveFee.data != null ? `≈ ${units(saveFee.data, 18, 2)} ETH, from your wallet · ${MODE_NAME}` : `estimated when you sign · ${MODE_NAME}`} size={13} /></dd>
            </dl>
          </div>
        )}

        {phase.at === "error" && (
          <Alert variant="destructive">
            <AlertDescription>{phase.text}</AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          {phase.at === "done" ? (
            <Button onClick={onClose}>Done</Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={run} disabled={busy || !ready}>
                {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                {phase.at === "approving"
                  ? `Approving ${tokenIn.symbol} for Permit2…`
                  : phase.at === "signing"
                    ? signing
                    : phase.at === "saving"
                      ? "Saving…"
                      : phase.at === "confirming"
                        ? "Confirming…"
                        : phase.at === "error"
                          ? "Try again"
                          : "Save order"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
