"use client";
// Follow a wallet (generation 5): one modal that never closes between steps. What to copy (its positions, its swaps,
// or both) · where copies land (a chain and its pools) · how big each copy may be and the limits · what each copy
// arms as protection · the writes the wallet needs, as a checklist that resumes where it stopped.

import { ModeLink } from "@/modes/mode-link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { copyExecutorAbi } from "@tsuneni/shared/abis/copyExecutor";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { CheckIcon, Loader2Icon, MinusIcon, XIcon } from "lucide-react";
import { InfoTip } from "@/components/marks/info-tip";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { WatchLine } from "@/components/marks/watch-line";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { type Address, type Hex, erc20Abi, formatUnits, getAddress, maxUint256, parseUnits, zeroAddress } from "viem";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { AmountText, ChainLogo, NetworkLogo, TokenLogo } from "@/components/marks/token-pair";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Stepper, StepperIndicator, StepperItem, StepperSeparator, StepperTitle, StepperTrigger } from "@/components/ui/stepper";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { usePoolPrice } from "@/features/data/hooks";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { pctFallToTicks, pctToTicks } from "@/features/position/add-rule/encode";
import { isTestWallet, useWayIn } from "@/features/try/way-in";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { positionManagerAbi, readWallet } from "@/lib/chain";
import { amount as fmtAmount, price as fmtPrice, shortHash, units } from "@/lib/format";
import { PERMIT2, permit2Abi } from "@/lib/permit2-abi";
import { signPermit2Batch } from "@/lib/permit2";
import { frameFor, priceAt } from "@/lib/price";
import { cn } from "@/lib/utils";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { chainById, chainList, DOCS_URL, explorerTx, IS_TESTNET, OTHER_MODE_URL } from "@/modes/testnet";
import type { FollowRow } from "@/lib/indexer";
import type { GlyphKind } from "@/lib/rules";
import type { ChainConfig, Pool, Token } from "@/modes/types";
import {
  COPY,
  COPY_SHORT,
  COPY_TOP_UP,
  type FollowInputArg,
  type FollowStep,
  MAX_FOLLOWS,
  PROTECT,
  RULE_SHORT,
  RULE_TOP_UP,
  SIDE,
  type StepState,
  followPools,
  STEP_GAS,
  liveAmount,
  readCopyAccess,
  readGasPrices,
} from "./follow";
import { walletTabHref } from "@/lib/address";

const STEPS = ["What", "Where", "Size", "Protect", "Sign"] as const;
type Run = FollowStep & { state: StepState; hash?: Hex };
const DAYS = [7, 30, 90] as const;
const nowS = () => Math.floor(Date.now() / 1000);

/** A test wallet's grant is 4 USDC and 0.0012 WETH: a copy defaults to a quarter of it, and all copies to all of it. */
// keyed by symbol: Testnet pairs WETH, Mainnet's pools hold native ETH (a missing default read as zero "In all")
const DEFAULT_CAP: Record<string, string> = { USDC: "1", WETH: "0.0003", ETH: "0.0003" };
const DEFAULT_TOTAL: Record<string, string> = { USDC: "4", WETH: "0.0012", ETH: "0.0012" };

type Draft = {
  positions: boolean;
  swaps: boolean;
  chainId: number;
  lpPools: string[];
  swapPool: string;
  /** swaps: also copy the leader's swaps on the other chain into this chain's pool */
  alsoOther: boolean;
  cap: Record<string, string>;
  total: Record<string, string>;
  day: Record<string, string>;
  sharePct: string;
  side: "both" | "buys" | "sells";
  perDay: string;
  slippagePct: string;
  driftPct: string;
  cooldownMin: string;
  minValue: string;
  days: (typeof DAYS)[number];
  protect: "none" | "keep" | "exit";
  fallPct: string;
  risePct: string;
};

/** A pool a copy can run in: the CopyExecutor pulls both tokens through Permit2, which takes ERC-20 tokens only, so it
 *  refuses a pool whose currency0 is native ETH (BadRule 16). */
const copyable = (p: Pool) => p.key.currency0 !== zeroAddress;
/** Whether any chain of this mode has a pool a copy can run in (every Mainnet pool is native ETH/USDC today). */
const anyCopyable = () => chainList.some((c) => c.copyExecutor && followPools(c).some(copyable));

/** What a copy starts on: what the leader does. A wallet with open positions is copied as an LP, one with none (or
 *  opened from the traders' board) by its swaps. */
export type CopyKind = "positions" | "swaps";

function draftFor(chain: ChainConfig, leaderPools: Map<string, number>, test: boolean, prefer?: CopyKind): Draft {
  const pools = followPools(chain).filter(copyable);
  const lp = (prefer ?? ([...leaderPools.values()].some((n) => n > 0) ? "positions" : "swaps")) === "positions";
  // the pools the leader holds positions in come first; with none, the first pool a copy can run in
  const held = pools.filter((p) => (leaderPools.get(p.id.toLowerCase()) ?? 0) > 0).map((p) => p.id);
  const tokens = chain.tokens.filter((t) => DEFAULT_CAP[t.symbol]);
  const by = (m: Record<string, string>) => Object.fromEntries(tokens.map((t) => [t.address.toLowerCase(), m[t.symbol]!]));
  return {
    positions: lp,
    swaps: !lp,
    chainId: chain.id,
    lpPools: held.length ? held : pools[0] ? [pools[0].id] : [],
    swapPool: (pools[0] ?? followPools(chain)[0]!).id,
    alsoOther: false,
    cap: by(DEFAULT_CAP),
    total: by(DEFAULT_TOTAL),
    day: by(DEFAULT_TOTAL),
    sharePct: "100",
    side: "both",
    perDay: "12",
    slippagePct: "1",
    driftPct: "1",
    cooldownMin: "0",
    minValue: "0.25",
    days: test ? 7 : 30,
    protect: "none",
    fallPct: "5",
    risePct: "10",
  };
}

const parse = (s: string | undefined, decimals: number) => {
  try {
    return s && s.trim() ? parseUnits(s.trim(), decimals) : 0n;
  } catch {
    return -1n;
  }
};

function words(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  if (/reject|denied|declined/i.test(m)) return "You declined in your wallet. Nothing past the last ticked step was sent.";
  const code = /BadRule\((\d+)\)|BadRule.*?(\d+)/.exec(m);
  if (code) return `The contract refused this follow (BadRule ${code[1] ?? code[2]}).`;
  return m.split("\n")[0]!.slice(0, 200);
}

/** A pickable card for step 1: one line for what it copies, one for what it can't. */
function KindCard({ on: picked, onChange, icon, title, line, cant, disabled }: { on: boolean; onChange: (v: boolean) => void; icon: React.ReactNode; title: string; line: string; cant: string; disabled?: boolean }) {
  // under the wall (no pool takes a copy) the cards say what copying is, dimmed, unpicked and without the fine print
  const on = picked && !disabled;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        "flex w-full items-start gap-3 rounded-lg border p-3.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-55",
        on ? "border-signal/50 bg-signal-soft" : !disabled && "hover:bg-muted/60",
      )}
    >
      <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md", on ? "bg-signal-fill text-white" : "bg-muted text-ink-2")}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        <span className="mt-0.5 block text-sm text-ink-2">{line}</span>
        {!disabled && <span className="mt-1 block text-xs text-ink-3">{cant}</span>}
      </span>
      <span className={cn("mt-1 flex size-4 shrink-0 items-center justify-center rounded-[4px] border", on ? "border-signal-fill bg-signal-fill text-white" : "border-line-strong")} aria-hidden>
        {on && <CheckIcon className="size-3" />}
      </span>
    </button>
  );
}

