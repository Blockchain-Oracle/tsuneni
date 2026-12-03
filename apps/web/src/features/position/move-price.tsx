"use client";
// "Move the price" (Testnet, J10 step 3 and J2): a real swap from our PriceMover's reserve, to a few ticks past one of
// this position's triggers, so a rule acts. It needs gas only. A dry run first says whether the move will cross the
// trigger (the mover stops short when its reserve runs low: price-mover-refilling); after the swap lands, the dialog
// watches for the action the swap set off and opens its proof.

import { useQueries, useQuery } from "@tanstack/react-query";
import { ArrowDownIcon, ArrowRightIcon, ArrowUpIcon, Loader2Icon, PlusIcon, RefreshCwIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { type Address, type Hex, BaseError, ContractFunctionRevertedError, parseAbi, parseEventLogs } from "viem";
import { useAccount } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { type ConditionId, condition } from "@/capabilities/conditions";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { Stopwatch } from "@/components/marks/stopwatch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePositionIndex } from "@/features/data/hooks";
import { useNow } from "@/hooks/use-now";
import { pushQuery } from "@/hooks/use-query-flag";
import { type LivePosition, clientFor } from "@/lib/chain";
import { pct, price as fmtPrice, shortHash } from "@/lib/format";
import { indexer, type RuleRow } from "@/lib/indexer";
import { type PriceFrame, directionOf, priceAt } from "@/lib/price";
import { type GlyphKind, TRIGGER, glyphOf, ruleName, stateOf, watchesElsewhere } from "@/lib/rules";
import { actionTitle } from "@/features/activity/activity-list";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { cn } from "@/lib/utils";
import { onChain, wagmiConfig } from "@/lib/wagmi";
import { type ChainConfig, explorerTx } from "@/modes/testnet";
import { isTestWallet } from "@/features/try/way-in";

const moverAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "function moveTo(PoolKey key, int24 targetTick) returns (int24)",
  "event Moved(bytes32 indexed poolId, int24 fromTick, int24 toTick, int24 targetTick, address indexed by)",
  "error NotAllowed()",
  "error TooFar()",
]);

/** Wall-clock time, read in event handlers only (the swap's landing, for the live wait counter). */
const clock = () => Date.now();

/** How far past a trigger the move goes ("a few ticks past", the first-run flow J10). */
const PAST_TICKS = 5;

/** The contract's own trigger test (Kinds.triggered in contracts/src/Types.sol), for price triggers. */
export function fires(r: RuleRow, tick: number): boolean {
  const buf = r.buffer ?? 0;
  switch (r.trigger) {
    case TRIGGER.OUT_OF_RANGE:
      return r.lower != null && r.upper != null && (tick < r.lower - buf || tick >= r.upper + buf);
    case TRIGGER.BELOW:
      return r.below != null && tick <= r.below;
    case TRIGGER.ABOVE:
      return r.above != null && tick >= r.above;
    case TRIGGER.EITHER:
      return (r.below != null && tick <= r.below) || (r.above != null && tick >= r.above);
  }
  return false;
}

export type MoveTarget = { key: string; rule: RuleRow; tick: number; tickDown: boolean; price: number; edge: string };

/** Each watching rule's trigger on this pool, as a tick a few ticks past it, nearest first. */
export function moveTargets(rules: RuleRow[], frame: PriceFrame, tick: number): MoveTarget[] {
  const out: MoveTarget[] = [];
  // a rule watching another pool isn't fired by moving this one
  for (const r of rules.filter((x) => !watchesElsewhere(x))) {
    const buf = r.buffer ?? 0;
    const add = (t: number, tickDown: boolean, edge: string) =>
      out.push({ key: `${r.id}-${tickDown ? "d" : "u"}`, rule: r, tick: tickDown ? t - PAST_TICKS : t + PAST_TICKS, tickDown, price: priceAt(frame, tickDown ? t - PAST_TICKS : t + PAST_TICKS), edge });
    const falls = (down: boolean) => directionOf(frame, down ? "BELOW" : "ABOVE") === "falls";
    if (r.trigger === TRIGGER.OUT_OF_RANGE && r.lower != null && r.upper != null) {
      add(r.lower - buf, true, falls(true) ? "Past the range's low edge" : "Past the range's high edge");
      add(r.upper + buf, false, falls(false) ? "Past the range's low edge" : "Past the range's high edge");
    } else if ((r.trigger === TRIGGER.BELOW || r.trigger === TRIGGER.EITHER) && r.below != null) add(r.below, true, `Past ${fmtPrice(priceAt(frame, r.below))}`);
    if ((r.trigger === TRIGGER.ABOVE || r.trigger === TRIGGER.EITHER) && r.above != null) add(r.above, false, `Past ${fmtPrice(priceAt(frame, r.above))}`);
  }
  // only moves that cross from where the price is now
  return out.filter((t) => (t.tickDown ? t.tick < tick : t.tick > tick) && !fires(t.rule, tick)).sort((a, b) => Math.abs(a.tick - tick) - Math.abs(b.tick - tick));
}

