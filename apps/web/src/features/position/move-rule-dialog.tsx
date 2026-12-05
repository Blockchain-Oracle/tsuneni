"use client";
// A Move rule (the track's "liquidity that moves to wherever it's needed"): when the price reaches a level, the
// position moves to another pool, on this chain or on the other one through Across. Same chain: one call saves the
// rule; when it fires, the Executor burns, rebalances and mints in the target pool, and the position's rules follow.
// The other chain: first the arrival is registered there (where it opens, and a Follow the price rule that waits for
// it, which also has the Watcher watch that pool), then the rule is saved here. When it fires, the Executor burns,
// swaps everything into the route's token and deposits on Across with you as the depositor (a refund comes to you);
// the other Executor opens the position on arrival. Any mismatch on arrival sends the tokens to your wallet.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { CheckIcon, InfoIcon, Loader2Icon } from "lucide-react";
import { useState } from "react";
import { type Address, type Hex, parseEther, toHex, zeroAddress } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { NetworkLogo, Unit } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useBudgets } from "@/features/data/hooks";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { draftFrom, emptyPermits, encode, GEN5_OFF, parsePrice, pctToTicks, type RuleInputArg, seedPrice } from "@/features/position/add-rule/encode";
import { isTestWallet, useWayIn } from "@/features/try/way-in";
import { type LivePosition, positionManagerAbi } from "@/lib/chain";
import { amount as fmtAmount, pct, price as fmtPrice, shortHash, toNumber, units } from "@/lib/format";
import { type PriceFrame, frameFor, priceAt, tickCondition } from "@/lib/price";
import { ACTION, describe, OPT, refusal, stateOf, TRIGGER, watchesElsewhere } from "@/lib/rules";
import { indexer, type PoolStats, type RuleRow } from "@/lib/indexer";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { chainList, explorerTx, pairedChain } from "@/modes/testnet";
import { TRY_RULE_TTL_S } from "@/modes/try";

const ZERO32 = `0x${"0".repeat(64)}` as Hex;
const FEES = [50, 100, 200]; // bps: Across's fee cap for the move (the contract allows at most 3 %)
const SHORT_BUDGET = parseEther("0.0001");
const TOP_UP = parseEther("0.0003");
const nowS = () => Math.floor(Date.now() / 1000);
const randomId = () => toHex(crypto.getRandomValues(new Uint8Array(32)));

type Step = "allow" | "register" | "save";
/** One lifetime for a Move: the rule here and its arrival there end together (an arrival registered for less time
 *  than the rule would bridge the tokens and pay them to the wallet instead of opening). */
const MOVE_LIFETIME_S = 30 * 86_400;
type Phase = { at: "idle" } | { at: "running"; step: Step; hash?: Hex } | { at: "done"; hash: Hex; registerHash?: Hex } | { at: "error"; text: string; done: Step[] };

function words(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  if (/reject|denied|declined/i.test(m)) return "You declined in your wallet.";
  const bad = /BadRule\((\d+)\)/.exec(m);
  if (bad) return refusal(bad[1]);
  return m.split("\n")[0]!.slice(0, 200);
}

/** The base of a rule input: every field explicit, as the contract's RuleInput. */
function blank(): RuleInputArg {
  return {
    trigger: 0, action: 0, payout: 0, options: 0, slippageBps: 100, maxPerDay: 6, interval: 0, expiresAt: 0, below: 0, above: 0, trail: 0, buffer: 0,
    maxDrift: pctToTicks(1), tokenId: 0n, triggerChainId: 0n, triggerPool: ZERO32,
    orderPool: { currency0: zeroAddress, currency1: zeroAddress, fee: 0, tickSpacing: 0, hooks: zeroAddress },
    tokenIn: zeroAddress, amount: 0n, limit: 0n, minFees: 0n, nextIndex: 0, destChainId: 0n, moveId: ZERO32, maxFeeBps: 0, targetBps: 0, driftBps: 0, wait: 0, maxGasPrice: 0n,
    ...GEN5_OFF,
  };
}

/** A position rule that can move with it to the other chain: its levels re-read in the destination pool's ticks, with
 *  its own end date. Not a price trigger (it watches a pool of its own), another Move, or an order. An exit's next
 *  step can't come (its tokens and their Permit2 limit are on this chain): it stays here and never starts. */
