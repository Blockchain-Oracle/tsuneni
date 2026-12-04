"use client";
// Add to a position, or take part of it out (Manage → Add liquidity · Remove part; the position flow).
// Both go straight to Uniswap's PositionManager from the wallet that owns the position: Remove is DECREASE_LIQUIDITY
// with minimum outs, then TAKE_PAIR to the wallet; Add is a Permit2 batch and INCREASE_LIQUIDITY with maximum ins in
// one multicall, then CLOSE_CURRENCY for each token (an increase also collects the position's fees into the same
// delta, so a token can end up owed to you rather than by you). Rules on the position keep running throughout.

import { useQueryClient } from "@tanstack/react-query";
import { amountsForLiquidity } from "@tsuneni/shared";
import { Loader2Icon } from "lucide-react";
import { useState } from "react";
import { type Abi, type Address, type Hex, encodeAbiParameters, encodeFunctionData, erc20Abi, formatUnits, maxUint256, parseAbi, parseEventLogs, parseUnits } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { TokenPair, AmountText } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { isTestWallet } from "@/features/try/way-in";
import type { LivePosition } from "@/lib/chain";
import { amount as fmtAmount, shortHash } from "@/lib/format";
import { sendApprovals } from "@/lib/batch";
import { PERMIT2, needsPermit2Approval, signPermit2Batch } from "@/lib/permit2";
import type { PriceFrame } from "@/lib/price";
import { onChain, wagmiConfig } from "@/lib/wagmi";
import { type ChainId, explorerTx } from "@/modes/testnet";

const posmAbi = parseAbi([
  "function modifyLiquidities(bytes unlockData, uint256 deadline) payable",
  "function multicall(bytes[] data) payable returns (bytes[] results)",
  "function permitBatch(address owner, ((address token, uint160 amount, uint48 expiration, uint48 nonce)[] details, address spender, uint256 sigDeadline) _permitBatch, bytes signature) payable returns (bytes err)",
]);
const erc20TransferAbi = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 value)"]);
const INCREASE_LIQUIDITY = 0x00;
const DECREASE_LIQUIDITY = 0x01;
const TAKE_PAIR = 0x11;
const CLOSE_CURRENCY = 0x12;
const SLIPPAGE_BPS = 100n; // 1 %
const nowS = () => Math.floor(Date.now() / 1000);
const PRESETS = [25, 50, 75, 100] as const;

const hex2 = (n: number) => n.toString(16).padStart(2, "0");

/** Remove `liquidity` with minimum outs, then take both tokens to `to`. */
function decreaseData(live: LivePosition, liquidity: bigint, min0: bigint, min1: bigint, to: Address): Hex {
  const actions = `0x${hex2(DECREASE_LIQUIDITY)}${hex2(TAKE_PAIR)}` as Hex;
  const params = [
    encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [live.tokenId, liquidity, min0, min1, "0x"]),
    encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [live.poolKey.currency0, live.poolKey.currency1, to]),
  ];
  return encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [actions, params]);
}

/** Add `liquidity` paying at most max0/max1, then close each currency (pay what's owed, take what's left over). */
function increaseData(live: LivePosition, liquidity: bigint, max0: bigint, max1: bigint): Hex {
  const actions = `0x${hex2(INCREASE_LIQUIDITY)}${hex2(CLOSE_CURRENCY)}${hex2(CLOSE_CURRENCY)}` as Hex;
  const params = [
    encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [live.tokenId, liquidity, max0, max1, "0x"]),
    encodeAbiParameters([{ type: "address" }], [live.poolKey.currency0]),
    encodeAbiParameters([{ type: "address" }], [live.poolKey.currency1]),
  ];
  return encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [actions, params]);
}

type Phase = { at: "idle" } | { at: "approving" } | { at: "signing" } | { at: "confirming"; hash: Hex } | { at: "done"; hash: Hex; moved: { token: Address; out: bigint; back: bigint }[] } | { at: "error"; text: string };

function words(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  if (/reject|denied|declined/i.test(m)) return "You declined in your wallet. Nothing changed.";
  if (/PriceSlippageCheckFailed|MaximumAmountExceeded|MinimumAmountInsufficient/i.test(m)) return "The price moved more than 1% while you were signing. Nothing changed; try again.";
  return m.split("\n")[0]!.slice(0, 200);
}