type Sim = { reached: number } | { condition: ConditionId };

async function dryRun(live: LivePosition, target: number, from: Address): Promise<Sim> {
  try {
    const { result } = await clientFor(live.chain.id).simulateContract({ address: live.chain.priceMover!, abi: moverAbi, functionName: "moveTo", args: [live.poolKey, target], account: from });
    return { reached: result };
  } catch (e) {
    const revert = e instanceof BaseError ? e.walk((x) => x instanceof ContractFunctionRevertedError) : null;
    const name = revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : undefined;
    if (name === "NotAllowed") return { condition: "move-pool-not-ours" };
    if (name === "TooFar") return { condition: "move-too-far" };
    throw e;
  }
}

export type MovePhase =
  | { at: "pick" }
  | { at: "sending" }
  | { at: "confirming"; hash: Hex }
  | { at: "watching"; hash: Hex; landedAt: number; reached: number }
  | { at: "error"; text: string };

/** The action the swap set off: not yet, or the rule that acted, what it did, and its loop's legs as they land. */
export type Acted = null | { id: string; latencyMs: string | null; precision: string | null; legs: boolean[]; title: string; glyph: GlyphKind; ruleName: string };

type ViewProps = {
  chain: ChainConfig;
  frame: PriceFrame;
  tick: number;
  targets: MoveTarget[];
  target: MoveTarget | null;
  onPick: (key: string) => void;
  phase: MovePhase;
  blocked: ConditionId | null;
  waitedS: number;
  acted: Acted;
  /** a rule still reaching the Watcher after a minute: send it again (its owner only) */
  resend?: { onResend: () => void; busy: boolean } | null;
  /** where a position on one of our test pools opens (the preset), for a pool the mover can't move */
  tryHref?: string | null;
  /** targets the reserve can't reach right now (their dry run stopped short) */
  unreachable?: string[];
};

export const moveTitle = (phase: MovePhase, acted: Acted) => (phase.at === "watching" ? (acted ? "Your rule acted" : "Price moved · Reactive is on it") : "Move the price");
export const moveLine = (phase: MovePhase) =>
  phase.at === "watching" ? "The Watcher on Reactive saw the swap and calls your rule back on its own." : "A real swap from our test reserve, just past a trigger. Other rules on this pool may act too.";

