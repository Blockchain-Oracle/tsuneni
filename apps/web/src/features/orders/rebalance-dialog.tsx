"use client";
// Rebalance: keep a wallet's two tokens at a target split by value (e.g. half USDC, half WETH). A rule like any other
// (trigger SCHEDULE, action REBALANCE, no position): the Watcher checks it on the pool's swaps and on Reactive's slow
// cron, at most once per interval, and the Executor reads the wallet at the pool's price. Inside the drift band it
// skips; outside, it sells the excess side through Permit2, within that token's cap. The tokens stay in the wallet.

import { useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { Loader2Icon } from "lucide-react";
import { useState } from "react";
import { type Abi, type Address, type Hex, erc20Abi, formatUnits, parseEther, parseUnits } from "viem";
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
import { emptyPermits, GEN5_OFF, pctToTicks, type RuleInputArg } from "@/features/position/add-rule/encode";
import { isTestWallet } from "@/features/try/way-in";
import { amount as fmtAmount, shortHash, units } from "@/lib/format";
import { approvePermit2, needsPermit2Approval, signPermit2Batch } from "@/lib/permit2";
import { frameFor, priceAt } from "@/lib/price";
import { ACTION, TRIGGER } from "@/lib/rules";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { chainById, chainList, explorerTx, MODE_NAME } from "@/modes/testnet";
import { TRY_RULE_TTL_S } from "@/modes/try";

const ZERO32 = `0x${"0".repeat(64)}` as Hex;
const DAYS = [7, 30, 90] as const;
/** How often it may act: it's checked on the pool's swaps and on Reactive's ~3 h cron, at most once per interval. */
const EVERY = [
  { s: 3_600, label: "1 h" },
  { s: 21_600, label: "6 h" },
  { s: 86_400, label: "1 day" },
] as const;
const SHORT_BUDGET = parseEther("0.0001");
const TOP_UP = parseEther("0.0003");
const nowS = () => Math.floor(Date.now() / 1000);

type Phase = { at: "idle" } | { at: "approving"; symbol: string } | { at: "signing" } | { at: "saving" } | { at: "confirming"; hash: Hex } | { at: "done"; hash: Hex } | { at: "error"; text: string };

function words(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  if (/reject|denied|declined/i.test(m)) return "You declined in your wallet. Nothing was saved.";
  return m.split("\n")[0]!.slice(0, 200);
}

const parse = (s: string, decimals: number) => {
  try {
    return s.trim() ? parseUnits(s.trim().replace(/,/g, ""), decimals) : 0n;
  } catch {
    return -1n;
  }
};

export function RebalanceDialog({ owner, onClose }: { owner: Address; onClose: () => void }) {
  const qc = useQueryClient();
  const { connector } = useAccount();
  const [chainId, setChainId] = useState<number>(chainList[0]!.id);
  const chain = chainById(chainId)!;
  // two ERC-20s only (the contract reads balanceOf): pools with native ETH can't be a wallet's pair here
  const pools = [...chain.pools, ...chain.tryPools].filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i && !/^0x0{40}$/i.test(p.key.currency0));
  const [poolId, setPoolId] = useState<string>(pools[0]?.id ?? "");
  const pool = pools.find((p) => p.id === poolId) ?? pools[0];
  const frame = pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
  const slot = usePoolPrice(chain.id, pool?.id);
  const price = frame && slot.data ? priceAt(frame, slot.data.tick) : null;
  const [quotePct, setQuotePct] = useState("50");
  const [driftPct, setDriftPct] = useState("5");
  const [every, setEvery] = useState<(typeof EVERY)[number]["s"]>(21_600);
  const [days, setDays] = useState<(typeof DAYS)[number]>(30);
  const [capBaseStr, setCapBaseStr] = useState("");
  const [capQuoteStr, setCapQuoteStr] = useState("");
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const base = frame?.base;
  const quote = frame?.quote;

  const baseBal = useReadContract({ address: base?.address, abi: erc20Abi, functionName: "balanceOf", args: [owner], chainId: chain.id, query: { enabled: !!base } });
  const quoteBal = useReadContract({ address: quote?.address, abi: erc20Abi, functionName: "balanceOf", args: [owner], chainId: chain.id, query: { enabled: !!quote } });
  // the caps start at what the wallet holds now (it can never sell more than that anyway)
  const [seeded, setSeeded] = useState("");
  const seedKey = `${pool?.id}-${baseBal.data}-${quoteBal.data}`;
  if (base && quote && baseBal.data != null && quoteBal.data != null && seeded !== seedKey) {
    setSeeded(seedKey);
    setCapBaseStr(formatUnits(baseBal.data, base.decimals));
    setCapQuoteStr(formatUnits(quoteBal.data, quote.decimals));
  }

  const budgets = useBudgets(owner);
  const current = budgets.find((q) => q.data?.[0]?.chain.id === chain.id)?.data?.find((b) => b.current);
  // a top-up first repays what's owed (the Executor's _credit), so it carries that too; and Save waits for the read,
  // so a pending one never reads as "no top-up needed"
  const topUp = current && current.balance < SHORT_BUDGET ? TOP_UP + current.owed : 0n;

  const target = Number(quotePct);
  const drift = Number(driftPct);
  const capBase = base ? parse(capBaseStr, base.decimals) : 0n;
  const capQuote = quote ? parse(capQuoteStr, quote.decimals) : 0n;
  const targetError = !(target >= 0 && target <= 100) ? "Between 0% and 100%" : null;
  const driftError = !(drift >= 0.5 && drift <= 50) ? "Between 0.5% and 50%" : null;
  const capError = capBase < 0n || capQuote < 0n ? "Not a number" : capBase === 0n && capQuote === 0n ? "Allow at least one of them" : null;

  // the wallet now, valued in the quote token at the pool's price
  const baseVal = base && baseBal.data != null && price != null ? Number(formatUnits(baseBal.data, base.decimals)) * price : null;
  const quoteVal = quote && quoteBal.data != null ? Number(formatUnits(quoteBal.data, quote.decimals)) : null;
  const total = baseVal != null && quoteVal != null ? baseVal + quoteVal : null;
  const nowPct = total ? (quoteVal! / total) * 100 : null;
  const off = nowPct != null && !targetError ? nowPct - target : null;
  const wouldAct = off != null && !driftError && Math.abs(off) > drift;
  const plan =
    total == null || nowPct == null
      ? "Reading your wallet and the pool's price…"
      : total === 0
        ? `Nothing in your wallet yet: it acts once ${base!.symbol} or ${quote!.symbol} arrives`
        : !wouldAct
          ? `Now ${nowPct.toFixed(1)}% in ${quote!.symbol}: inside the band, nothing to do yet`
          : off! > 0
            ? `Now ${nowPct.toFixed(1)}% in ${quote!.symbol}: it would buy ≈ ${fmtAmount(((off! / 100) * total) / price!)} ${base!.symbol} with ≈ ${fmtAmount((off! / 100) * total)} ${quote!.symbol}`
            : `Now ${nowPct.toFixed(1)}% in ${quote!.symbol}: it would sell ≈ ${fmtAmount(((-off! / 100) * total) / price!)} ${base!.symbol} for ${quote!.symbol}`;

  const ready = !!pool && !!frame && !targetError && !driftError && !capError && !!current;
  // the contract's target is currency0's share by value: the quote token's when it's currency0 (frame.inverted)
  const targetBps = Math.round((frame?.inverted ? target : 100 - target) * 100);
  const capOf = (currency: string) => (base && currency.toLowerCase() === base.address.toLowerCase() ? capBase : capQuote);
  const input = (expiresAt: number): RuleInputArg | null =>
    ready && pool
      ? {
          trigger: TRIGGER.SCHEDULE,
          action: ACTION.REBALANCE,
          payout: 0,
          options: 0,
          slippageBps: 100,
          maxPerDay: 6,
          interval: every,
          expiresAt,
          below: 0,
          above: 0,
          trail: 0,
          buffer: 0,
          maxDrift: pctToTicks(1),
          tokenId: 0n,
          triggerChainId: 0n,
          triggerPool: ZERO32,
          orderPool: pool.key,
          tokenIn: "0x0000000000000000000000000000000000000000",
          // the caps: currency0's in `amount`, currency1's in `limit` (0 means no cap, so a cap of 0 is sent as 1 wei)
          amount: capOf(pool.key.currency0) || 1n,
          limit: capOf(pool.key.currency1) || 1n,
          minFees: 0n,
          nextIndex: 0,
          destChainId: 0n,
          moveId: ZERO32,
          maxFeeBps: 0,
          targetBps,
          driftBps: Math.round(drift * 100),
          wait: 0,
          maxGasPrice: 0n,
          ...GEN5_OFF,
        }
      : null;
  const feeInput = input(0);
  const saveFee = useNetworkFee(feeInput ? { address: chain.executor, abi: executorAbi as Abi, functionName: "createRules", args: [[feeInput], emptyPermits], value: topUp, chainId: chain.id } : null, owner);
  const busy = phase.at === "approving" || phase.at === "signing" || phase.at === "saving" || phase.at === "confirming";

  const run = async () => {
    if (!ready || !base || !quote) return;
    try {
      await onChain(chain.id);
      // each token it may sell needs its one-time approval to Permit2
      for (const [t, cap] of [
        [base, capBase],
        [quote, capQuote],
      ] as const) {
        if (cap > 0n && (await needsPermit2Approval(chain.id, owner, t.address, cap, chain.executor))) {
          setPhase({ at: "approving", symbol: t.symbol });
          await approvePermit2(chain.id, t.address);
        }
      }
      setPhase({ at: "signing" });
      const until = nowS() + days * 86_400;
      const tokens = [
        ...(capBase > 0n ? [{ token: base.address, amount: capBase }] : []),
        ...(capQuote > 0n ? [{ token: quote.address, amount: capQuote }] : []),
      ];
      const { batch, batchSig } = await signPermit2Batch(chain.id, owner, chain.executor, tokens, until);
      // a test wallet's rules renew weekly on each visit; your own wallet's rule ends with its allowance
      const rule = input(isTestWallet(connector) ? nowS() + TRY_RULE_TTL_S : until)!;
      setPhase({ at: "saving" });
      const call = { address: chain.executor, abi: executorAbi, functionName: "createRules", args: [[rule], { ...emptyPermits, batch, batchSig }], value: topUp, chainId: chain.id } as const;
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

  const sentence =
    base && quote ? `Keep ${target}% of your ${base.symbol}/${quote.symbol} in ${quote.symbol}, ±${drift}%, checked at most every ${EVERY.find((e) => e.s === every)!.label}` : "";
  const signing = isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm in your wallet";

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="top-[4vh] max-h-[92vh] translate-y-0 overflow-y-auto sm:top-[8vh] sm:max-h-[84vh] sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{phase.at === "done" ? "Rebalance saved" : "Rebalance"}</DialogTitle>
          <DialogDescription>
            {phase.at === "done" ? `${sentence}. The tokens stay in your wallet.` : "Keep two tokens at a split by value. It trades only the excess, and the tokens stay in your wallet."}
          </DialogDescription>
        </DialogHeader>

        {phase.at === "done" ? (
          <div className="flex flex-col gap-2 rounded-md bg-up-soft p-4 text-sm">
            <p className="font-medium text-up">Checked from the next swap of {chain.name}&apos;s {pool?.label} pool</p>
            <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal hover:underline">
              <span className="font-mono">{shortHash(phase.hash)}</span> on {chain.name}&apos;s explorer
            </a>
          </div>
        ) : !pool || !frame || !base || !quote ? (
          <p className="text-sm text-ink-2">No pool of two tokens to rebalance on {chain.name} yet.</p>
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
                    setPoolId([...c.pools, ...c.tryPools][0]?.id ?? "");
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
                <FieldLabel>Pool (its price values the split)</FieldLabel>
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
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!!targetError || undefined}>
                <FieldLabel htmlFor="rb-target">Keep in {quote.symbol} (%)</FieldLabel>
                <Input id="rb-target" inputMode="decimal" value={quotePct} onChange={(e) => setQuotePct(e.target.value)} className="num" aria-invalid={!!targetError || undefined} />
                {targetError ? <FieldError>{targetError}</FieldError> : <FieldDescription>The rest in {base.symbol}, by value at the pool&apos;s price</FieldDescription>}
              </Field>
              <Field data-invalid={!!driftError || undefined}>
                <FieldLabel htmlFor="rb-drift">Act when off by more than (%)</FieldLabel>
                <Input id="rb-drift" inputMode="decimal" value={driftPct} onChange={(e) => setDriftPct(e.target.value)} className="num" aria-invalid={!!driftError || undefined} />
                {driftError ? <FieldError>{driftError}</FieldError> : <FieldDescription>Inside the band it waits; small drifts never trade</FieldDescription>}
              </Field>
            </div>
            <Field>
              <FieldLabel>Check at most every</FieldLabel>
              <ToggleGroup type="single" variant="outline" size="sm" value={String(every)} onValueChange={(v) => v && setEvery(Number(v) as typeof every)} className="w-full">
                {EVERY.map((e) => (
                  <ToggleGroupItem key={e.s} value={String(e.s)} className="flex-1 text-xs">
                    {e.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <FieldDescription>Checked on the pool&apos;s swaps and on Reactive&apos;s ~3 h tick, at most this often</FieldDescription>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              {(
                [
                  [base, capBaseStr, setCapBaseStr, baseBal.data, "rb-cap-base"],
                  [quote, capQuoteStr, setCapQuoteStr, quoteBal.data, "rb-cap-quote"],
                ] as const
              ).map(([t, value, set, bal, id]) => (
                <Field key={id} data-invalid={!!capError || undefined}>
                  <FieldLabel htmlFor={id}>It may sell up to ({t.symbol})</FieldLabel>
                  <Input id={id} inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} className="num" aria-invalid={!!capError || undefined} />
                  <FieldDescription className="num flex items-center gap-1">
                    <TokenLogo token={t} size={12} /> {bal != null ? `${fmtAmount(Number(formatUnits(bal, t.decimals)))} in your wallet` : "…"}
                  </FieldDescription>
                </Field>
              ))}
            </div>
            {capError && <p className="-mt-2 text-sm text-down">{capError}</p>}
            {/* a zero cap: it can buy that token but never sell it back, so the balance can only move one way */}
            {!capError && base && quote && (capBase === 0n || capQuote === 0n) && (
              <p className="-mt-2 text-sm text-ink-2">
                One way only: with no cap on {capBase === 0n ? base.symbol : quote.symbol}, it can buy {capBase === 0n ? base.symbol : quote.symbol} but never sell it back. Set a cap on both to keep the split in either direction.
              </p>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-lg border p-4 text-sm">
              <dt className="text-ink-3">Rule</dt>
              <dd>{sentence}</dd>
              <dt className="text-ink-3">Today</dt>
              <dd className="num"><AmountText text={plan} size={12} /></dd>
              <dt className="text-ink-3">Trades</dt>
              <dd>Only the excess, within 1% slippage, through Permit2 up to the amounts above</dd>
              <dt className="self-center text-ink-3">Active for</dt>
              <dd>
                <ToggleGroup type="single" variant="outline" size="sm" value={String(days)} onValueChange={(v) => v && setDays(Number(v) as (typeof DAYS)[number])}>
                  {DAYS.map((d) => (
                    <ToggleGroupItem key={d} value={String(d)} className="text-xs">
                      {d} days
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <span className="mt-1 block text-xs text-ink-3">{isTestWallet(connector) ? "A test wallet's rule renews weekly while you visit." : `Its Permit2 limits and the rule end after ${days} days.`}</span>
              </dd>
              <dt className="text-ink-3">Gas</dt>
              <dd><AmountText text={topUp > 0n ? `Tops up your gas budget on ${chain.name} with ${units(topUp, 18, 3)} ETH` : `From your gas budget on ${chain.name}; each check that's due is a callback, acted or not`} size={13} /></dd>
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
                  ? `Approving ${phase.symbol} for Permit2…`
                  : phase.at === "signing"
                    ? signing
                    : phase.at === "saving"
                      ? "Saving…"
                      : phase.at === "confirming"
                        ? "Confirming…"
                        : phase.at === "error"
                          ? "Try again"
                          : "Save rebalance"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
