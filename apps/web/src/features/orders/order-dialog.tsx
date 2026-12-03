"use client";
// A token order (J4): sell a token from your wallet for the pool's other token when the price reaches a level, a
// stop-loss or take-profit on a holding, or a buy on a dip. It's a rule like any other (action SWAP, no position):
// the Watcher fires it on the pool's swaps, and the Executor pulls the amount through Permit2 at that moment, so
// the tokens stay in your wallet until then. One Permit2 approval per token (once), one signature, one transaction.

import { useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { Loader2Icon } from "lucide-react";
import { useState } from "react";
import { type Address, type Hex, erc20Abi, formatUnits, parseEther, parseUnits } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { NetworkLogo, TokenLogo } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useBudgets, usePoolPrice } from "@/features/data/hooks";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { emptyPermits, pctToTicks, seedPrice, parsePrice, type RuleInputArg } from "@/features/position/add-rule/encode";
import { isTestWallet } from "@/features/try/way-in";
import { amount as fmtAmount, pct, price as fmtPrice, shortHash, units } from "@/lib/format";
import { approvePermit2, needsPermit2Approval, signPermit2Batch } from "@/lib/permit2";
import { frameFor, priceAt, tickCondition } from "@/lib/price";
import { ACTION, TRIGGER } from "@/lib/rules";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { chainById, chainList, explorerTx } from "@/modes/testnet";
import { TRY_RULE_TTL_S } from "@/modes/try";

const ZERO32 = `0x${"0".repeat(64)}` as Hex;
const ORDER_PERMIT_S = 30 * 86_400; // how long the Executor may pull the order's tokens (Permit2 expiry)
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