function TokenAmount({ id, token, value, onChange, invalid, label }: { id: string; token: Token; value: string; onChange: (v: string) => void; invalid?: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2 rounded-md border px-2.5 focus-within:ring-2 focus-within:ring-ring" data-invalid={invalid || undefined}>
      <TokenLogo token={token} size={16} />
      <Input id={id} aria-label={label} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} className="num h-9 border-0 px-0 shadow-none focus-visible:ring-0" aria-invalid={invalid || undefined} />
      <span className="shrink-0 text-xs text-ink-3">{token.symbol}</span>
    </div>
  );
}

/** The size step's one big amount, in the quote token with its logo (the other token's figure follows at today's price). */
function BigAmount({ id, token, value, onChange, invalid }: { id: string; token: Token; value: string; onChange: (v: string) => void; invalid?: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-sunken px-3 py-2 focus-within:ring-2 focus-within:ring-ring" data-invalid={invalid || undefined}>
      <Input
        id={id}
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="num-display h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-2xl shadow-none focus-visible:ring-0 md:text-2xl dark:bg-transparent"
        aria-invalid={invalid || undefined}
      />
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-sm font-medium">
        <TokenLogo token={token} size={18} />
        {token.symbol}
      </span>
    </div>
  );
}

/** A plain decimal string (never "3e-7", which parseUnits refuses), rounded to three significant figures. */
const plain = (x: number, decimals: number) => {
  const s = Number(x.toPrecision(3)).toFixed(Math.min(decimals, 12));
  return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
};

/** Edit: a leader's live follows on one chain, as the draft they were saved with (kinds, chain and pools stay). */
function draftFromFollows(follows: FollowRow[], test: boolean): Draft {
  const chain = chainById(follows[0]!.chainId)!;
  const base = draftFor(chain, new Map(), test);
  const lp = follows.filter((f) => f.action === COPY.LP);
  const sw = follows.find((f) => f.action === COPY.SWAP);
  const first = sw ?? lp[0]!;
  const pool = followPools(chain).find((p) => p.id.toLowerCase() === (first.pool ?? "").toLowerCase());
  const key = pool?.key;
  const cap: Record<string, string> = { ...base.cap };
  const day: Record<string, string> = { ...base.day };
  const t0 = key ? chain.tokens.find((t) => t.address.toLowerCase() === key.currency0.toLowerCase()) : undefined;
  const t1 = key ? chain.tokens.find((t) => t.address.toLowerCase() === key.currency1.toLowerCase()) : undefined;
  const fmtRaw = (raw: string | null, t: Token | undefined) => (t && raw ? String(Number(raw) / 10 ** t.decimals) : "0");
  if (t0) cap[t0.address.toLowerCase()] = fmtRaw(first.cap0, t0);
  if (t1) cap[t1.address.toLowerCase()] = fmtRaw(first.cap1, t1);
  if (sw && t0) day[t0.address.toLowerCase()] = fmtRaw(sw.dayCap0, t0);
  if (sw && t1) day[t1.address.toLowerCase()] = fmtRaw(sw.dayCap1, t1);
  const frame = key ? frameFor(chain, key.currency0, key.currency1) : undefined;
  const pctOf = (ticks: number | null) => (ticks ? String(Math.round((1.0001 ** ticks - 1) * 1000) / 10) : "0");
  const fallOf = (ticks: number | null) => (ticks ? String(Math.round((1 - 1.0001 ** -ticks) * 1000) / 10) : "0");
  const left = first.expiresAt && first.expiresAt !== "0" ? (Number(first.expiresAt) - Date.now() / 1000) / 86_400 : 30;
  const side = !sw || sw.side === SIDE.BOTH ? "both" : (() => {
    const sells = sw.side === SIDE.SELLS_0 ? key?.currency0 : key?.currency1;
    return frame && sells?.toLowerCase() === frame.quote.address.toLowerCase() ? "buys" : "sells";
  })();
  return {
    ...base,
    positions: lp.length > 0,
    swaps: !!sw,
    chainId: chain.id,
    lpPools: lp.map((f) => followPools(chain).find((p) => p.id.toLowerCase() === (f.pool ?? "").toLowerCase())?.id).filter(Boolean) as string[],
    swapPool: sw ? (followPools(chain).find((p) => p.id.toLowerCase() === (sw.pool ?? "").toLowerCase())?.id ?? base.swapPool) : base.swapPool,
    alsoOther: follows.some((f) => f.action === COPY.SWAP && f.sourceChainId != null && f.sourceChainId !== f.chainId),
    cap,
    day,
    sharePct: sw ? String((sw.shareBps ?? 10_000) / 100) : lp[0]?.shareBps ? String(lp[0].shareBps / 100) : "100",
    side,
    perDay: String(first.maxPerDay ?? 12),
    slippagePct: String((first.slippageBps ?? 100) / 100),
    driftPct: pctOf(first.maxDrift),
    cooldownMin: String(Math.round((sw?.interval ?? 0) / 60)),
    days: (DAYS.find((x) => x >= left) ?? 90) as Draft["days"],
    protect: first.protect === PROTECT.KEEP ? "keep" : first.protect === PROTECT.EXIT ? "exit" : "none",
    fallPct: frame?.inverted ? fallOf(first.aboveTicks) : fallOf(first.belowTicks),
    risePct: frame?.inverted ? pctOf(first.belowTicks) : pctOf(first.aboveTicks),
  };
}