export function LiquidityDialog({ kind, live, frame, onClose }: { kind: "add" | "remove"; live: LivePosition; frame: PriceFrame; onClose: () => void }) {
  const qc = useQueryClient();
  const { address, connector } = useAccount();
  const chainId = live.chain.id as ChainId;
  const [pct, setPct] = useState<number>(50);
  const [amountStr, setAmountStr] = useState("");
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const baseIs0 = live.poolKey.currency0.toLowerCase() === frame.base.address.toLowerCase();
  const tokenOf = (addr: string) => (addr.toLowerCase() === frame.base.address.toLowerCase() ? frame.base : frame.quote);

  // what one unit of liquidity holds in each token at today's price, to size an add (or a removal) in token terms
  const unit = 10n ** 15n;
  const ref = amountsForLiquidity(live.tick, live.sqrtPriceX96, live.tickLower, live.tickUpper, unit);
  const [refBase, refQuote] = baseIs0 ? [ref.amount0, ref.amount1] : [ref.amount1, ref.amount0];
  // the token you type for an add: the base while the range holds any, else the quote (a range wholly below/above)
  const typedToken = refBase > 0n ? frame.base : frame.quote;
  const balance = useReadContract({ address: typedToken.address, abi: erc20Abi, functionName: "balanceOf", args: address ? [address] : undefined, chainId, query: { enabled: kind === "add" && !!address } });
  const otherToken = typedToken === frame.base ? frame.quote : frame.base;
  const otherBalance = useReadContract({ address: otherToken.address, abi: erc20Abi, functionName: "balanceOf", args: address ? [address] : undefined, chainId, query: { enabled: kind === "add" && !!address } });

  let typed = 0n;
  let parseError: string | null = null;
  try {
    typed = amountStr.trim() ? parseUnits(amountStr.trim().replace(/,/g, ""), typedToken.decimals) : 0n;
  } catch {
    parseError = "Not a number";
  }
  // add: the liquidity the typed amount buys, and the amounts it takes (each at most 1 % more, the slippage)
  const refTyped = typedToken === frame.base ? refBase : refQuote;
  const addL = kind === "add" && refTyped > 0n ? (typed * unit) / refTyped : 0n;
  const need = amountsForLiquidity(live.tick, live.sqrtPriceX96, live.tickLower, live.tickUpper, addL);
  const max0 = (need.amount0 * (10_000n + SLIPPAGE_BPS)) / 10_000n + 1n;
  const max1 = (need.amount1 * (10_000n + SLIPPAGE_BPS)) / 10_000n + 1n;
  // remove: that share of the liquidity, and the least it must return (1 % under today's amounts)
  const removeL = (live.liquidity * BigInt(pct)) / 100n;
  const out = amountsForLiquidity(live.tick, live.sqrtPriceX96, live.tickLower, live.tickUpper, removeL);
  const min0 = (out.amount0 * (10_000n - SLIPPAGE_BPS)) / 10_000n;
  const min1 = (out.amount1 * (10_000n - SLIPPAGE_BPS)) / 10_000n;

  const fmtT = (raw: bigint, token: { decimals: number; symbol: string }) => `${fmtAmount(Number(formatUnits(raw, token.decimals)))} ${token.symbol}`;
  const t0 = tokenOf(live.poolKey.currency0);
  const t1 = tokenOf(live.poolKey.currency1);
  const needOther = typedToken === frame.base ? (baseIs0 ? need.amount1 : need.amount0) : baseIs0 ? need.amount0 : need.amount1;
  const problem =
    kind === "add"
      ? parseError ??
        (typed > 0n && balance.data != null && typed > balance.data
          ? `More ${typedToken.symbol} than your wallet has`
          : typed > 0n && otherBalance.data != null && needOther > otherBalance.data
            ? `It also takes ${fmtT(needOther, otherToken)}; you have ${fmtT(otherBalance.data, otherToken)}`
            : null)
      : live.liquidity === 0n
        ? "This position is empty"
        : null;
  const ready = !!address && !problem && (kind === "add" ? addL > 0n : removeL > 0n);
  const busy = phase.at === "approving" || phase.at === "signing" || phase.at === "confirming";

  const run = async () => {
    if (!address || !ready) return;
    try {
      await onChain(chainId);
      const deadline = BigInt(nowS() + 20 * 60);
      let hash: Hex;
      if (kind === "remove") {
        setPhase({ at: "signing" });
        hash = await writeContract(wagmiConfig, { address: live.chain.positionManager, abi: posmAbi, functionName: "modifyLiquidities", args: [decreaseData(live, removeL, min0, min1, address), deadline], chainId });
      } else {
        const tokens = [
          { token: live.poolKey.currency0, amount: max0 },
          { token: live.poolKey.currency1, amount: max1 },
        ].filter((t) => t.amount > 1n);
        // each token approved to Permit2 once: one prompt for a wallet that batches, else one each
        const short = [];
        for (const t of tokens) if (await needsPermit2Approval(chainId, address, t.token, t.amount, live.chain.positionManager)) short.push(t);
        if (short.length) {
          setPhase({ at: "approving" });
          await sendApprovals(
            chainId,
            short.map((t) => ({ address: t.token, abi: erc20Abi as Abi, functionName: "approve", args: [PERMIT2, maxUint256] })),
          );
        }
        setPhase({ at: "signing" });
        // the PositionManager pulls through Permit2: the batch permit and the add in one multicall
        const { batch, batchSig } = await signPermit2Batch(chainId, address, live.chain.positionManager, tokens, nowS() + 3600);
        const calls = [
          encodeFunctionData({ abi: posmAbi, functionName: "permitBatch", args: [address, batch, batchSig] }),
          encodeFunctionData({ abi: posmAbi, functionName: "modifyLiquidities", args: [increaseData(live, addL, max0, max1), deadline] }),
        ];
        hash = await writeContract(wagmiConfig, { address: live.chain.positionManager, abi: posmAbi, functionName: "multicall", args: [calls], chainId });
      }
      setPhase({ at: "confirming", hash });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId });
      if (receipt.status !== "success") throw new Error("The transaction reverted on-chain. Nothing changed.");
      const pair = [live.poolKey.currency0, live.poolKey.currency1].map((t) => t.toLowerCase());
      const me = address.toLowerCase();
      const logs = parseEventLogs({ abi: erc20TransferAbi, logs: receipt.logs.filter((l) => pair.includes(l.address.toLowerCase())), eventName: "Transfer", strict: false });
      const moved = pair.map((token) => {
        const mine = logs.filter((l) => l.address.toLowerCase() === token);
        return {
          token: token as Address,
          out: mine.filter((l) => l.args.from?.toLowerCase() === me).reduce((x, l) => x + (l.args.value ?? 0n), 0n),
          back: mine.filter((l) => l.args.to?.toLowerCase() === me).reduce((x, l) => x + (l.args.value ?? 0n), 0n),
        };
      });
      await refreshWhenIndexed(qc, chainId, receipt.blockNumber, [["position-live"], ["position-index"], ["account"], ["wallet", chainId]]);
      setPhase({ at: "done", hash, moved });
    } catch (e) {
      setPhase({ at: "error", text: words(e) });
    }
  };

  const title = kind === "add" ? "Add liquidity" : "Remove part";
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>{phase.at === "done" ? (kind === "add" ? "Added" : "Removed") : title}</DialogTitle>
          <DialogDescription className="flex items-center gap-1.5">
            <TokenPair base={frame.base} quote={frame.quote} chain={live.chain} size={16} /> #{live.tokenId.toString()} · {live.chain.name} · its rules keep running
          </DialogDescription>
        </DialogHeader>

        {phase.at === "done" ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 rounded-lg bg-up-soft p-4 text-sm">
            {phase.moved.some((m) => m.out > 0n) && (
              <>
                <dt className="text-ink-3">Put in</dt>
                <dd className="num">
                  <AmountText
                    text={phase.moved
                      .filter((m) => m.out > m.back)
                      .map((m) => fmtT(m.out - m.back, tokenOf(m.token)))
                      .join(" + ")}
                  />
                </dd>
              </>
            )}
            {phase.moved.some((m) => m.back > (kind === "add" ? m.out : 0n)) && (
              <>
                <dt className="text-ink-3">{kind === "add" ? "Came back" : "To your wallet"}</dt>
                <dd className="num">
                  <AmountText
                    text={phase.moved
                      .filter((m) => m.back > 0n && (kind === "remove" || m.back > m.out))
                      .map((m) => fmtT(kind === "add" ? m.back - m.out : m.back, tokenOf(m.token)))
                      .join(" + ")}
                  />
                  {kind === "remove" && <span className="block text-xs text-ink-3">including its uncollected fees</span>}
                </dd>
              </>
            )}
            <dt className="text-ink-3">Transaction</dt>
            <dd>
              <a href={explorerTx(chainId, phase.hash)} target="_blank" rel="noreferrer" className="font-mono text-xs text-signal-ink hover:underline">
                {shortHash(phase.hash)}
              </a>
            </dd>
          </dl>
        ) : kind === "remove" ? (
          <div className="flex flex-col gap-4">
            <Field>
              <FieldLabel>How much</FieldLabel>
              <ToggleGroup type="single" variant="outline" value={String(pct)} onValueChange={(x) => x && setPct(Number(x))} className="w-full" disabled={busy}>
                {PRESETS.map((p) => (
                  <ToggleGroupItem key={p} value={String(p)} className="flex-1 text-xs">
                    {p}%
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <FieldDescription>
                {pct === 100 ? "All of it, keeping the position (empty) and its rules. To end it and stop its rules, Close the position instead." : "The rest stays in the position, in range as it is, with its rules."}
              </FieldDescription>
            </Field>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 rounded-lg border p-4 text-sm">
              <dt className="text-ink-3">You get</dt>
              <dd className="num">
                ≈ <AmountText text={[out.amount0 > 0n && fmtT(out.amount0, t0), out.amount1 > 0n && fmtT(out.amount1, t1)].filter(Boolean).join(" + ") || "—"} />
                <span className="block text-xs text-ink-3">plus its uncollected fees · at least <AmountText text={[min0 > 0n && fmtT(min0, t0), min1 > 0n && fmtT(min1, t1)].filter(Boolean).join(" + ")} size={11} /> (1% slippage)</span>
              </dd>
              <dt className="text-ink-3">Goes to</dt>
              <dd>Your wallet, in one transaction to Uniswap&apos;s PositionManager</dd>
            </dl>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Field data-invalid={!!problem && typed > 0n ? true : undefined}>
              <FieldLabel htmlFor="add-amount">Add ({typedToken.symbol})</FieldLabel>
              <div className="flex gap-2">
                <Input id="add-amount" inputMode="decimal" placeholder="0.0" value={amountStr} onChange={(e) => setAmountStr(e.target.value)} className="num" disabled={busy} />
                <Button type="button" variant="outline" size="sm" className="h-9" disabled={busy || balance.data == null} onClick={() => balance.data != null && setAmountStr(formatUnits(balance.data, typedToken.decimals))}>
                  Max
                </Button>
              </div>
              {problem && typed > 0n ? (
                <FieldError>{problem}</FieldError>
              ) : (
                <FieldDescription className="num">
                  <AmountText
                    text={`${balance.data != null ? `${fmtT(balance.data, typedToken)} in your wallet` : ""}${typed > 0n && needOther > 0n ? ` · with ${fmtT(needOther, otherToken)}, the range's ratio at today's price` : ""}`}
                  />
                </FieldDescription>
              )}
            </Field>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 rounded-lg border p-4 text-sm">
              <dt className="text-ink-3">Takes</dt>
              <dd className="num">
                {addL > 0n ? <AmountText text={[need.amount0 > 0n && fmtT(need.amount0, t0), need.amount1 > 0n && fmtT(need.amount1, t1)].filter(Boolean).join(" + ")} /> : "—"}
                <span className="block text-xs text-ink-3">at most 1% more if the price moves while you sign; the position&apos;s uncollected fees go in with it</span>
              </dd>
              <dt className="text-ink-3">Steps</dt>
              <dd>Approve the tokens for Permit2 if needed (once per token), a signature, then one transaction</dd>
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
              <Button variant="ghost" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={run} disabled={!ready || busy} variant={kind === "remove" ? "outline" : "default"}>
                {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                {phase.at === "approving"
                  ? "Approving for Permit2…"
                  : phase.at === "signing"
                    ? isTestWallet(connector)
                      ? "Signing with your test wallet…"
                      : "Confirm in your wallet"
                    : phase.at === "confirming"
                      ? "Confirming…"
                      : phase.at === "error"
                        ? "Try again"
                        : kind === "add"
                          ? "Add"
                          : `Remove ${pct}%`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