/** The dialog's body as a plain view of its state (the /dev gallery renders each state from it). */
export function MoveView({ chain, frame, tick, targets, target, onPick, phase, blocked, waitedS, acted, resend, tryHref, unreachable = [] }: ViewProps) {
  const busy = phase.at === "sending" || phase.at === "confirming";
  const cond = blocked ? condition(blocked) : null;
  return (
    <div className="flex flex-col gap-4">
      {phase.at === "watching" ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border p-5 text-center">
          {acted && (
            <p className="flex items-center gap-2 text-sm font-medium">
              <RuleGlyph kind={acted.glyph} /> {acted.ruleName} · {acted.title}
            </p>
          )}
          {/* the loop's own stopwatch: counting while the legs land, then the measured value */}
          <Stopwatch
            ms={acted?.latencyMs ? Number(acted.latencyMs) : Math.round(waitedS * 10) * 100}
            precision={acted?.latencyMs ? acted.precision : waitedS >= 10 ? "s" : "ms"}
            legs={acted?.legs ?? [true, false, false]}
            size="lg"
            className="items-center"
          />
          <p className="flex items-center gap-2 text-sm text-ink-2">
            {!acted?.latencyMs && <Loader2Icon className="size-3.5 animate-spin" />}
            {acted?.latencyMs ? "Swap to action, on-chain, measured from the blocks" : acted ? "Acted · measuring the loop from its blocks" : "Waiting for the Watcher's callback"}
          </p>
          <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="font-mono text-xs text-signal hover:underline">
            swap {shortHash(phase.hash)}
          </a>
          {!acted && waitedS > 60 && <p className="text-xs text-ink-3">Taking longer than usual. It shows in Activity when it lands; you can close this.</p>}
        </div>
      ) : !targets.length ? (
        <p className="rounded-md bg-muted/60 px-3 py-2 text-sm text-ink-2">No rule on this position has a price trigger to cross.</p>
      ) : (
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="Where to move the price">
          {targets.map((t) => {
            const on = t.key === target?.key;
            const change = (t.price / priceAt(frame, tick) - 1) * 100;
            return (
              <button
                key={t.key}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={busy}
                onClick={() => onPick(t.key)}
                className={cn("flex items-center gap-3 rounded-lg border p-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "border-signal bg-signal-soft/50" : "hover:bg-muted/60")}
              >
                <RuleGlyph kind={glyphOf(t.rule, frame)} />
                <span className="min-w-0 flex-1">
                  <span className="num block font-medium">
                    {frame.base.symbol} {change < 0 ? "falls" : "rises"} to {fmtPrice(t.price)} {frame.quote.symbol}
                  </span>
                  <span className="block text-ink-2">
                    {t.edge} · {ruleName[glyphOf(t.rule, frame)]} acts
                    {unreachable.includes(t.key) && <span className="text-ink-3"> · out of the reserve&apos;s reach now</span>}
                  </span>
                </span>
                <span className="num inline-flex items-center gap-0.5 text-xs text-ink-2">
                  {change < 0 ? <ArrowDownIcon className="size-3" /> : <ArrowUpIcon className="size-3" />}
                  {pct(Math.abs(change))}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {cond && phase.at === "pick" && (
        <Alert>
          <AlertDescription className="flex items-start justify-between gap-3">
            <span className="flex min-w-0 flex-1 items-center gap-2">
              {blocked === "rule-mirroring" && <Loader2Icon className="size-3.5 shrink-0 animate-spin text-signal" />}
              {cond.copy}
            </span>
            {cond.fix?.kind === "place" && (
              <Button size="xs" variant="outline" className="shrink-0 no-underline!" asChild>
                <Link href={cond.fix.href}>{cond.fix.copy}</Link>
              </Button>
            )}
            {blocked === "move-pool-not-ours" && tryHref && (
              <Button size="xs" variant="outline" className="shrink-0 no-underline!" asChild>
                <Link href={tryHref}>Open one on a test pool</Link>
              </Button>
            )}
            {blocked === "rule-mirroring" && resend && (
              <Button size="xs" variant="outline" className="shrink-0" onClick={resend.onResend} disabled={resend.busy}>
                {resend.busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                Resend
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {phase.at === "confirming" && (
        <p className="flex items-center gap-2 text-xs text-ink-2">
          <Loader2Icon className="size-3.5 animate-spin" /> Confirming on {chain.name} ·
          <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="font-mono text-signal">
            {shortHash(phase.hash)}
          </a>
        </p>
      )}
      {phase.at === "error" && (
        <Alert variant="destructive">
          <AlertDescription>{phase.text}</AlertDescription>
        </Alert>
      )}
      {(phase.at === "pick" || phase.at === "error") && target && <p className="text-xs text-ink-3">You pay only gas: the swap spends our reserve, never your tokens.</p>}
    </div>
  );
}

/** The dialog's action for each state: move, then the proof once the rule acted. */
export function MoveAction({
  phase,
  ready,
  checking,
  testWallet,
  proofHref,
  onMove,
  onClose,
  onAddRule,
  recheck,
}: {
  phase: MovePhase;
  ready: boolean;
  checking: boolean;
  /** the dry run didn't answer: check again (a move is never sent unchecked) */
  recheck?: (() => void) | null;
  testWallet: boolean;
  proofHref: string | null;
  onMove: () => void;
  onClose: () => void;
  /** nothing to cross: the action becomes Add a rule */
  onAddRule?: (() => void) | null;
}) {
  if (phase.at === "watching")
    return proofHref ? (
      <Button asChild>
        <Link
          href={proofHref}
          onClick={(e) => {
            // the proof sheet opens from this page's query; the Move dialog's own flag goes with it
            e.preventDefault();
            pushQuery(window.location.pathname, proofHref.split("?")[1] ?? "");
          }}
        >
          See the proof <ArrowRightIcon data-icon="inline-end" />
        </Link>
      </Button>
    ) : (
      <Button variant="outline" onClick={onClose}>
        Close
      </Button>
    );
  const busy = phase.at === "sending" || phase.at === "confirming";
  if (onAddRule && phase.at === "pick")
    return (
      <Button onClick={onAddRule}>
        <PlusIcon data-icon="inline-start" /> Add a rule
      </Button>
    );
  if (recheck && phase.at === "pick")
    return (
      <Button variant="outline" onClick={recheck}>
        <RefreshCwIcon data-icon="inline-start" /> Couldn&apos;t check this move · Check again
      </Button>
    );
  return (
    <Button onClick={onMove} disabled={!ready || busy || checking}>
      {(busy || checking) && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
      {phase.at === "sending"
        ? testWallet
          ? "Signing with your test wallet…"
          : "Confirm in your wallet"
        : phase.at === "confirming"
          ? "Moving…"
          : checking
            ? "Checking the reserve…"
            : phase.at === "error"
              ? "Try again"
              : "Move the price"}
    </Button>
  );
}

export function MovePriceDialog({
  live,
  frame,
  rules,
  onOpenChange,
  onAddRule,
}: {
  live: LivePosition;
  frame: PriceFrame;
  rules: RuleRow[];
  onOpenChange: (o: boolean) => void;
  onAddRule?: () => void;
}) {
  const { address, connector } = useAccount();
  const pathname = usePathname();
  const now = useNow();
  const targets = moveTargets(rules, frame, live.tick);
  const [picked, setPicked] = useState<string | null>(null);
  const [phase, setPhase] = useState<MovePhase>({ at: "pick" });

  const watcher = useQuery({ queryKey: ["watcher-health"], queryFn: indexer.watcher, staleTime: 30_000, retry: 1 });
  // a dry run per target: the reserve can reach some and not others (each direction spends a different token)
  const sims = useQueries({
    queries: targets.map((t) => ({
      queryKey: ["move-sim", live.chain.id, live.poolId, t.tick, live.tick],
      queryFn: () => dryRun(live, t.tick, address!),
      enabled: !!address && phase.at === "pick",
      retry: 1,
    })),
  });
  const reachOf = (i: number) => {
    const d = sims[i]?.data;
    return d && "reached" in d ? fires(targets[i]!.rule, d.reached) : d ? false : null;
  };
  // by default the nearest target the reserve can reach (the nearest of all while the dry runs answer)
  const firstReachable = targets.findIndex((_, i) => reachOf(i) === true);
  const target = targets.find((t) => t.key === picked) ?? targets[firstReachable >= 0 ? firstReachable : 0] ?? null;
  const ti = target ? targets.indexOf(target) : -1;
  const sim = ti >= 0 ? sims[ti]! : undefined;
  const reaches = ti >= 0 ? reachOf(ti) : null;
  const mirroring = !!target && stateOf(target.rule) === "mirroring";
  const blocked: ConditionId | null =
    watcher.data?.state === "in-debt" || watcher.data?.state === "paused" ? "watcher-unhealthy" : mirroring ? "rule-mirroring" : sim?.data && "condition" in sim.data ? sim.data.condition : reaches === false ? "price-mover-refilling" : null;

  // the swap's action: the indexer joins it to its proof by the origin transaction
  const idx = usePositionIndex(live.chain.id, live.tokenId.toString(), phase.at === "watching" || mirroring);
  const hash = phase.at === "watching" ? phase.hash.toLowerCase() : null;
  const row = hash ? idx.data?.actions.find((a) => a.proof?.originTx?.toLowerCase() === hash) : undefined;
  const actedRule = row ? (rules.find((r) => r.id === row.ruleKey) ?? idx.data?.rules.find((r) => r.id === row.ruleKey)) : undefined;
  const acted: Acted = row
    ? {
        id: row.id,
        latencyMs: row.proof?.latencyMs ?? null,
        precision: row.proof?.precision ?? null,
        legs: [true, !!row.proof?.reactiveTx, true],
        title: actionTitle(row, actedRule),
        glyph: actedRule ? glyphOf(actedRule, frame) : "keep",
        ruleName: actedRule ? ruleName[glyphOf(actedRule, frame)] : "Your rule",
      }
    : null;

  // a rule still reaching the Watcher after a minute: its owner can send it again (Executor.reannounce)
  const mine = !!address && !!live.owner && address.toLowerCase() === live.owner.toLowerCase();
  const savedAt = target ? Number(target.rule.updatedAt) : 0;
  const mirrorAgeS = mirroring && now && savedAt ? now / 1000 - (savedAt > 1e12 ? savedAt / 1000 : savedAt) : 0;
  const [resending, setResending] = useState(false);
  const resendRule = async () => {
    if (!target) return;
    setResending(true);
    try {
      await onChain(live.chain.id);
      const h = await writeContract(wagmiConfig, { address: live.chain.executor, abi: executorAbi, functionName: "reannounce", args: [[BigInt(target.rule.ruleId)]], chainId: live.chain.id });
      await waitForTransactionReceipt(wagmiConfig, { hash: h, chainId: live.chain.id });
    } catch {
      // declined or failed: the line stays, with its button
    } finally {
      setResending(false);
    }
  };

  const move = async () => {
    if (!target) return;
    setPhase({ at: "sending" });
    try {
      await onChain(live.chain.id);
      const h = await writeContract(wagmiConfig, { address: live.chain.priceMover!, abi: moverAbi, functionName: "moveTo", args: [live.poolKey, target.tick], chainId: live.chain.id });
      setPhase({ at: "confirming", hash: h });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash: h, chainId: live.chain.id });
      if (receipt.status !== "success") throw new Error("The swap reverted on-chain. The price didn't move.");
      const moved = parseEventLogs({ abi: moverAbi, logs: receipt.logs, eventName: "Moved" })[0];
      setPhase({ at: "watching", hash: h, landedAt: clock(), reached: moved?.args.toTick ?? target.tick });
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setPhase({ at: "error", text: /reject|denied|declined/i.test(m) ? "You declined in your wallet. The price didn't move." : m.split("\n")[0]!.slice(0, 200) });
    }
  };

  const busy = phase.at === "sending" || phase.at === "confirming";
  const waitedS = phase.at === "watching" && now ? Math.max(0, (now - phase.landedAt) / 1000) : 0;

  return (
    <Dialog open onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{moveTitle(phase, acted)}</DialogTitle>
          <DialogDescription>{moveLine(phase)}</DialogDescription>
        </DialogHeader>
        <MoveView
          chain={live.chain}
          frame={frame}
          tick={live.tick}
          targets={targets}
          target={target}
          onPick={setPicked}
          phase={phase}
          blocked={blocked}
          waitedS={waitedS}
          acted={acted}
          resend={mine && mirrorAgeS > 60 ? { onResend: () => void resendRule(), busy: resending } : null}
          tryHref={address ? `/account/${address}?open=1` : null}
          unreachable={targets.filter((_, i) => reachOf(i) === false).map((t) => t.key)}
        />
        <DialogFooter>
          <MoveAction
            phase={phase}
            // only a move the dry run says reaches the rule (an unanswered dry run is never "fine")
            ready={!!target && !blocked && reaches === true}
            checking={!!sim?.isLoading}
            recheck={sim?.isError && !blocked ? () => void sim.refetch() : null}
            testWallet={isTestWallet(connector)}
            proofHref={acted ? `${pathname}?action=${acted.id}` : null}
            onMove={move}
            onClose={() => onOpenChange(false)}
            onAddRule={!targets.length && onAddRule ? onAddRule : null}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
