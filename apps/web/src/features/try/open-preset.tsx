"use client";
// "Open with rules" (J10 step 2, the first-run flow): a small WETH/USDC position on the least busy Try pool, centred
// on the price (±5%), with Keep in range and Exit below, both acting at once (wait 0), opened in one Executor call
// after the signatures it needs. A test wallet signs with no pop-ups; your own wallet sees each prompt as a step.
// The plan and the view are plain (the /dev gallery renders every state from the same code); the dialog drives them.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownUpIcon, Loader2Icon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { type Address, type Hex, formatEther, formatUnits, parseEther, parseUnits } from "viem";
import { useAccount } from "wagmi";
import { condition } from "@/capabilities/conditions";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { WatchLine } from "@/components/marks/watch-line";
import { Skeleton } from "@/components/ui/skeleton";
import { ConditionLine, failureOf } from "./funds-checklist";
import { useTestFunds } from "./use-test-funds";
import { useNow } from "@/hooks/use-now";
import { ChainLogo, TokenPair, Unit } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useBudgets, usePoolPrice, useWallet } from "@/features/data/hooks";
import { type RuleInputArg, defaultDraft, encode, pctToTicks, seedPrice } from "@/features/position/add-rule/encode";
import { StepDot } from "@/features/position/add-rule/sign-step";
import { poolLoad } from "@/lib/chain";
import { amount as fmt, price as fmtPrice, shortHash } from "@/lib/format";
import { type PriceFrame, frameFor, priceAt, rangeAt } from "@/lib/price";
import { type ChainConfig, type Pool, chainList, explorerTx } from "@/modes/testnet";
import { TRY_GRANT, TRY_RULE_TTL_S } from "@/modes/try";
import { type OpenStep, openWithRules } from "./open-with-rules";

/** The preset: how wide, how much, where the exit sits, and the price tolerance (the first-run flow J10). */
export const PRESET = {
  widthPct: 5,
  exitBelowPct: 10,
  weth: parseEther("0.001"),
  slippageBps: 100,
  maxDriftPct: 1,
  /** ETH the wallet keeps for its own transactions after the budget top-up */
  gasReserve: parseEther("0.0001"),
} as const;

export type Balances = { eth: bigint; weth: bigint; usdc: bigint; budget: bigint };

export type PresetPlan = {
  frame: PriceFrame;
  tick: number;
  lower: number;
  upper: number;
  price: number;
  low: number;
  high: number;
  /** what it puts in (capped by the wallet), and what the read-back shows before funds land */
  amount0: bigint;
  amount1: bigint;
  shown: { weth: bigint; usdc: bigint };
  exitAt: number;
  rules: RuleInputArg[];
  topUp: bigint;
  /** why it can't open yet, in one line (null: it can) */
  blocked: string | null;
};

export type PresetPhase =
  | { at: "idle" }
  | { at: "running"; step: OpenStep; hash?: Hex; done: OpenStep[] }
  | { at: "done"; hash: Hex; tokenId: bigint | null }
  | { at: "error"; text: string; done?: OpenStep[]; failed?: OpenStep };

export const PRESET_STEPS: { step: OpenStep; label: string }[] = [
  { step: "approve-token", label: "Let Permit2 move WETH and USDC (once per token)" },
  { step: "allow-positions", label: "Allow Tsuneni to act on your positions on this chain (once)" },
  { step: "sign-tokens", label: "Sign the amounts for this position" },
  { step: "open", label: "Open the position and save its rules" },
];