export function OrderDialog({ owner, onClose }: { owner: Address; onClose: () => void }) {
  const qc = useQueryClient();
  const { connector } = useAccount();
  const [chainId, setChainId] = useState<number>(chainList[0]!.id);
  const chain = chainById(chainId)!;
  const pools = [...chain.pools, ...chain.tryPools].filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i);
  const [poolId, setPoolId] = useState<string>(pools[0]!.id);
  const pool = pools.find((p) => p.id === poolId) ?? pools[0]!;
  const frame = frameFor(chain, pool.key.currency0, pool.key.currency1)!;
  const slot = usePoolPrice(chain.id, pool.id);
  const price = slot.data ? priceAt(frame, slot.data.tick) : null;
  const [side, setSide] = useState<"sell" | "buy">("sell");
  const [when, setWhen] = useState<"falls" | "rises">("falls");
  const [level, setLevel] = useState("");
  const [amountStr, setAmountStr] = useState("");
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const tokenIn = side === "sell" ? frame.base : frame.quote;
  const tokenOut = side === "sell" ? frame.quote : frame.base;

  // the level starts 3 % from the price in the direction chosen, once the pool's price is known
  const seedKey = `${pool.id}-${when}`;
  const [seededFor, setSeededFor] = useState("");
  if (price && seededFor !== seedKey) {
    setSeededFor(seedKey);
    setLevel(seedPrice(price * (when === "falls" ? 0.97 : 1.03)));
  }

  const balance = useReadContract({ address: tokenIn.address, abi: erc20Abi, functionName: "balanceOf", args: [owner], chainId: chain.id });
  const budgets = useBudgets(owner);
  const current = budgets.find((q) => q.data?.[0]?.chain.id === chain.id)?.data?.find((b) => b.current);
  const topUp = current && current.balance < SHORT_BUDGET ? TOP_UP : 0n;

  const lvl = parsePrice(level);
  let amt = 0n;
  try {
    amt = amountStr.trim() ? parseUnits(amountStr.trim(), tokenIn.decimals) : 0n;
  } catch {
    amt = -1n;
  }
  const levelError = !(lvl > 0) ? "Enter a price" : price && when === "falls" && lvl >= price ? "Below the price now, or it acts at once" : price && when === "rises" && lvl <= price ? "Above the price now, or it acts at once" : null;
  const amountError = amt < 0n ? "Not a number" : amt === 0n ? "Enter an amount" : balance.data != null && amt > balance.data ? `More than your ${fmtAmount(Number(formatUnits(balance.data, tokenIn.decimals)))} ${tokenIn.symbol}` : null;
  const fires = lvl > 0 ? tickCondition(frame, when, lvl, pool.key.tickSpacing) : null;
  const firesAt = fires ? priceAt(frame, fires.tick) : null;
  const busy = phase.at === "approving" || phase.at === "signing" || phase.at === "saving" || phase.at === "confirming";

  const run = async () => {
    if (!fires || levelError || amountError) return;
    try {
      await onChain(chain.id);
      if (await needsPermit2Approval(chain.id, owner, tokenIn.address, amt)) {
        setPhase({ at: "approving" });
        await approvePermit2(chain.id, tokenIn.address);
      }
      setPhase({ at: "signing" });
      const now = nowS();
      const { batch, batchSig } = await signPermit2Batch(chain.id, owner, chain.executor, [{ token: tokenIn.address, amount: amt }], now + ORDER_PERMIT_S);
      const input: RuleInputArg = {
        trigger: fires.trigger === "BELOW" ? TRIGGER.BELOW : TRIGGER.ABOVE,
        action: ACTION.SWAP,
        payout: 0,
        options: 0,
        slippageBps: 100,
        maxPerDay: 6,
        interval: 0,
        expiresAt: isTestWallet(connector) ? now + TRY_RULE_TTL_S : 0,
        below: fires.trigger === "BELOW" ? fires.tick : 0,
        above: fires.trigger === "ABOVE" ? fires.tick : 0,
        trail: 0,
        buffer: 0,
        maxDrift: pctToTicks(1),
        tokenId: 0n,
        triggerChainId: 0n,
        triggerPool: ZERO32,
        orderPool: pool.key,
        tokenIn: tokenIn.address,
        amount: 0n, // no per-fire cap: the whole order fills at once
        limit: amt,
        minFees: 0n,
        nextIndex: 0,
        destChainId: 0n,
        moveId: ZERO32,
        maxFeeBps: 0,
        targetBps: 0,
        driftBps: 0,
        wait: 0,
        maxGasPrice: 0n,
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

  const sentence = `${side === "sell" ? `Sell ${amountStr || "…"} ${tokenIn.symbol} for ${tokenOut.symbol}` : `Buy ${frame.base.symbol} with ${amountStr || "…"} ${tokenIn.symbol}`} when ${frame.base.symbol} ${when === "falls" ? "falls to" : "rises to"} ${firesAt ? fmtPrice(firesAt) : "…"} ${frame.quote.symbol}`;
  const signing = isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm in your wallet";

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{phase.at === "done" ? "Order saved" : "New order"}</DialogTitle>
          <DialogDescription>
            {phase.at === "done" ? `${sentence}. The tokens stay in your wallet until it fills.` : "Sell or buy at a price. The tokens stay in your wallet until it fills."}
          </DialogDescription>
        </DialogHeader>

        {phase.at === "done" ? (
          <div className="flex flex-col gap-2 rounded-md bg-up-soft p-4 text-sm">
            <p className="font-medium text-up">Watching from the next swap of {chain.name}&apos;s {pool.label} pool</p>
            <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal hover:underline">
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
                <ToggleGroupItem value="sell" className="flex-1 text-xs">
                  Sell {frame.base.symbol}
                </ToggleGroupItem>
                <ToggleGroupItem value="buy" className="flex-1 text-xs">
                  Buy {frame.base.symbol}
                </ToggleGroupItem>
              </ToggleGroup>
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
              </ToggleGroup>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!!levelError || undefined}>
                <FieldLabel htmlFor="order-level">Price ({frame.quote.symbol})</FieldLabel>
                <Input id="order-level" inputMode="decimal" value={level} onChange={(e) => setLevel(e.target.value)} className="num" aria-invalid={!!levelError || undefined} />
                {levelError ? (
                  <FieldError>{levelError}</FieldError>
                ) : (
                  <FieldDescription className="num">
                    {price ? `${pct(((lvl - price) / price) * 100, true)} from ${fmtPrice(price)} now${firesAt ? ` · fires at ${fmtPrice(firesAt)}` : ""}` : "Reading the pool's price…"}
                  </FieldDescription>
                )}
              </Field>
              <Field data-invalid={!!amountError || undefined}>
                <FieldLabel htmlFor="order-amount">
                  {side === "sell" ? "Sell" : "Spend"} ({tokenIn.symbol})
                </FieldLabel>
                <div className="flex gap-2">
                  <Input id="order-amount" inputMode="decimal" value={amountStr} onChange={(e) => setAmountStr(e.target.value)} className="num" aria-invalid={!!amountError || undefined} />
                  <Button type="button" variant="outline" size="sm" className="h-9" disabled={!balance.data} onClick={() => balance.data != null && setAmountStr(formatUnits(balance.data, tokenIn.decimals))}>
                    Max
                  </Button>
                </div>
                {amountError && amountStr ? (
                  <FieldError>{amountError}</FieldError>
                ) : (
                  <FieldDescription className="num flex items-center gap-1">
                    <TokenLogo token={tokenIn} size={12} /> {balance.data != null ? `${fmtAmount(Number(formatUnits(balance.data, tokenIn.decimals)))} in your wallet` : "…"}
                  </FieldDescription>
                )}
              </Field>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-lg border p-4 text-sm">
              <dt className="text-ink-3">Order</dt>
              <dd>{sentence}</dd>
              <dt className="text-ink-3">Fills</dt>
              <dd>All at once, within 1% slippage; what can&apos;t fill comes back</dd>
              <dt className="text-ink-3">Gas</dt>
              <dd>{topUp > 0n ? `Tops up your gas budget on ${chain.name} with ${units(topUp, 18, 3)} ETH` : `From your gas budget on ${chain.name}`}</dd>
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
                Back
              </Button>
              <Button onClick={run} disabled={busy || !!levelError || !!amountError || !fires}>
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