// Live rules only: a rule arrives active, so a paused one stays here, paused, rather than waking up on the new position.
const carryable = (r: RuleRow) => [ACTION.RERANGE, ACTION.EXIT, ACTION.COLLECT, ACTION.COMPOUND].includes(r.action as 1) && !watchesElsewhere(r) && ["watching", "mirroring"].includes(stateOf(r));


/** What a pool's fees paid per unit of what it holds over its last week, valued in token1 at its own price (the
 *  indexer's fees and holdings, raw units: decimals cancel). null when it holds nothing. */
function weekYield(p: PoolStats | undefined): number | null {
  if (!p) return null;
  const r = 1.0001 ** p.tick;
  const w = p.windows["1w"];
  const held = Number(p.tvl0) * r + Number(p.tvl1);
  return held > 0 ? (Number(w.fee0) * r + Number(w.fee1)) / held : null;
}

/** The other pool's last week against this one's, in words: "2.4× this one's", "35% more", "20% less". */
function feeGapWords(label: string, other: number | null, here: number | null): string | null {
  if (other == null || here == null) return null;
  if (other === 0 && here === 0) return "Neither pool earned fees in the last week.";
  if (here === 0) return `Last week only the ${label} pool earned fees.`;
  const x = other / here;
  const words = x >= 2 ? `${x.toFixed(1)}× this one's fees` : x >= 1 ? `${Math.round((x - 1) * 100)}% more fees than this one` : `${Math.round((1 - x) * 100)}% less in fees than this one`;
  return `Last week the ${label} pool earned ${words}, per dollar held.`;
}