/** The preset on a pool at a tick, for a wallet's balances on that chain. */
export function planPreset(chain: ChainConfig, pool: Pool, tick: number, bal: Balances): PresetPlan | null {
  const frame = frameFor(chain, pool.key.currency0, pool.key.currency1);
  if (!frame) return null;
  const sp = pool.key.tickSpacing;
  const w = pctToTicks(PRESET.widthPct);
  const lower = Math.floor((tick - w) / sp) * sp;
  const upper = Math.ceil((tick + w) / sp) * sp;
  const p = priceAt(frame, tick);
  const [low, high] = rangeAt(frame, lower, upper);
  // WETH up to the preset, USDC to match it at today's price; no swap: what doesn't fit the range stays in the wallet
  const weth = bal.weth < PRESET.weth ? bal.weth : PRESET.weth;
  const usdcWanted = parseUnits((Number(formatEther(weth || PRESET.weth)) * p).toFixed(6), 6);
  const usdc = bal.usdc < usdcWanted ? bal.usdc : usdcWanted;
  const wethIs0 = pool.key.currency0.toLowerCase() === frame.base.address.toLowerCase();
  const exitAt = p * (1 - PRESET.exitBelowPct / 100);
  const at = { tokenId: 0n, poolKey: pool.key };
  const slippagePct = String(PRESET.slippageBps / 100);
  const keep = { ...defaultDraft("keep", p), waitS: 0, slippagePct };
  const exit = { ...defaultDraft("exit", p), waitS: 0, exitMode: "falls" as const, fallsTo: seedPrice(exitAt), slippagePct };
  // a budget below Try's threshold gets topped up to the grant from the wallet, keeping ETH for its own gas
  const topUp = bal.budget < TRY_GRANT.budget.below ? TRY_GRANT.budget.grant - bal.budget : 0n;
  // the position is centred on the price with no swap, so it needs some of both tokens (one alone would revert)
  const noTokens = weth === 0n && usdc === 0n;
  const oneToken = !noTokens && (weth === 0n || usdc === 0n);
  const noGas = bal.eth < topUp + PRESET.gasReserve;
  const blocked =
    noTokens && noGas
      ? `No test funds on ${chain.name} yet`
      : noTokens
        ? `No WETH or USDC on ${chain.name} yet`
        : oneToken
          ? `It needs both WETH and USDC on ${chain.name}; this wallet has only ${weth === 0n ? "USDC" : "WETH"}`
          : noGas
          ? `Not enough ETH on ${chain.name} for the gas budget and network fees`
          : null;
  return {
    frame,
    tick,
    lower,
    upper,
    price: p,
    low,
    high,
    amount0: wethIs0 ? weth : usdc,
    amount1: wethIs0 ? usdc : weth,
    shown: noTokens || oneToken ? { weth: PRESET.weth, usdc: usdcWanted } : { weth, usdc },
    exitAt,
    rules: [encode(keep, at, frame), encode(exit, at, frame)],
    topUp,
    blocked,
  };
}

function explain(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/reject|denied|declined/i.test(m)) return "You declined in your wallet. Nothing was opened.";
  if (/Drift|drift/.test(m)) return "The price moved while you were signing. Nothing was opened; try again.";
  if (/insufficient funds/i.test(m)) return "Not enough ETH for the network fee. Nothing was opened.";
  if (/does not match the target chain|switch.*chain|chain.*mismatch/i.test(m)) return "Your wallet is on another chain. Switch it, then try again. Nothing was opened.";
  return m.split("\n")[0]!.slice(0, 220);
}

/** The pool with the fewest rules on the Watcher; null when every pool is full (`try-pools-full`) or none could be
 *  read: a pool whose room is unknown is never picked, since the Watcher would refuse rules past its cap. */
function pickPool(pools: Pool[], loads: ({ rules: number; cap: number } | null)[] | undefined, need: number) {
  if (!loads) return { pool: null, load: null };
  const open = pools.map((p, i) => ({ p, l: loads[i] ?? null })).filter((x) => !!x.l && x.l.rules + need <= x.l.cap);
  if (!open.length) return { pool: null, load: null };
  open.sort((a, b) => (a.l?.rules ?? 99) - (b.l?.rules ?? 99));
  return { pool: open[0]!.p, load: open[0]!.l };
}