export function FollowDialog({ leader, leaderPools, onClose, edit, prefer }: { leader: Address; leaderPools: Map<string, number>; onClose: () => void; edit?: FollowRow[]; prefer?: CopyKind }) {
  const qc = useQueryClient();
  const wayIn = useWayIn();
  const { address: me, connector } = useConnectedWallet();
  const test = isTestWallet(connector);
  const startChain =
    chainList.find((c) => c.copyExecutor && followPools(c).some((p) => copyable(p) && leaderPools.has(p.id.toLowerCase()))) ??
    chainList.find((c) => c.copyExecutor && followPools(c).some(copyable)) ??
    chainList.find((c) => c.copyExecutor) ??
    chainList[0]!;
  const [d, setD] = useState<Draft>(() => (edit?.length ? draftFromFollows(edit, test) : draftFor(startChain, leaderPools, test, prefer)));
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  // an edit starts at the sizes: what it copies, and where, stay as saved
  const firstStep = edit?.length ? 3 : 1;
  const [step, setStep] = useState(firstStep);
  const [more, setMore] = useState(false);
  const [steps, setSteps] = useState<Run[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ hash: Hex; n: number } | null>(null);

  const chain = chainById(d.chainId)!;
  const other = chainList.find((c) => c.id !== chain.id);
  const pools = followPools(chain);
  const swapPool = pools.find((p) => p.id === d.swapPool) ?? pools[0]!;
  const lpPools = pools.filter((p) => d.lpPools.includes(p.id));
  const keyPool = d.swaps ? swapPool : (lpPools[0] ?? pools[0]!);
  const frame = frameFor(chain, keyPool.key.currency0, keyPool.key.currency1)!;
  const slot = usePoolPrice(chain.id, keyPool.id);
  const price = slot.data ? priceAt(frame, slot.data.tick) : null;
  const pairTokens = [frame.quote, frame.base];
  const access = useQuery({ queryKey: ["copy-access", chain.id, me], queryFn: () => readCopyAccess(chain, me!), enabled: !!me && !!chain.copyExecutor, staleTime: 10_000 });
  // the follower's own balances on this chain (the same query the portfolio reads), shown beside the sizes
  const wallet = useQuery({ queryKey: ["wallet", chain.id, me?.toLowerCase()], queryFn: () => readWallet(chain, me!), enabled: !!me, staleTime: 10_000 });
  const balanceOf = (t: Token) => wallet.data?.tokens.find((x) => x.address.toLowerCase() === t.address.toLowerCase())?.balance;

  // ----- what the draft means in the contract's words
  const sellsQuote = d.side === "buys"; // buying the base token sells the quote
  const sellToken = d.side === "both" ? null : sellsQuote ? frame.quote : frame.base;
  const capOf = (t: Token) => parse(d.cap[t.address.toLowerCase()], t.decimals);
  const totalOf = (t: Token) => parse(d.total[t.address.toLowerCase()], t.decimals);
  const dayOf = (t: Token) => parse(d.day[t.address.toLowerCase()], t.decimals);
  // one big amount in the quote token sets both tokens' figures: the base token's is its worth at today's price (More
  // options sets each token on its own)
  const qKey = frame.quote.address.toLowerCase();
  const bKey = frame.base.address.toLowerCase();
  const withBase = (rec: Record<string, string>, v: string) => {
    const n = Number(v);
    return { ...rec, [qKey]: v, [bKey]: price && n > 0 && Number.isFinite(n) ? plain(n / price, frame.base.decimals) : rec[bKey] ?? "" };
  };
  const swapTokens = d.side === "both" ? pairTokens : [sellToken!];
  const used = [...new Set([...(d.positions ? pairTokens.filter((t) => capOf(t) > 0n) : []), ...(d.swaps ? swapTokens : [])])];
  const share = Number(d.sharePct);
  const slip = Number(d.slippagePct);
  const drift = Number(d.driftPct);
  const perDay = Number(d.perDay);
  const fall = Number(d.fallPct);
  const rise = Number(d.risePct);
  const minValueQuote = Number(d.minValue);

  const problems: string[] = [];
  if (!chain.copyExecutor) problems.push(`Copy trading isn't deployed on ${chain.name} yet`);
  if (me && me.toLowerCase() === leader.toLowerCase()) problems.push("That's your own wallet");
  if (!d.positions && !d.swaps) problems.push("Pick what to copy");
  // the CopyExecutor pulls both tokens through Permit2, which native ETH has no allowance for (it refuses such pools)
  const nativeIn = [...(d.positions ? lpPools : []), ...(d.swaps ? [swapPool] : [])].filter((p) => p.key.currency0 === zeroAddress);
  if (nativeIn.length) problems.push(`Copies can't run in ETH pools yet: they need WETH`);
  if (d.positions && !lpPools.length) problems.push("Pick at least one pool for positions");
  const nFollows = (d.positions ? lpPools.length : 0) + (d.swaps ? (d.alsoOther && other?.copyExecutor ? 2 : 1) : 0);
  if (access.data && access.data.live + nFollows > MAX_FOLLOWS) problems.push(`At most ${MAX_FOLLOWS} live follows a wallet: ${access.data.live} already`);
  const sizeProblems: Record<string, string> = {};
  for (const t of pairTokens) {
    const k = t.address.toLowerCase();
    const c = capOf(t);
    const tot = totalOf(t);
    const needed = (d.positions && c > 0n) || (d.swaps && swapTokens.includes(t));
    if (c < 0n || tot < 0n || dayOf(t) < 0n) sizeProblems[k] = "Not a number";
    else if (d.swaps && swapTokens.includes(t) && c === 0n) sizeProblems[k] = `Swaps need a cap in ${t.symbol}`;
    else if (needed && tot < c) sizeProblems[k] = `"In all" is less than one copy: raise it to at least ${formatUnits(c, t.decimals)} ${t.symbol}`;
  }
  if (d.positions && pairTokens.every((t) => capOf(t) <= 0n)) sizeProblems.positions = "Set a cap in at least one token";
  if (!(share > 0 && share <= 100)) sizeProblems.share = "Between 1% and 100%";
  if (!(slip > 0 && slip <= 50)) sizeProblems.slip = "Above 0 and at most 50%";
  if (!(drift > 0 && drift <= 50)) sizeProblems.drift = "Above 0 and at most 50%";
  if (!(perDay >= 1 && perDay <= 1000 && Number.isInteger(perDay))) sizeProblems.perDay = "A whole number from 1";
  if (d.positions && !(minValueQuote >= 0)) sizeProblems.minValue = "Zero or more";
  const protectProblem = d.protect === "exit" && !(fall > 0 && fall < 100) && !(rise > 0) ? "Set a fall, a rise or both" : d.protect === "exit" && (fall >= 100 || fall < 0 || rise < 0) ? "A fall under 100%" : null;

  // the follows, in the contract's words
  const entries = (): { input: FollowInputArg; poolId: string; source: number }[] => {
    const until = nowS() + d.days * 86_400;
    const ticksFall = fall > 0 ? pctFallToTicks(fall) : 0;
    const ticksRise = rise > 0 ? pctToTicks(rise) : 0;
    // in an inverted frame (USDC is currency0) the base's price falling is the tick rising
    const belowTicks = d.protect !== "exit" ? 0 : frame.inverted ? ticksRise : ticksFall;
    const aboveTicks = d.protect !== "exit" ? 0 : frame.inverted ? ticksFall : ticksRise;
    const common = {
      payout: 0,
      slippageBps: Math.round(slip * 100),
      maxPerDay: perDay,
      expiresAt: until,
      maxDrift: pctToTicks(drift),
      leader,
      dayCap0: 0n,
      dayCap1: 0n,
      belowTicks,
      aboveTicks,
      minValue0: 0n,
    };
    const caps = (key: typeof keyPool.key, of: (t: Token) => bigint) => {
      const t0 = pairTokens.find((t) => t.address.toLowerCase() === key.currency0.toLowerCase())!;
      const t1 = pairTokens.find((t) => t.address.toLowerCase() === key.currency1.toLowerCase())!;
      return [of(t0), of(t1)] as const;
    };
    const out: { input: FollowInputArg; poolId: string; source: number }[] = [];
    if (d.positions)
      for (const p of lpPools) {
        const [cap0, cap1] = caps(p.key, capOf);
        // the smallest copy worth its gas, in currency0 (the quote converted at today's price when currency0 is the base)
        const q0 = frame.inverted ? minValueQuote : price ? minValueQuote / price : 0;
        const t0 = frame.inverted ? frame.quote : frame.base;
        out.push({ poolId: p.id, source: chain.id, input: {
          ...common,
          action: COPY.LP,
          side: SIDE.BOTH,
          shareBps: share >= 100 ? 0 : Math.round(share * 100),
          interval: 0,
          sourceChainId: 0n,
          pool: p.key,
          cap0,
          cap1,
          protect: d.protect === "keep" ? PROTECT.KEEP : d.protect === "exit" ? PROTECT.EXIT : PROTECT.NONE,
          minValue0: q0 > 0 ? parseUnits(q0.toFixed(t0.decimals > 8 ? 12 : 6), t0.decimals) : 0n,
        } });
      }
    if (d.swaps) {
      const [cap0, cap1] = caps(swapPool.key, (t) => (swapTokens.includes(t) ? capOf(t) : 0n));
      const [day0, day1] = caps(swapPool.key, (t) => (swapTokens.includes(t) ? dayOf(t) : 0n));
      const side = !sellToken ? SIDE.BOTH : sellToken.address.toLowerCase() === swapPool.key.currency0.toLowerCase() ? SIDE.SELLS_0 : SIDE.SELLS_1;
      const swap = {
        ...common,
        action: COPY.SWAP,
        side,
        shareBps: Math.round(share * 100),
        interval: Math.round(Number(d.cooldownMin || "0") * 60),
        pool: swapPool.key,
        cap0,
        cap1,
        dayCap0: day0,
        dayCap1: day1,
        protect: d.protect === "exit" ? PROTECT.EXIT : PROTECT.NONE,
      };
      out.push({ poolId: swapPool.id, source: chain.id, input: { ...swap, sourceChainId: 0n } });
      if (d.alsoOther && other) out.push({ poolId: swapPool.id, source: other.id, input: { ...swap, sourceChainId: BigInt(other.id) } });
    }
    return out;
  };
  const inputs = () => entries().map((e) => e.input);
  /** Edit: each saved follow with its new settings (matched on kind, pool and source chain). */
  const edits = () =>
    (edit ?? []).map((f) => {
      const e = entries().find((x) => x.input.action === f.action && x.poolId.toLowerCase() === (f.pool ?? "").toLowerCase() && x.source === (f.sourceChainId ?? f.chainId));
      return { id: BigInt(f.followId), input: e?.input };
    });

  // ----- the writes, from what the wallet has already given
  const plan = (): FollowStep[] => {
    const a = access.data!;
    const ce = chain.copyExecutor!;
    const now = nowS();
    const until = now + d.days * 86_400;
    const out: FollowStep[] = [];
    const ruleSells = d.swaps && d.protect === "exit";
    for (const t of used) {
      const need = totalOf(t);
      const toP2 = a.toPermit2[t.address.toLowerCase()] ?? 0n;
      // the ERC-20 approval to Permit2 covers every spender's allowance on top of this one
      const already = liveAmount(a.allowance[t.address.toLowerCase()], now) + (ruleSells ? liveAmount(a.ruleAllowance[t.address.toLowerCase()], now) : 0n);
      if (toP2 < already + need * (ruleSells ? 2n : 1n)) out.push({ key: `p2-${t.address}`, kind: "permit2", chain, token: t, label: `Approve ${t.symbol} for Permit2 (once)` });
    }
    // a new follow adds its total to what other follows may already use; an edit raises the allowance to the total
    const list = used
      .map((t) => ({ token: t, amount: edit?.length ? totalOf(t) - liveAmount(a.allowance[t.address.toLowerCase()], now) : totalOf(t) }))
      .filter((x) => x.amount > 0n);
    const words = list.map((x) => `${units(x.amount, x.token.decimals, 4)} ${x.token.symbol}`).join(" + ");
    if (list.length) out.push({ key: "allow-copy", kind: "allow", chain, spender: ce, tokens: list, until, label: `Let copies use up to ${words} in all` });
    if (ruleSells && list.length)
      out.push({ key: "allow-rule", kind: "allow", chain, spender: chain.executor, tokens: list, until, label: `Let each copy's exit sell what it bought, up to ${words}` });
    if (d.positions && !a.approved) out.push({ key: "approve-copy", kind: "approve-all", chain, operator: ce, label: "Let a copy close when they close theirs" });
    if (d.positions && d.protect !== "none" && !a.ruleApproved) out.push({ key: "approve-rule", kind: "approve-all", chain, operator: chain.executor, label: "Let your protection rules act on each copy" });
    if (d.protect !== "none" && a.ruleBudget < RULE_SHORT) out.push({ key: "rule-budget", kind: "rule-budget", chain, value: RULE_TOP_UP, label: `Top up your rules' gas budget with ${units(RULE_TOP_UP, 18, 2)} ETH` });
    const topUp = a.budget < COPY_SHORT + a.owed ? COPY_TOP_UP + a.owed : 0n;
    if (edit?.length) {
      if (topUp > 0n) out.push({ key: "copy-budget", kind: "copy-budget", chain, value: topUp, label: `Top up your copy budget with ${units(topUp, 18, 2)} ETH` });
      for (const x of edits()) if (x.input) out.push({ key: `edit-${x.id}`, kind: "edit", chain, id: x.id, input: x.input, label: `Save follow #${x.id}` });
      return out;
    }
    out.push({
      key: "follow",
      kind: "follow",
      chain,
      inputs: inputs(),
      value: topUp,
      label: `Start copying ${shortHash(leader)}${nFollows > 1 ? ` (${nFollows} copy settings: one per pool and kind)` : ""}${topUp > 0n ? ` with ${units(topUp, 18, 2)} ETH of copy budget` : ""}`,
    });
    return out;
  };

  const running = steps?.some((s) => s.state === "active") ?? false;
  const run = async () => {
    if (!me || !access.data) return;
    setError(null);
    let list: Run[] = steps ?? plan().map((s) => ({ ...s, state: "todo" as StepState }));
    setSteps(list);
    const mark = (key: string, state: StepState, hash?: Hex) => {
      list = list.map((s) => (s.key === key ? { ...s, state, hash: hash ?? s.hash } : s));
      setSteps(list);
    };
    try {
      await onChain(chain.id);
    } catch (e) {
      setError(words(e));
      return;
    }
    for (const s of list) {
      if (s.state === "done") continue;
      mark(s.key, "active");
      try {
        let hash: Hex;
        if (s.kind === "permit2") {
          hash = await writeContract(wagmiConfig, { address: s.token.address, abi: erc20Abi, functionName: "approve", args: [PERMIT2, maxUint256], chainId: chain.id });
        } else if (s.kind === "allow") {
          const { batch, batchSig } = await signPermit2Batch(chain.id, me, s.spender, s.tokens.map((x) => ({ token: x.token.address, amount: x.amount })), s.until);
          hash = await writeContract(wagmiConfig, { address: PERMIT2, abi: permit2Abi, functionName: "permit", args: [me, batch, batchSig], chainId: chain.id });
        } else if (s.kind === "approve-all") {
          hash = await writeContract(wagmiConfig, { address: chain.positionManager, abi: positionManagerAbi, functionName: "setApprovalForAll", args: [s.operator, true], chainId: chain.id });
        } else if (s.kind === "rule-budget") {
          const call = { address: chain.executor, abi: executorAbi, functionName: "topUp", args: [], value: s.value, chainId: chain.id } as const;
          hash = await writeContract(wagmiConfig, { ...call, gas: await executorGas(call) });
        } else if (s.kind === "copy-budget") {
          const call = { address: chain.copyExecutor!, abi: copyExecutorAbi, functionName: "topUp", args: [], value: s.value, chainId: chain.id } as const;
          hash = await writeContract(wagmiConfig, { ...call, gas: await executorGas(call) });
        } else if (s.kind === "edit") {
          // rebuilt now, so the expiry counts from this moment
          const input = edits().find((x) => x.id === s.id)?.input ?? s.input;
          const call = { address: chain.copyExecutor!, abi: copyExecutorAbi, functionName: "editFollow", args: [s.id, input], chainId: chain.id } as const;
          hash = await writeContract(wagmiConfig, { ...call, gas: await executorGas(call) });
        } else {
          // the inputs are built now, at send time: the expiry counts from this moment
          const call = { address: chain.copyExecutor!, abi: copyExecutorAbi, functionName: "follow", args: [inputs()], value: s.value, chainId: chain.id } as const;
          hash = await writeContract(wagmiConfig, { ...call, gas: await executorGas(call) });
        }
        const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
        if (receipt.status !== "success") throw new Error("The transaction reverted on-chain.");
        mark(s.key, "done", hash);
        if (s.kind === "follow" || (s.kind === "edit" && list.every((x) => x.state === "done"))) {
          setSaved({ hash, n: s.kind === "follow" ? s.inputs.length : list.filter((x) => x.kind === "edit").length });
          void refreshWhenIndexed(qc, chain.id, receipt.blockNumber, [["account"], ["copy-access"], ["leader"]]);
        }
      } catch (e) {
        mark(s.key, "failed");
        setError(`${s.label}: ${words(e)} The ticked steps are done; Try again picks up here.`);
        return;
      }
    }
  };

  const goSign = () => {
    setSteps(null);
    setError(null);
    setStep(5);
  };

  const stepBlocked =
    step === 1 ? !anyCopyable() || (!d.positions && !d.swaps) : step === 2 ? (d.positions && !lpPools.length) || (d.swaps && !copyable(swapPool)) || !chain.copyExecutor : step === 3 ? Object.keys(sizeProblems).length > 0 : step === 4 ? !!protectProblem : false;
  const busy = running;
  // what's left to sign, and an upper bound on its network gas at today's fees (gas ceilings from real calls, plus the
  // chain's own bound on each transaction's L1 data fee)
  const toSign: FollowStep[] = steps ? steps.filter((s) => s.state !== "done") : access.data && step === 5 && !problems.length ? plan() : [];
  const left = toSign.length;
  const gasPrices = useQuery({ queryKey: ["gas-prices", chain.id], queryFn: () => readGasPrices(chain), enabled: step === 5 && !saved, staleTime: 30_000 });
  const gasBound =
    gasPrices.data && toSign.length
      ? toSign.reduce(
          (t, s) => t + (s.kind === "follow" ? STEP_GAS.follow * BigInt(Math.max(1, s.inputs.length)) : s.kind === "edit" ? STEP_GAS.edit : STEP_GAS.other) * gasPrices.data.perGas + gasPrices.data.l1PerTx,
          0n,
        )
      : null;
  // each step's content takes the focus (not the stepper's first pill, whose ring stayed on "1 What" through step 5)
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bodyRef.current?.focus({ preventScroll: true });
  }, [step, saved]);
  const who = <span className="font-mono">{shortHash(getAddress(leader))}</span>;
  const close = () => !busy && onClose();
  const until = new Date((nowS() + d.days * 86_400) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

  // ----- the sentence the Sign step reads back
  const sizeWords = (t: Token) => `${d.cap[t.address.toLowerCase()] || "0"} ${t.symbol}`;
  const readBack = [
    d.positions ? `Open each position ${shortHash(leader)} opens in ${lpPools.map((p) => p.label).join(", ")} on ${chain.name}, up to ${pairTokens.filter((t) => capOf(t) > 0n).map(sizeWords).join(" + ")} a copy, and close it when they close theirs` : null,
    d.swaps
      ? `${d.side === "both" ? "Copy each swap" : d.side === "buys" ? `Copy each buy of ${frame.base.symbol}` : `Copy each sale of ${frame.base.symbol}`} at ${d.sharePct}% of their size in ${swapPool.label}, up to ${swapTokens.map(sizeWords).join(" or ")} a copy${d.alsoOther && other ? `, from ${chain.name} and ${other.name}` : ""}`
      : null,
  ].filter(Boolean) as string[];

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent
        className="max-h-[92vh] sm:top-[8vh] sm:max-h-[84vh] sm:translate-y-0 sm:max-w-[560px]"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          bodyRef.current?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          <DialogTitle>{edit?.length ? saved ? "Copy settings saved" : <>Edit copying · {who}</> : saved ? <>Copying {who}</> : <>Copy {who}</>}</DialogTitle>
          {/* the line says what following is once, on the first step (screen readers keep it on every step) */}
          <DialogDescription className={cn(!saved && step !== firstStep && "sr-only")}>
            {saved
              ? "Copies start within a minute of their next move. Each lands in your wallet with its three transactions in Activity."
              : "What they do on Uniswap, done in your own wallet about a second later, sized to your limits."}
          </DialogDescription>
        </DialogHeader>

        {/* the steps stay in view while a long step scrolls under them */}
        {!saved && (
          <Stepper value={step} onValueChange={(s) => !busy && s < step && setStep(s)} className="sticky -top-4 z-20 -mx-4 border-b bg-popover px-4 py-2 data-[orientation=horizontal]:w-[calc(100%+2rem)]">
            {STEPS.map((name, i) => (
              <StepperItem key={name} step={i + 1} completed={step > i + 1} disabled={busy || i + 1 > step || i + 1 < firstStep} className="not-last:flex-1">
                <StepperTrigger className="gap-2">
                  <StepperIndicator />
                  {/* phones name only the step you are on */}
                  <StepperTitle className={cn("text-xs", i + 1 === step ? "block" : "hidden sm:block")}>{name}</StepperTitle>
                </StepperTrigger>
                {i < STEPS.length - 1 && <StepperSeparator />}
              </StepperItem>
            ))}
          </Stepper>
        )}

        <div ref={bodyRef} tabIndex={-1} role="group" aria-label={saved ? "Saved" : `Step ${step} of ${STEPS.length}: ${STEPS[step - 1]}`} className="outline-none">
        {saved ? (
          <div className="flex flex-col gap-2 rounded-md bg-up-soft p-4 text-sm">
            <p className="font-medium text-up">
              {saved.n} follow{saved.n === 1 ? "" : "s"} saved on {chain.name}
            </p>
            <a href={explorerTx(chain.id, saved.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal-ink hover:underline">
              <span className="font-mono">{shortHash(saved.hash)}</span> on {chain.name}&apos;s explorer
            </a>
          </div>
        ) : step === 1 ? (
          <div className="flex flex-col gap-2.5">
            {/* the wall before the choice: no pool here takes a copy yet (every Mainnet pool holds native ETH) */}
            {!anyCopyable() && (
              <Alert>
                <AlertTitle>Copies can&apos;t run on {IS_TESTNET ? "Testnet" : "Mainnet"} yet</AlertTitle>
                <AlertDescription>
                  {/* the contract's reason (Permit2 takes ERC-20 tokens only) is in How copying works */}
                  <p>Every pool here is native&nbsp;ETH, and copies need&nbsp;WETH.</p>
                  <p className="flex flex-wrap gap-x-3">
                    {!IS_TESTNET && (
                      <ModeLink to="testnet" href="/copy?kind=traders" className="text-signal-ink hover:underline">
                        Copy a trader on Testnet
                      </ModeLink>
                    )}
                    <a href={`${DOCS_URL}/docs/guide/follow`} target="_blank" rel="noreferrer" className="text-signal-ink hover:underline">
                      How copying works ↗
                    </a>
                  </p>
                </AlertDescription>
              </Alert>
            )}
            <KindCard
              on={d.positions}
              onChange={(v) => set({ positions: v, protect: !v && d.protect === "keep" ? "none" : d.protect })}
              disabled={!anyCopyable()}
              icon={<RuleGlyph kind="copy-lp" className="text-current" />}
              title="Their positions"
              line="When they open a position, the same range opens in your wallet. When they close it, yours closes."
              cant="In the pools you pick, on the chain they open it."
            />
            <KindCard
              on={d.swaps}
              onChange={(v) => set({ swaps: v })}
              disabled={!anyCopyable()}
              icon={<RuleGlyph kind="copy-swap" className="text-current" />}
              title="Their swaps"
              line="When they buy or sell, you trade a share of it in a pool you pick, never far from the price they got."
              cant="Not seen: swaps paid in native ETH, and the middle legs of a multi-hop route."
            />
          </div>
        ) : step === 2 ? (
          <div className="flex flex-col gap-4">
            <Field>
              <FieldLabel>Copies land on</FieldLabel>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={String(d.chainId)}
                onValueChange={(v) => {
                  if (!v) return;
                  const c = chainById(Number(v))!;
                  setD(draftFor(c, leaderPools, test));
                  setD((x) => ({ ...x, positions: d.positions, swaps: d.swaps }));
                }}
                className="w-full"
              >
                {chainList.map((c) => (
                  <ToggleGroupItem key={c.id} value={String(c.id)} disabled={!c.copyExecutor} className="flex-1 gap-1.5 text-xs">
                    <NetworkLogo chain={c} size={12} /> {c.name.replace(" Sepolia", "")}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
            {d.positions && (
              <Field>
                <FieldLabel>Positions in these pools</FieldLabel>
                <div className="flex flex-wrap gap-2">
                  {pools.map((p) => {
                    const ok = copyable(p);
                    const on = ok && d.lpPools.includes(p.id);
                    const n = leaderPools.get(p.id.toLowerCase()) ?? 0;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        disabled={!ok}
                        title={ok ? undefined : "Copies can't run in ETH pools yet: they need WETH"}
                        onClick={() => set({ lpPools: on ? d.lpPools.filter((x) => x !== p.id) : [...d.lpPools, p.id] })}
                        className={cn(
                          "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
                          on ? "border-signal/60 bg-signal-soft" : ok && "hover:bg-muted",
                        )}
                      >
                        {on && <CheckIcon className="size-3 text-signal-ink" />}
                        {p.label}
                        {n > 0 && <span className="text-ink-3">· they hold {n}</span>}
                        {!ok && <span className="text-ink-3">· can&apos;t copy yet (ETH)</span>}
                      </button>
                    );
                  })}
                </div>
                <FieldDescription>A position they open in another pool is skipped, never copied somewhere else.</FieldDescription>
              </Field>
            )}
            {d.swaps && (
              <Field>
                <FieldLabel>Swaps trade in</FieldLabel>
                <ToggleGroup type="single" variant="outline" size="sm" value={swapPool.id} onValueChange={(v) => v && set({ swapPool: v })} className="flex-wrap justify-start">
                  {pools.map((p) => (
                    <ToggleGroupItem key={p.id} value={p.id} disabled={!copyable(p)} className="text-xs">
                      {p.label}
                      {!copyable(p) && <span className="text-ink-3">· can&apos;t copy yet (ETH)</span>}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                {other?.copyExecutor && (
                  <label className="mt-1 flex cursor-pointer items-center gap-2 text-sm text-ink-2">
                    <Switch checked={d.alsoOther} onCheckedChange={(v) => set({ alsoOther: v })} />
                    Also copy their swaps on <ChainLogo chain={other} size={12} /> {other.name}
                  </label>
                )}
                <FieldDescription>
                  Any swap they make on {chain.name}
                  {d.alsoOther && other ? ` or ${other.name}` : ""} is copied in this pool, only while its price is within your drift of theirs.
                </FieldDescription>
              </Field>
            )}
          </div>
        ) : step === 3 ? (
          <div className="flex flex-col gap-4">
            <Field data-invalid={!!sizeProblems.positions || !!sizeProblems[qKey] || !!sizeProblems[bKey] || undefined}>
              <FieldLabel htmlFor="cap-big">Each copy, at most</FieldLabel>
              <BigAmount
                id="cap-big"
                token={frame.quote}
                value={d.cap[qKey] ?? ""}
                onChange={(v) => {
                  // a larger copy carries "In all" up with it (four copies' worth, the default), never down
                  const cap = withBase(d.cap, v);
                  const total = { ...d.total };
                  for (const t of pairTokens) {
                    const k = t.address.toLowerCase();
                    if (Number(cap[k] || 0) > Number(total[k] || 0)) total[k] = plain(Number(cap[k]) * 4, t.decimals);
                  }
                  set({ cap, total });
                }}
                invalid={!!sizeProblems[qKey]}
              />
              {sizeProblems.positions ? (
                <FieldError>{sizeProblems.positions}</FieldError>
              ) : (
                pairTokens.map((t) => sizeProblems[t.address.toLowerCase()] && <FieldError key={t.address}>{`${t.symbol}: ${sizeProblems[t.address.toLowerCase()]}`}</FieldError>)
              )}
              <FieldDescription className="flex items-center gap-1.5">
                <span>
                  <AmountText size={11} text={`and ${d.cap[bKey] || "0"} ${frame.base.symbol}`} />
                </span>
                {!me && <span className="text-ink-3">· connect a wallet to see your balances</span>}
                {me && wallet.data && (
                  <span className="text-ink-3">
                    · you have{" "}
                    {pairTokens
                      .map((t) => `${fmtAmount(Number(formatUnits(balanceOf(t) ?? 0n, t.decimals)))} ${t.symbol}`)
                      .join(" and ")}{" "}
                    on {chain.name}
                  </span>
                )}
                <InfoTip label="How a copy is sized">
                  The {frame.base.symbol} figure is the same worth{price ? " at today's price" : ""}.{d.positions ? " A position copy takes their range with as much liquidity as this allows." : ""}
                  {d.swaps ? " A swap copy never sells more." : ""}
                </InfoTip>
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="total-big">In all, copies may use</FieldLabel>
              <BigAmount id="total-big" token={frame.quote} value={d.total[qKey] ?? ""} onChange={(v) => set({ total: withBase(d.total, v) })} />
              <FieldDescription className="flex items-center gap-1.5">
                <span>
                  <AmountText size={11} text={`and ${d.total[bKey] || "0"} ${frame.base.symbol}, until ${until}`} />
                </span>
                <InfoTip label="Where the tokens stay">A Permit2 allowance: the tokens stay in your wallet until a copy uses them.</InfoTip>
              </FieldDescription>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!!sizeProblems.share || undefined}>
                <FieldLabel htmlFor="f-share">{d.swaps ? "Share of their size (%)" : "At most this share of their size (%)"}</FieldLabel>
                <Input id="f-share" inputMode="decimal" value={d.sharePct} onChange={(e) => set({ sharePct: e.target.value })} className="num" />
                {sizeProblems.share ? <FieldError>{sizeProblems.share}</FieldError> : <FieldDescription>Of each trade they make, never above your cap.</FieldDescription>}
              </Field>
              <Field data-invalid={!!sizeProblems.perDay || undefined}>
                <FieldLabel htmlFor="f-day">Copies a day, at most</FieldLabel>
                <Input id="f-day" inputMode="numeric" value={d.perDay} onChange={(e) => set({ perDay: e.target.value })} className="num" />
                {sizeProblems.perDay && <FieldError>{sizeProblems.perDay}</FieldError>}
              </Field>
            </div>
            {d.swaps && (
              <Field>
                <FieldLabel>Which swaps</FieldLabel>
                <ToggleGroup type="single" variant="outline" size="sm" value={d.side} onValueChange={(v) => v && set({ side: v as Draft["side"] })} className="w-full">
                  <ToggleGroupItem value="both" className="flex-1 text-xs">
                    Buys and sells
                  </ToggleGroupItem>
                  <ToggleGroupItem value="buys" className="flex-1 text-xs">
                    Buys of {frame.base.symbol}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="sells" className="flex-1 text-xs">
                    Sales of {frame.base.symbol}
                  </ToggleGroupItem>
                </ToggleGroup>
              </Field>
            )}
            <Field>
              <FieldLabel>Copy for</FieldLabel>
              <ToggleGroup type="single" variant="outline" size="sm" value={String(d.days)} onValueChange={(v) => v && set({ days: Number(v) as Draft["days"] })} className="w-full">
                {DAYS.map((x) => (
                  <ToggleGroupItem key={x} value={String(x)} className="flex-1 text-xs">
                    {x} days
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
            <button type="button" onClick={() => setMore(!more)} className="self-start text-sm text-signal-ink hover:underline">
              {more ? "Fewer options" : "More options"}
            </button>
            {more && (
              <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
                <Field className="sm:col-span-2">
                  <FieldLabel>Each copy, per token</FieldLabel>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {pairTokens.map((t) => (
                      <TokenAmount key={t.address} id={`cap-${t.symbol}`} label={`${t.symbol} per copy`} token={t} value={d.cap[t.address.toLowerCase()] ?? ""} onChange={(v) => set({ cap: { ...d.cap, [t.address.toLowerCase()]: v } })} invalid={!!sizeProblems[t.address.toLowerCase()]} />
                    ))}
                  </div>
                </Field>
                <Field className="sm:col-span-2">
                  <FieldLabel>In all, per token</FieldLabel>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {pairTokens.map((t) => (
                      <TokenAmount key={t.address} id={`total-${t.symbol}`} label={`${t.symbol} in all`} token={t} value={d.total[t.address.toLowerCase()] ?? ""} onChange={(v) => set({ total: { ...d.total, [t.address.toLowerCase()]: v } })} />
                    ))}
                  </div>
                </Field>
                <Field data-invalid={!!sizeProblems.slip || undefined}>
                  <FieldLabel htmlFor="f-slip">Slippage (%)</FieldLabel>
                  <Input id="f-slip" inputMode="decimal" value={d.slippagePct} onChange={(e) => set({ slippagePct: e.target.value })} className="num" />
                  {sizeProblems.slip ? <FieldError>{sizeProblems.slip}</FieldError> : <FieldDescription>Against the price they got.</FieldDescription>}
                </Field>
                <Field data-invalid={!!sizeProblems.drift || undefined}>
                  <FieldLabel htmlFor="f-drift">Drift (%)</FieldLabel>
                  <Input id="f-drift" inputMode="decimal" value={d.driftPct} onChange={(e) => set({ driftPct: e.target.value })} className="num" />
                  {sizeProblems.drift ? <FieldError>{sizeProblems.drift}</FieldError> : <FieldDescription>Further than this from their price, the copy is skipped.</FieldDescription>}
                </Field>
                {d.swaps && (
                  <>
                    {swapTokens.map((t) => (
                      <Field key={t.address}>
                        <FieldLabel htmlFor={`day-${t.symbol}`}>Sold a day, at most ({t.symbol})</FieldLabel>
                        <TokenAmount id={`day-${t.symbol}`} label={`${t.symbol} a day`} token={t} value={d.day[t.address.toLowerCase()] ?? ""} onChange={(v) => set({ day: { ...d.day, [t.address.toLowerCase()]: v } })} />
                      </Field>
                    ))}
                    <Field>
                      <FieldLabel htmlFor="f-cool">Between copies (minutes)</FieldLabel>
                      <Input id="f-cool" inputMode="numeric" value={d.cooldownMin} onChange={(e) => set({ cooldownMin: e.target.value })} className="num" />
                    </Field>
                  </>
                )}
                {d.positions && (
                  <Field data-invalid={!!sizeProblems.minValue || undefined}>
                    <FieldLabel htmlFor="f-min">Skip copies worth under ({frame.quote.symbol})</FieldLabel>
                    <Input id="f-min" inputMode="decimal" value={d.minValue} onChange={(e) => set({ minValue: e.target.value })} className="num" />
                    <FieldDescription>Anyone can send a wallet a tiny position: this keeps those from costing you gas.</FieldDescription>
                  </Field>
                )}
              </div>
            )}
          </div>
        ) : step === 4 ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Protection">
              {(
                [
                  { v: "none", title: "None", line: "Each copy stays as it lands." },
                  ...(d.positions ? [{ v: "keep", glyph: "keep", title: "Follow the price", line: "Each copied position re-ranges when the price leaves it." }] : []),
                  { v: "exit", glyph: "either", title: d.swaps && !d.positions ? "Stop and target" : "Close at a price", line: d.swaps && !d.positions ? "Sell what each copy bought if the price moves past your levels." : "Close each copy if the price moves past your levels." },
                ] as { v: Draft["protect"]; glyph?: GlyphKind; title: string; line: string }[]
              ).map((o) => {
                const on = d.protect === o.v;
                return (
                  <button
                    key={o.v}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set({ protect: o.v })}
                    className={cn("flex items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "bg-signal-soft ring-1 ring-signal/40" : "hover:bg-muted")}
                  >
                    <span className={cn("flex w-5 shrink-0 justify-center", on ? "text-signal-ink" : "text-ink-3")}>
                      {o.glyph ? <RuleGlyph kind={o.glyph} className="text-current" /> : <MinusIcon className="size-4" />}
                    </span>
                    <span className="min-w-0 flex-1 text-pretty">
                      <span className="font-medium">{o.title}</span>
                      <span className="text-ink-3"> · {o.line}</span>
                    </span>
                    <span className={`size-3.5 shrink-0 rounded-full border ${on ? "border-[4px] border-signal" : "border-line-strong"}`} aria-hidden />
                  </button>
                );
              })}
            </div>
            {d.protect === "exit" && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="f-fall">If {frame.base.symbol} falls (%)</FieldLabel>
                    <Input id="f-fall" inputMode="decimal" value={d.fallPct} onChange={(e) => set({ fallPct: e.target.value })} className="num" />
                    <PctChips options={["3", "5", "10"]} value={d.fallPct} onPick={(x) => set({ fallPct: x })} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="f-rise">If {frame.base.symbol} rises (%)</FieldLabel>
                    <Input id="f-rise" inputMode="decimal" value={d.risePct} onChange={(e) => set({ risePct: e.target.value })} className="num" />
                    <PctChips options={["5", "10", "20"]} value={d.risePct} onPick={(x) => set({ risePct: x })} />
                  </Field>
                </div>
                {protectProblem ? (
                  <p className="text-sm text-down">{protectProblem}</p>
                ) : (
                  <div className="flex flex-col gap-2 rounded-lg bg-sunken px-4 pt-3 pb-5">
                    {price != null && (
                      <WatchLine
                        low={fall > 0 ? price * (1 - fall / 100) : price}
                        high={rise > 0 ? price * (1 + rise / 100) : price}
                        price={price}
                        inRange
                        notches={[
                          ...(fall > 0 ? [{ price: price * (1 - fall / 100), kind: "exit-falls" as const }] : []),
                          ...(rise > 0 ? [{ price: price * (1 + rise / 100), kind: "exit-rises" as const }] : []),
                        ]}
                        size="full"
                      />
                    )}
                    <p className={cn("text-xs text-ink-3", price != null && "mt-3")}>From each copy&apos;s own price{price != null ? ` (today's ${fmtPrice(price)} ${frame.quote.symbol} shown)` : ""}, whichever comes first.</p>
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-lg border p-4 text-sm">
              <dt className="text-ink-3">Copies</dt>
              <dd className="flex flex-col gap-1">
                {readBack.map((l) => (
                  <p key={l}>
                    <AmountText text={l} size={13} />
                  </p>
                ))}
              </dd>
              <dt className="text-ink-3">Limits</dt>
              <dd className="num">
                {d.perDay} a day · {d.slippagePct}% slippage · {d.driftPct}% drift · until {until}
              </dd>
              <dt className="text-ink-3">Protection</dt>
              <dd>{d.protect === "none" ? "None" : d.protect === "keep" ? "Follow the price on each copy" : `Close when ${frame.base.symbol} falls ${d.fallPct}% or rises ${d.risePct}% from the copy's price`}</dd>
              <dt className="text-ink-3">Gas</dt>
              <dd>Each copy is charged to its own copy budget on {chain.name}, at cost.</dd>
            </dl>
            {!me ? null : access.isLoading ? (
              <p className="flex items-center gap-2 text-sm text-ink-3">
                <Loader2Icon className="size-4 animate-spin" /> Reading what your wallet has already allowed…
              </p>
            ) : access.isError ? (
              <Alert variant="destructive">
                <AlertDescription>Can&apos;t read your wallet&apos;s approvals on {chain.name} right now. Try again in a moment.</AlertDescription>
              </Alert>
            ) : (
              <ol className="flex flex-col gap-2 text-sm">
                {(steps ?? plan().map((s): Run => ({ ...s, state: "todo" }))).map((s, i) => (
                  <li key={s.key} className="flex items-start gap-3">
                    <span
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-full text-xs",
                        s.state === "done" ? "bg-up text-white" : s.state === "failed" ? "bg-down text-white" : "border text-ink-2",
                      )}
                    >
                      {s.state === "done" ? <CheckIcon className="size-3" /> : s.state === "failed" ? <XIcon className="size-3" /> : s.state === "active" ? <Loader2Icon className="size-3 animate-spin" /> : i + 1}
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="flex items-center gap-1.5">
                        <ChainLogo chain={s.chain} size={12} />
                        <span>
                          <AmountText text={s.label} size={12} />
                        </span>
                      </span>
                      {s.hash && (
                        <a href={explorerTx(s.chain.id, s.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal-ink hover:underline">
                          <span className="font-mono">{shortHash(s.hash)}</span> on {s.chain.name}&apos;s explorer
                        </a>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {access.data && (
              <p className="text-xs text-ink-3 num">
                <AmountText
                  size={11}
                  text={`In your wallet on ${chain.name}: ${pairTokens.map((t) => `${units(access.data.balances[t.address.toLowerCase()] ?? 0n, t.decimals, 4)} ${t.symbol}`).join(" · ")} · ${units(access.data.eth, 18, 3)} ETH.${gasBound != null ? ` Network gas for the ${left} step${left === 1 ? "" : "s"}: at most ${units(gasBound, 18, 2)} ETH.` : ""} Copy budget ${units(access.data.budget, 18, 3)} ETH${access.data.owed > 0n ? `, owes ${units(access.data.owed, 18, 3)} ETH` : ""}. Tokens stay in your wallet until a copy uses them.`}
                />
              </p>
            )}
          </div>
        )}

        </div>

        {problems.length > 0 && step >= 2 && !saved && (
          <Alert>
            <AlertDescription>{problems.join(" · ")}</AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <DialogFooter className="gap-2">
          {saved ? (
            <>
              <Button variant="outline" asChild>
                <Link href={walletTabHref(me, "copying")} onClick={onClose}>
                  See Copying
                </Link>
              </Button>
              <Button onClick={onClose}>Done</Button>
            </>
          ) : (
            <>
              {step > firstStep && (
                <Button variant="ghost" onClick={() => setStep(step - 1)} disabled={busy}>
                  Back
                </Button>
              )}
              {step === 1 && !anyCopyable() ? (
                // nothing to continue to: the wall's links are the way on
                <Button variant="outline" onClick={close}>
                  Close
                </Button>
              ) : step < 4 ? (
                <Button onClick={() => setStep(step + 1)} disabled={stepBlocked}>
                  Continue
                </Button>
              ) : step === 4 ? (
                <Button onClick={goSign} disabled={stepBlocked}>
                  Continue
                </Button>
              ) : !me ? (
                <Button
                  onClick={() => {
                    onClose();
                    wayIn.open({ action: "copy this wallet" });
                  }}
                >
                  {IS_TESTNET ? "Try it, or connect" : "Connect wallet"}
                </Button>
              ) : (
                <Button onClick={run} disabled={busy || !access.data || problems.length > 0}>
                  {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                  {busy ? (test ? "Signing with your test wallet…" : "Confirm in your wallet") : error ? "Try again" : `Start copying · ${left} step${left === 1 ? "" : "s"}`}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The quick picks under a % field; the one matching the field is marked as chosen. */
function PctChips({ options, value, onPick }: { options: string[]; value: string; onPick: (x: string) => void }) {
  return (
    <div className="flex gap-1">
      {options.map((x) => {
        const on = value.trim() === x;
        return (
          <Button key={x} type="button" size="xs" variant="outline" aria-pressed={on} onClick={() => onPick(x)} className={cn("num", on && "border-signal/60 bg-signal-soft text-foreground hover:bg-signal-soft dark:border-signal/60 dark:bg-signal-soft dark:hover:bg-signal-soft")}>
            {x}%
          </Button>
        );
      })}
    </div>
  );
}