export function MoveRuleDialog({ live, frame, rules = [], onClose }: { live: LivePosition; frame: PriceFrame; rules?: RuleRow[]; onClose: () => void }) {
  const qc = useQueryClient();
  const { address, connector } = useAccount();
  const wayIn = useWayIn();
  const owns = !!address && !!live.owner && address.toLowerCase() === live.owner.toLowerCase();
  const chain = live.chain;
  // across chains only between peers (Base and Unichain); elsewhere another pool on this chain
  const other = pairedChain(chain);
  const reach = chainList.filter((c) => c.id === chain.id || c.id === other?.id);
  const targets = reach.flatMap((c) =>
    [...c.pools, ...c.tryPools]
      .filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i && p.id.toLowerCase() !== live.poolId.toLowerCase())
      .map((p) => ({ value: `${c.id}:${p.id}`, chain: c, pool: p })),
  );
  const [dest, setDestRaw] = useState(targets.find((t) => t.chain.id === other?.id)?.value ?? targets[0]!.value);
  const target = targets.find((t) => t.value === dest)!;
  const cross = target.chain.id !== chain.id;
  // a fees Move compares this pool with another of the same pair on this chain (the contract's BadRule 39)
  const samePair = (t: (typeof targets)[number]) =>
    t.chain.id === chain.id && t.pool.key.currency0.toLowerCase() === live.poolKey.currency0.toLowerCase() && t.pool.key.currency1.toLowerCase() === live.poolKey.currency1.toLowerCase();
  const [when, setWhen] = useState<"falls" | "rises" | "fees">("falls");
  const setDest = (x: string) => {
    setDestRaw(x);
    const t = targets.find((o) => o.value === x);
    if (when === "fees" && t && !samePair(t)) setWhen("falls");
  };
  // fees: how much more the target must earn per unit of liquidity, how often it's checked, and how many checks in a row
  const [edge, setEdge] = useState(2500);
  const [checkEvery, setCheckEvery] = useState(6 * 3600);
  const [inRow, setInRow] = useState(2);
  const fees = when === "fees";
  // the two pools' last week from the indexer, so "by at least" isn't picked blind
  const poolStats = useQuery({ queryKey: ["pools"], queryFn: indexer.pools, enabled: fees, staleTime: 60_000 });
  const statOf = (id: string) => poolStats.data?.pools.find((p) => p.chainId === chain.id && p.poolId.toLowerCase() === id.toLowerCase());
  const feeGap = fees && poolStats.data ? feeGapWords(target.pool.label, weekYield(statOf(target.pool.id)), weekYield(statOf(live.poolId))) : null;
  const px = priceAt(frame, live.tick);
  const [level, setLevel] = useState(() => seedPrice(px * 0.97));
  const [fee, setFee] = useState(FEES[1]!);
  const [keepThere, setKeepThere] = useState(true);
  // the position's own rules, each carried to the new position on the other chain unless switched off
  const toCarry = rules.filter(carryable);
  const hasKeep = toCarry.some((r) => r.action === ACTION.RERANGE);
  const [carry, setCarry] = useState<Record<string, boolean>>({});
  const carried = (r: RuleRow) => carry[r.id] ?? true;
  const [phase, setPhase] = useState<Phase>({ at: "idle" });

  // the bridge: the token this chain's route carries, and its limits (Across's testnet route)
  const route0 = useReadContract({ address: chain.executor, abi: executorAbi, functionName: "route", args: [BigInt(other?.id ?? 0), live.poolKey.currency0], chainId: chain.id, query: { enabled: !!other } });
  const route1 = useReadContract({ address: chain.executor, abi: executorAbi, functionName: "route", args: [BigInt(other?.id ?? 0), live.poolKey.currency1], chainId: chain.id, query: { enabled: !!other } });
  const route = [
    { token: live.poolKey.currency0, r: route0.data, dec: frame.inverted ? frame.quote.decimals : frame.base.decimals },
    { token: live.poolKey.currency1, r: route1.data, dec: frame.inverted ? frame.base.decimals : frame.quote.decimals },
  ].find((x) => x.r && x.r.outToken !== zeroAddress);
  const routeSym = route ? (route.token.toLowerCase() === frame.base.address.toLowerCase() ? frame.base.symbol : frame.quote.symbol) : "";
  // the whole position in the route's token, at today's price
  const worthQuote = (() => {
    const [x0, x1] = [toNumber(live.amount0 + live.fees0, frame.dec0), toNumber(live.amount1 + live.fees1, frame.dec1)];
    const [b, q] = frame.inverted ? [x1, x0] : [x0, x1];
    return q + b * px;
  })();
  const worthInRoute = route ? (route.token.toLowerCase() === frame.base.address.toLowerCase() ? worthQuote / px : worthQuote) : 0;
  const routeMax = route?.r ? toNumber(route.r.max, route.dec) : 0;
  const routeMin = route?.r ? toNumber(route.r.min, route.dec) : 0;

  const budgets = useBudgets(address ?? "");
  const destBudget = budgets.find((q) => q.data?.[0]?.chain.id === target.chain.id)?.data?.find((b) => b.current);
  // each chain's budget pays its own side (the Move here, the arrival's rules there): a short one is topped up with the
  // save, repaying what's owed first; saving waits for both reads, so a pending one never reads as "no top-up needed"
  const srcBudget = budgets.find((q) => q.data?.[0]?.chain.id === chain.id)?.data?.find((b) => b.current);
  const srcTopUp = srcBudget && srcBudget.balance < SHORT_BUDGET ? TOP_UP + srcBudget.owed : 0n;
  const destTopUp = cross && destBudget && destBudget.balance < SHORT_BUDGET ? TOP_UP + destBudget.owed : 0n;
  const budgetsKnown = !!srcBudget && (!cross || !!destBudget);

  const lvl = parsePrice(level);
  const levelError = fees ? null : !(lvl > 0) ? "Enter a price" : when === "falls" && lvl >= px ? "Below the price now, or it acts at once" : when === "rises" && lvl <= px ? "Above the price now, or it acts at once" : null;
  const routeError = cross && !route ? "No Across route from this chain yet" : cross && worthInRoute > routeMax ? `Across's test route carries at most ${fmtAmount(routeMax)} ${routeSym}; this position is worth ≈ ${fmtAmount(worthInRoute)}` : cross && worthInRoute < routeMin ? `Across's test route needs at least ${fmtAmount(routeMin)} ${routeSym}` : null;
  const fires = !fees && lvl > 0 ? tickCondition(frame, when as "falls" | "rises", lvl, live.poolKey.tickSpacing) : null;
  const busy = phase.at === "running";
  const targetFrame = frameFor(target.chain, target.pool.key.currency0, target.pool.key.currency1);

  const run = async () => {
    if ((!fires && !fees) || !address || levelError || routeError || !budgetsKnown) return;
    const done: Step[] = [];
    const now = nowS();
    const until = now + MOVE_LIFETIME_S;
    const moveId = cross ? randomId() : ZERO32;
    try {
      let registerHash: Hex | undefined;
      if (cross) {
        // 1 · on the other chain: where it opens, and the Follow the price rule that waits for it
        setPhase({ at: "running", step: "register" });
        await onChain(target.chain.id);
        const spacing = target.pool.key.tickSpacing;
        const width = Math.max(spacing, Math.round((live.tickUpper - live.tickLower) / spacing) * spacing);
        const arrivalExpiry = isTestWallet(connector) ? now + TRY_RULE_TTL_S : 0;
        const arrival = { ...blank(), trigger: TRIGGER.OUT_OF_RANGE, action: ACTION.RERANGE, options: OPT.SWAP, wait: 60, expiresAt: arrivalExpiry };
        // its rules, as they read on the destination pool (the same prices, in that pool's ticks and spacing)
        const at = { tokenId: 0n, poolKey: target.pool.key };
        const brought = targetFrame
          ? toCarry
              .filter(carried)
              .map((r) => ({ r, d: draftFrom(r, frame, frame, live.poolKey.tickSpacing) }))
              .filter((x): x is { r: RuleRow; d: NonNullable<typeof x.d> } => !!x.d)
              .map(({ r, d }) => ({ ...encode({ ...d, watch: "" }, at, targetFrame, null, Number(r.expiresAt ?? 0) || arrivalExpiry), nextIndex: 0 }))
          : [];
        const arriving = [...(keepThere && !hasKeep ? [arrival] : []), ...brought];
        const reg = {
          address: target.chain.executor,
          abi: executorAbi,
          functionName: "registerMove",
          args: [
            moveId,
            { pool: target.pool.key, width, maxDrift: pctToTicks(2), token: route!.r!.outToken as Address, minAmount: 1n, expiresAt: until, options: 0 },
            arriving,
            emptyPermits,
          ],
          value: destTopUp,
          chainId: target.chain.id,
        } as const;
        registerHash = await writeContract(wagmiConfig, { ...reg, gas: await executorGas(reg) });
        setPhase({ at: "running", step: "register", hash: registerHash });
        const r = await waitForTransactionReceipt(wagmiConfig, { hash: registerHash, chainId: target.chain.id });
        if (r.status !== "success") throw new Error("Registering the arrival reverted. Nothing was saved.");
        done.push("register");
      }
      // 2 · here: permission over the position (a Move burns it and mints the new one), then the rule
      await onChain(chain.id);
      if (!live.executorApproved) {
        setPhase({ at: "running", step: "allow" });
        const h = await writeContract(wagmiConfig, { address: chain.positionManager, abi: positionManagerAbi, functionName: "setApprovalForAll", args: [chain.executor, true], chainId: chain.id });
        setPhase({ at: "running", step: "allow", hash: h });
        await waitForTransactionReceipt(wagmiConfig, { hash: h, chainId: chain.id });
        done.push("allow");
      }
      setPhase({ at: "running", step: "save" });
      const input: RuleInputArg = {
        ...blank(),
        ...(fees || !fires
          ? // checked on the Watcher's clock: moves once the target out-earned this pool by `edge` on `inRow` checks running
            { trigger: TRIGGER.FEES, interval: checkEvery, feeEdgeBps: edge, wait: inRow > 1 ? inRow * checkEvery : 0 }
          : {
              trigger: fires.trigger === "BELOW" ? TRIGGER.BELOW : TRIGGER.ABOVE,
              below: fires.trigger === "BELOW" ? fires.tick : 0,
              above: fires.trigger === "ABOVE" ? fires.tick : 0,
            }),
        action: ACTION.MOVE,
        options: cross ? 0 : OPT.SWAP,
        tokenId: live.tokenId,
        orderPool: target.pool.key,
        destChainId: cross ? BigInt(target.chain.id) : 0n,
        tokenIn: cross ? route!.token : zeroAddress,
        maxFeeBps: cross ? fee : 0,
        moveId,
        maxDrift: pctToTicks(2),
        expiresAt: until,
      };
      const save = { address: chain.executor, abi: executorAbi, functionName: "createRules", args: [[input], emptyPermits], value: srcTopUp, chainId: chain.id } as const;
      const hash = await writeContract(wagmiConfig, { ...save, gas: await executorGas(save) });
      setPhase({ at: "running", step: "save", hash });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
      if (receipt.status !== "success") throw new Error("Saving the rule reverted.");
      await refreshWhenIndexed(qc, chain.id, receipt.blockNumber, [["position-index"], ["account"], ["budgets"]]);
      setPhase({ at: "done", hash, registerHash });
    } catch (e) {
      setPhase({ at: "error", text: `${words(e)}${done.includes("register") ? ` The arrival on ${target.chain.name} was registered but the rule wasn't saved; trying again registers a fresh one.` : " Nothing was saved."}`, done });
    }
  };

  const sentence = fees
    ? `When the ${target.pool.label} pool earns ${edge / 100}% more in fees than this one${inRow > 1 ? ` on ${inRow} checks in a row` : ""}, move #${live.tokenId} there`
    : `When ${frame.base.symbol} ${when === "falls" ? "falls to" : "rises to"} ${fires ? fmtPrice(priceAt(frame, fires.tick)) : "…"} ${frame.quote.symbol}, move #${live.tokenId} to ${target.chain.name}'s ${target.pool.label} pool`;
  const signing = isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm in your wallet";
  const steps: { step: Step; label: string }[] = [
    ...(cross ? [{ step: "register" as const, label: `Register the arrival on ${target.chain.name}${keepThere ? ", following the price there" : ""}` }] : []),
    ...(!live.executorApproved ? [{ step: "allow" as const, label: `Allow Tsuneni on ${chain.name} (once; revoke it in Settings)` }] : []),
    { step: "save", label: `Save the Move rule on ${chain.name} (active 30 days, with its arrival)` },
  ];
  const stepState = (s: Step) =>
    phase.at === "done" ? "done" : phase.at === "running" ? (phase.step === s ? "active" : steps.findIndex((x) => x.step === s) < steps.findIndex((x) => x.step === phase.step) ? "done" : "todo") : phase.at === "error" ? (phase.done.includes(s) ? "done" : "todo") : "todo";

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] sm:top-[8vh] sm:max-h-[84vh] sm:translate-y-0 sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{phase.at === "done" ? "Move rule saved" : fees ? "Move the position when another pool earns more" : "Move the position at a price"}</DialogTitle>
          <DialogDescription>{phase.at === "done" ? `${sentence}.` : fees ? `Between two pools of this pair on ${chain.name}.` : "To another pool here, or to the other chain through Across."}</DialogDescription>
        </DialogHeader>

        {phase.at === "done" ? (
          <div className="flex flex-col gap-2 rounded-md bg-up-soft p-4 text-sm">
            <p className="font-medium text-up">Watching from the next swap of this pool</p>
            {phase.registerHash && (
              <a href={explorerTx(target.chain.id, phase.registerHash)} target="_blank" rel="noreferrer" className="text-xs text-signal-ink hover:underline">
                Arrival registered · <span className="font-mono">{shortHash(phase.registerHash)}</span> on {target.chain.name}&apos;s explorer
              </a>
            )}
            <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal-ink hover:underline">
              Rule saved · <span className="font-mono">{shortHash(phase.hash)}</span> on {chain.name}&apos;s explorer
            </a>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Field>
              <FieldLabel>Move to</FieldLabel>
              <Select value={dest} onValueChange={setDest}>
                <SelectTrigger className="w-full" aria-label="Move to">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {reach.map((c) => (
                    <SelectGroup key={c.id}>
                      <SelectLabel>{c.id === chain.id ? `${c.name} (here)` : c.name}</SelectLabel>
                      {targets
                        .filter((t) => t.chain.id === c.id)
                        .map((t) => (
                          <SelectItem key={t.value} value={t.value}>
                            <NetworkLogo chain={t.chain} size={12} /> {t.pool.label}
                          </SelectItem>
                        ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>
                {cross
                  ? `Across bridges it as ${routeSym || "the route's token"}; it opens beside the price there, the same width (±${(((1.0001 ** ((live.tickUpper - live.tickLower) / 2) - 1) * 100)).toFixed(1)}%).`
                  : "It reopens around that pool's price, the same width, and its rules follow."}
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel>When</FieldLabel>
              <ToggleGroup type="single" variant="outline" size="sm" value={when} onValueChange={(v) => { if (!v) return; setWhen(v as typeof when); if (v !== "fees") setLevel(seedPrice(px * (v === "falls" ? 0.97 : 1.03))); }} className="w-full">
                <ToggleGroupItem value="falls" className="flex-1 text-xs">
                  {frame.base.symbol} falls to
                </ToggleGroupItem>
                <ToggleGroupItem value="rises" className="flex-1 text-xs">
                  rises to
                </ToggleGroupItem>
                <ToggleGroupItem value="fees" disabled={!samePair(target)} className="flex-1 text-xs" title={samePair(target) ? undefined : "Pick a pool of this pair on this chain"}>
                  it earns more
                </ToggleGroupItem>
              </ToggleGroup>
              {!samePair(target) && <FieldDescription>&ldquo;It earns more&rdquo; compares two pools of this pair on {chain.name}: pick one above.</FieldDescription>}
            </Field>
            {fees ? (
              <>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field>
                    <FieldLabel>By at least</FieldLabel>
                    <ToggleGroup type="single" variant="outline" size="sm" value={String(edge)} onValueChange={(v) => v && setEdge(Number(v))} className="w-full">
                      {[1000, 2500, 5000].map((b) => (
                        <ToggleGroupItem key={b} value={String(b)} className="flex-1 text-xs">
                          {b / 100}%
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </Field>
                  <Field>
                    <FieldLabel>Check every</FieldLabel>
                    <ToggleGroup type="single" variant="outline" size="sm" value={String(checkEvery)} onValueChange={(v) => v && setCheckEvery(Number(v))} className="w-full">
                      {[3600, 3 * 3600, 6 * 3600].map((t) => (
                        <ToggleGroupItem key={t} value={String(t)} className="flex-1 text-xs">
                          {t / 3600} h
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </Field>
                  <Field>
                    <FieldLabel>Checks in a row</FieldLabel>
                    <ToggleGroup type="single" variant="outline" size="sm" value={String(inRow)} onValueChange={(v) => v && setInRow(Number(v))} className="w-full">
                      {[1, 2, 3].map((n) => (
                        <ToggleGroupItem key={n} value={String(n)} className="flex-1 text-xs">
                          {n}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </Field>
                </div>
                <p className="flex items-start gap-1.5 text-xs text-ink-2">
                  <span>
                    {feeGap ?? "Reading both pools' fees…"} It moves after {inRow > 1 ? `${inRow} checks running (${(inRow * checkEvery) / 3600} h)` : "one check"} at {edge / 100}% or more.
                  </span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button type="button" className="mt-px shrink-0 text-ink-3 hover:text-foreground" aria-label="How the check works">
                        <InfoIcon className="size-3.5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-[280px]">
                      Each check compares what one unit of liquidity earned in each pool since the last check, from the pools&apos; own fee growth on-chain. Each check is one callback, paid from your gas budget. The week above is the indexer&apos;s count of fees and holdings.
                    </TooltipContent>
                  </Tooltip>
                </p>
              </>
            ) : (
            <Field data-invalid={!!levelError || undefined}>
              <FieldLabel htmlFor="move-level">Price ({frame.quote.symbol})</FieldLabel>
              <Input id="move-level" inputMode="decimal" value={level} onChange={(e) => setLevel(e.target.value)} className="num" aria-invalid={!!levelError || undefined} />
              {levelError ? (
                <FieldError>{levelError}</FieldError>
              ) : (
                <FieldDescription className="num">{`${pct(((lvl - px) / px) * 100, true)} from ${fmtPrice(px)} now${fires ? ` · fires at ${fmtPrice(priceAt(frame, fires.tick))}, the nearest level the pool can trigger on` : ""}`}</FieldDescription>
              )}
            </Field>
            )}
            {cross && (
              <>
                <Field>
                  <FieldLabel>Most it pays Across</FieldLabel>
                  <ToggleGroup type="single" variant="outline" size="sm" value={String(fee)} onValueChange={(v) => v && setFee(Number(v))} className="w-full">
                    {FEES.map((b) => (
                      <ToggleGroupItem key={b} value={String(b)} className="flex-1 text-xs">
                        {b / 100}%
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                  <FieldDescription className="num">
                    At most ≈ {fmtAmount((worthQuote * fee) / 10_000, 4)} <Unit symbol={frame.quote.symbol} logo={frame.quote.logo} size={12} /> on this position. If Across can&apos;t fill it, it refunds you on {chain.name}.
                  </FieldDescription>
                </Field>
                <div className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
                  <span className="font-medium">Rules it takes to {target.chain.name}</span>
                  {!hasKeep && (
                    <label className="flex items-center justify-between gap-3">
                      Keep it in range there
                      <Switch checked={keepThere} onCheckedChange={setKeepThere} />
                    </label>
                  )}
                  {toCarry.map((r) => (
                    <label key={r.id} className="flex items-center justify-between gap-3">
                      <span className="min-w-0">
                        {describe(r, frame)}
                        {r.next && r.next !== "0" && <span className="block text-xs text-wait">its next step can&apos;t come: it stays here and won&apos;t start. Set it again there.</span>}
                        {r.expiresAt && Number(r.expiresAt) > 0 && (
                          <span className="block text-xs text-ink-3">until {new Date(Number(r.expiresAt) * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}, as now</span>
                        )}
                      </span>
                      <Switch checked={carried(r)} onCheckedChange={(c) => setCarry((m) => ({ ...m, [r.id]: c }))} />
                    </label>
                  ))}
                  {rules.some((r) => !carryable(r) && ["watching", "mirroring"].includes(stateOf(r)) && r.action !== ACTION.MOVE) && (
                    <span className="text-xs text-ink-3">A rule that watches another pool&apos;s price stays here and stops with the old position.</span>
                  )}
                  {rules.some((r) => stateOf(r) === "paused" && r.action !== ACTION.MOVE) && <span className="text-xs text-ink-3">Paused rules stay here, paused: a carried rule starts as soon as the position opens.</span>}
                  <span className="text-xs text-ink-3">Each starts when the position opens there, at the same prices.</span>
                </div>
              </>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-lg border p-4 text-sm">
              <dt className="text-ink-3">Rule</dt>
              <dd>{sentence}</dd>
              <dt className="text-ink-3">Moves</dt>
              <dd className="num">
                ≈ {fmtAmount(worthQuote, 4)} <Unit symbol={frame.quote.symbol} logo={frame.quote.logo} size={13} />
                {targetFrame && cross ? ` · as ${routeSym}` : ""}
              </dd>
              {srcTopUp > 0n && (
                <>
                  <dt className="text-ink-3">Gas here</dt>
                  <dd>Tops up your gas budget on {chain.name} with {units(srcTopUp, 18, 3)} <Unit symbol="ETH" size={13} /></dd>
                </>
              )}
              {cross && destTopUp > 0n && (
                <>
                  <dt className="text-ink-3">Gas there</dt>
                  <dd>Tops up your gas budget on {target.chain.name} with {units(destTopUp, 18, 3)} <Unit symbol="ETH" size={13} /></dd>
                </>
              )}
            </dl>
            {routeError && (
              <Alert variant="destructive">
                <AlertDescription>{routeError}</AlertDescription>
              </Alert>
            )}
            {(phase.at === "running" || phase.at === "error") && (
              <ol className="flex flex-col gap-2 text-sm">
                {steps.map((s, i) => {
                  const st = stepState(s.step);
                  return (
                    <li key={s.step} className="flex items-center gap-3">
                      <span className={st === "done" ? "flex size-5 items-center justify-center rounded-full bg-up text-white" : "flex size-5 items-center justify-center rounded-full border text-xs text-ink-2"}>
                        {st === "done" ? <CheckIcon className="size-3" /> : st === "active" ? <Loader2Icon className="size-3 animate-spin" /> : i + 1}
                      </span>
                      {s.label}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}

        {phase.at === "error" && (
          <Alert variant="destructive">
            <AlertDescription>{phase.text}</AlertDescription>
          </Alert>
        )}

        {/* a Save that can't be pressed says why, with the fix */}
        {phase.at !== "done" && !owns && (
          <p className="text-xs text-ink-3">
            {!address ? (
              "Connect the owner's wallet to save."
            ) : (
              <>
                Only the owner&apos;s wallet ({shortHash(live.owner ?? "")}) can save a rule on this position.{" "}
                {isTestWallet(connector) ? (
                  <button type="button" onClick={wayIn.connectOwn} className="text-signal-ink hover:underline">
                    Connect it
                  </button>
                ) : (
                  "Switch to it in your wallet."
                )}
              </>
            )}
          </p>
        )}
        <DialogFooter>
          {phase.at === "done" ? (
            <Button onClick={onClose}>Done</Button>
          ) : !address ? (
            <>
              <Button variant="outline" onClick={onClose}>
                Back
              </Button>
              {/* the wallet list opens over this dialog, so the settings stay */}
              <Button onClick={wayIn.connectOwn}>Connect</Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={onClose} disabled={busy}>
                Back
              </Button>
              <Button onClick={run} disabled={busy || !owns || !!levelError || !!routeError || (!fires && !fees) || (cross && !route) || !budgetsKnown}>
                {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                {busy ? signing : phase.at === "error" ? "Try again" : cross ? "Register and save · 2 steps" : "Save rule"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