export const presetTitle = (phase: PresetPhase) => (phase.at === "done" ? "Opened, with its rules on watch" : "Open a position with rules");
/** Read by screen readers only: the card itself says what it opens. */
export const presetLine = (phase: PresetPhase) =>
  phase.at === "done" ? "The Watcher on Reactive has your rules." : "A small WETH/USDC position, centred on the price, with Keep in range and an exit.";

/** The way to funds when the chosen chain has none: the faucet (or the other chain, if it's funded). */
export type PresetFunds = { pending: boolean; secs: number | null; onRequest: () => void; other: ChainConfig | null; failure: string | null; address?: Address };

type ViewProps = {
  chain: ChainConfig;
  onChain: (key: string) => void;
  pool: Pool | null;
  load: { rules: number; cap: number } | null;
  plan: PresetPlan | null;
  /** every Try pool is full */
  full: boolean;
  /** the Watcher's room couldn't be read: retry */
  unreadable?: () => void;
  phase: PresetPhase;
  testWallet: boolean;
  funds?: PresetFunds;
  onLeave?: () => void;
};

function AtOnce() {
  return <span className="shrink-0 rounded-sm bg-signal-soft px-1.5 py-0.5 text-[11px] font-medium text-signal">At once</span>;
}

/** The pool card and two rule rows, as they will be: the layout is known before the pool answers. */
function PresetSkeleton() {
  return (
    <>
      <div className="flex flex-col gap-4 rounded-lg border p-4">
        <div className="flex items-center gap-3">
          <Skeleton className="size-7 rounded-full" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-48" />
          </div>
        </div>
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-4 w-56" />
      </div>
      <Skeleton className="h-11 w-full rounded-lg" />
      <Skeleton className="h-11 w-full rounded-lg" />
    </>
  );
}

export function PresetView({ chain, onChain, pool, load, plan, full, unreadable, phase, testWallet, funds, onLeave }: ViewProps) {
  const busy = phase.at === "running";
  if (phase.at === "done")
    return (
      <div className="rounded-md bg-up-soft p-4 text-sm">
        <p className="font-medium text-up">
          {phase.tokenId != null ? (
            <>
              <Link href={`/position/${chain.key}/${phase.tokenId}`} onClick={onLeave} className="underline-offset-2 hover:underline">
                Position #{phase.tokenId.toString()}
              </Link>{" "}
              is open
            </>
          ) : (
            "Your position is open"
          )}
        </p>
        <p className="mt-1 text-ink-2">Next: move the price past an edge and watch a rule act.</p>
        <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="mt-2 inline-block font-mono text-xs text-signal underline-offset-2 hover:underline">
          {shortHash(phase.hash)}
        </a>
      </div>
    );
  const poolsFull = condition("try-pools-full");
  return (
    <div className="flex flex-col gap-4">
      <ToggleGroup type="single" variant="outline" size="sm" value={chain.key} onValueChange={(v) => v && !busy && onChain(v)} aria-label="Chain" className="w-full">
        {chainList.map((c) => (
          <ToggleGroupItem key={c.key} value={c.key} className="flex-1 gap-1.5 text-xs" disabled={busy}>
            <ChainLogo chain={c} size={14} /> {c.name}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      {full ? (
        <Alert>
          <AlertDescription className="flex items-start justify-between gap-3">
            <span className="min-w-0 flex-1">{poolsFull.copy}</span>
            {poolsFull.fix?.kind === "place" && (
              <Button size="xs" variant="outline" className="shrink-0 no-underline!" asChild>
                <Link href={poolsFull.fix.href} onClick={onLeave}>
                  {poolsFull.fix.copy}
                </Link>
              </Button>
            )}
          </AlertDescription>
        </Alert>
      ) : unreadable ? (
        <Alert>
          <AlertDescription className="flex items-start justify-between gap-3">
            <span className="min-w-0 flex-1">Can&apos;t check the Watcher&apos;s room in the pools right now, so nothing opens yet.</span>
            <Button size="xs" variant="outline" className="shrink-0" onClick={unreadable}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      ) : !plan || !pool ? (
        <PresetSkeleton />
      ) : (
        <>
          <div className="rounded-lg border p-4">
            <div className="flex items-center gap-3">
              <TokenPair base={plan.frame.base} quote={plan.frame.quote} chain={chain} size={28} />
              <div className="min-w-0 flex-1">
                <div className="font-medium">
                  {plan.frame.base.symbol}/{plan.frame.quote.symbol} <span className="font-normal text-ink-3">{pool.label.split(" ").at(-1)} · ±{PRESET.widthPct}%</span>
                </div>
                <div className="num text-xs text-ink-3">
                  {fmtPrice(plan.price)} {plan.frame.quote.symbol}
                  {load && ` · ${load.rules} of ${load.cap} rules on this pool`}
                </div>
              </div>
            </div>
            <div className="mt-3 mb-1">
              <WatchLine low={plan.low} high={plan.high} price={plan.price} inRange notches={[{ price: plan.exitAt, kind: "exit-falls", label: "Exit" }]} size="full" />
            </div>
            <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-ink-3">Puts in</dt>
              <dd className="num">
                ≈ {fmt(Number(formatEther(plan.shown.weth)), 4)} <Unit symbol="WETH" size={13} /> + {fmt(Number(formatUnits(plan.shown.usdc, 6)), 4)} <Unit symbol="USDC" size={13} />
                <span className="text-ink-3"> · the rest stays in your wallet</span>
              </dd>
              <dt className="text-ink-3">Gas</dt>
              <dd>{plan.topUp > 0n ? <>Adds {fmt(Number(formatEther(plan.topUp)), 4)} <Unit symbol="ETH" size={13} /> to your gas budget</> : `From your gas budget on ${chain.name}`}</dd>
            </dl>
          </div>

          <ul className="flex flex-col gap-2">
            <li className="flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm">
              <RuleGlyph kind="keep" />
              <span className="min-w-0 flex-1">
                <span className="font-medium">Keep in range</span> <span className="text-ink-3">· re-centres with one swap</span>
              </span>
              <AtOnce />
            </li>
            <li className="flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm">
              <RuleGlyph kind="exit-falls" />
              <span className="num min-w-0 flex-1">
                <span className="font-medium">
                  Exit at {fmtPrice(plan.exitAt)} {plan.frame.quote.symbol}
                </span>{" "}
                <span className="text-ink-3">· into your wallet</span>
              </span>
              <AtOnce />
            </li>
          </ul>

          {plan.blocked && phase.at === "idle" && funds?.failure && !funds.pending && funds.address ? (
            <ConditionLine id={failureOf(funds.failure) ?? "faucet-down"} address={funds.address} onRetry={funds.onRequest} />
          ) : plan.blocked && phase.at === "idle" && (
            <div className="flex items-start justify-between gap-3 rounded-md bg-muted/60 px-3 py-2.5 text-sm">
              <span className="flex min-w-0 flex-1 items-center gap-2 pt-0.5 text-ink-2" aria-live="polite">
                {funds?.pending && <Loader2Icon className="size-3.5 shrink-0 animate-spin text-signal" />}
                {funds?.pending ? `Test funds on their way${funds.secs != null ? `… ${funds.secs} s` : "…"}` : plan.blocked}
              </span>
              {funds && !funds.pending && (
                <span className="flex shrink-0 gap-2">
                  {funds.other && (
                    <Button size="xs" variant="outline" onClick={() => onChain(funds.other!.key)}>
                      Use {funds.other.name}
                    </Button>
                  )}
                  <Button size="xs" variant="outline" onClick={funds.onRequest}>
                    Get test funds
                  </Button>
                </span>
              )}
            </div>
          )}
          <p className="text-xs text-ink-3">{testWallet ? "Your test wallet signs: no pop-ups. Test rules expire after 7 days without a visit." : "Your wallet asks for each signature below; the position stays in your wallet."}</p>
        </>
      )}

      {(phase.at === "running" || phase.at === "error") && (
        <ol className="flex flex-col gap-2 text-sm" aria-live="polite">
          {PRESET_STEPS.map((s, i) => {
            // a failed run keeps what landed: finished steps stay ticked, the failed one is marked
            const state =
              phase.at === "error"
                ? phase.done?.includes(s.step)
                  ? "done"
                  : phase.failed === s.step || (s.step === "open" && phase.failed === "confirming")
                    ? "failed"
                    : "todo"
                : phase.done.includes(s.step)
                  ? "done"
                  : phase.step === s.step || (s.step === "open" && phase.step === "confirming")
                    ? "active"
                    : "todo";
            return (
              <li key={s.step} className="flex items-center gap-3">
                <StepDot state={state} n={i + 1} />
                {s.label}
              </li>
            );
          })}
        </ol>
      )}
      {phase.at === "running" && phase.hash && (
        <p className="flex items-center gap-2 text-xs text-ink-2">
          <Loader2Icon className="size-3.5 animate-spin" /> Confirming on {chain.name} ·
          <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="font-mono text-signal">
            {shortHash(phase.hash)}
          </a>
        </p>
      )}
      {phase.at === "error" && (
        <Alert variant="destructive">
          <AlertDescription>
            {phase.done?.some((d) => d === "approve-token" || d === "allow-positions") && <span className="font-medium">Approvals are in place · </span>}
            {phase.text}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}

/** The dialog's actions for each state: after opening, the next step is moving the price. */
export function PresetAction({ phase, chain, ready, testWallet, onRun, onClose }: { phase: PresetPhase; chain: ChainConfig; ready: boolean; testWallet: boolean; onRun: () => void; onClose: () => void }) {
  if (phase.at === "done")
    return (
      <>
        <Button variant="outline" onClick={onClose}>
          Done
        </Button>
        {phase.tokenId != null && (
          <Button asChild>
            <Link href={`/position/${chain.key}/${phase.tokenId}?move=1`} onClick={onClose}>
              <ArrowDownUpIcon data-icon="inline-start" /> Move the price
            </Link>
          </Button>
        )}
      </>
    );
  const busy = phase.at === "running";
  return (
    <Button onClick={onRun} disabled={!ready || busy}>
      {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
      {busy ? (testWallet ? "Signing with your test wallet…" : "Confirm in your wallet") : phase.at === "error" ? "Try again" : "Open with rules"}
    </Button>
  );
}

/** Mounted fresh each time it opens (Home renders it only while open). */
export function OpenPresetDialog({ onOpenChange, testWallet }: { onOpenChange: (o: boolean) => void; testWallet: boolean }) {
  const { address } = useAccount();
  const owner = address as Address;
  const qc = useQueryClient();
  const wallets = useWallet(owner);
  const budgets = useBudgets(owner);
  const balances = chainList.map((c, i): Balances => {
    const w = wallets[i]?.data;
    const tok = (sym: string) => w?.tokens.find((t) => t.address === c.tokens.find((x) => x.symbol === sym)!.address)?.balance ?? 0n;
    return { eth: w?.eth ?? 0n, weth: tok("WETH"), usdc: tok("USDC"), budget: budgets[i]?.data?.find((b) => b.current)?.balance ?? 0n };
  });
  const firstFunded = chainList.find((_, i) => balances[i]!.eth > 0n && (balances[i]!.weth > 0n || balances[i]!.usdc > 0n)) ?? chainList[0]!;
  const [picked, setPicked] = useState<string | null>(null);
  const chain = chainList.find((c) => c.key === (picked ?? firstFunded.key))!;
  const bal = balances[chainList.indexOf(chain)]!;
  const [phase, setPhase] = useState<PresetPhase>({ at: "idle" });

  const loads = useQuery({
    queryKey: ["pool-load", chain.id, chain.tryPools.map((p) => p.id).join(",")],
    queryFn: () => Promise.all(chain.tryPools.map((p) => poolLoad(chain.id, p.id).catch(() => null))),
    staleTime: 30_000,
  });
  const { pool, load } = pickPool(chain.tryPools, loads.data, 2);
  // no pool picked and some pool's room unknown: say so (never "full", never a skeleton forever)
  const unreadable = !pool && (loads.isError || (!!loads.data && loads.data.some((l) => l == null)));
  const slot = usePoolPrice(chain.id, pool?.id);
  const plan = pool && slot.data ? planPreset(chain, pool, slot.data.tick, bal) : null;
  // no funds on this chain: the faucet asks (a test wallet already did, on its own), or the other chain is funded
  const tf = useTestFunds(owner, { auto: testWallet });
  const now = useNow();
  const other = chainList.find((c, i) => c.id !== chain.id && balances[i]!.eth > 0n && (balances[i]!.weth > 0n || balances[i]!.usdc > 0n)) ?? null;
  const funds: PresetFunds = {
    pending: tf.pending,
    secs: tf.pending && tf.requestedAt && now ? Math.max(0, Math.round((now - tf.requestedAt) / 1000)) : null,
    onRequest: () => void tf.requestFunds(),
    other,
    failure: tf.failure,
    address: owner,
  };

  const run = async () => {
    if (!plan || !pool) return;
    const done: OpenStep[] = [];
    let current: OpenStep = "approve-token";
    setPhase({ at: "running", step: current, done });
    try {
      const r = await openWithRules({
        chain,
        owner,
        key: pool.key,
        lower: plan.lower,
        upper: plan.upper,
        amount0: plan.amount0,
        amount1: plan.amount1,
        // a test wallet's rules expire after a week without a visit (each visit renews them)
        rules: plan.rules.map((r) => ({ ...r, expiresAt: testWallet ? Math.floor(Date.now() / 1000) + TRY_RULE_TTL_S : 0 })),
        budget: plan.topUp,
        slippageBps: PRESET.slippageBps,
        expectedTick: plan.tick,
        maxDrift: pctToTicks(PRESET.maxDriftPct),
        onStep: (step, hash) => {
          const i = PRESET_STEPS.findIndex((s) => s.step === step);
          const before = i < 0 ? PRESET_STEPS : PRESET_STEPS.slice(0, i);
          before.forEach((s) => !done.includes(s.step) && done.push(s.step));
          current = step;
          setPhase({ at: "running", step, hash, done: [...done] });
        },
      });
      setPhase({ at: "done", hash: r.hash, tokenId: r.tokenId });
      for (const k of [["owned", chain.id], ["wallet", chain.id], ["budgets", chain.id], ["account"], ["pool-load", chain.id]]) void qc.invalidateQueries({ queryKey: k });
    } catch (e) {
      setPhase({ at: "error", text: explain(e), done: [...done], failed: current });
    }
  };

  const busy = phase.at === "running";
  return (
    <Dialog open onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="top-[4vh] max-h-[92vh] translate-y-0 overflow-y-auto sm:top-[8vh] sm:max-h-[84vh] sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{presetTitle(phase)}</DialogTitle>
          <DialogDescription className="sr-only">{presetLine(phase)}</DialogDescription>
        </DialogHeader>
        <PresetView
          chain={chain}
          onChain={setPicked}
          pool={pool}
          load={load}
          plan={plan}
          full={!!loads.data && !pool && !unreadable}
          unreadable={unreadable ? () => void loads.refetch() : undefined}
          phase={phase}
          testWallet={testWallet}
          funds={funds}
          onLeave={() => onOpenChange(false)}
        />
        <DialogFooter>
          <PresetAction phase={phase} chain={chain} ready={!!plan && !plan.blocked} testWallet={testWallet} onRun={run} onClose={() => onOpenChange(false)} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
