// Follows (generation 5): copy another wallet's Uniswap v4 positions or swaps into your own wallet. A follow lives on
// the chain's CopyExecutor, not the Executor: its own gas budget, its own Permit2 allowance and approve-for-all, so
// copy traffic can never put the Executor (and everyone's stop-losses) in debt. The Copier on Reactive hears the
// leader and calls back each follow; the CopyExecutor sizes the copy to the follower's caps and bounds it against the
// leader's own price. Protection on a copy is a normal rule on the Executor, owned by the follower from then on.

import { copyExecutorAbi } from "@tsuneni/shared/abis/copyExecutor";
import { type Address, type Hex, erc20Abi, parseEther, zeroAddress } from "viem";
import { clientFor, positionManagerAbi } from "@/lib/chain";
import type { AccountData, FollowRow, LeaderRow } from "@/lib/indexer";
import { PERMIT2, permit2Abi } from "@/lib/permit2-abi";
import type { ChainConfig, Pool, Token } from "@/modes/types";

export const COPY = { LP: 8, SWAP: 9 } as const;
/** swaps: which trades to copy (the contract's Copy.BOTH / SELLS_0 / SELLS_1) */
export const SIDE = { BOTH: 0, SELLS_0: 1, SELLS_1: 2 } as const;
/** what each copy arms as the follower's own rule (Copy.PROTECT_*) */
export const PROTECT = { NONE: 0, KEEP: 1, EXIT: 2 } as const;

/** the copy budget a new follow brings (≈ 80 copies at Base Sepolia's gas), and the line under which a top-up is offered */
export const COPY_TOP_UP = parseEther("0.00006");
export const COPY_SHORT = parseEther("0.00002");
/** the Executor budget a protected follow needs (its protection rules are the follower's own Executor rules) */
export const RULE_TOP_UP = parseEther("0.0002");
export const RULE_SHORT = parseEther("0.00004");
export const MAX_FOLLOWS = 32;

export type FollowInputArg = {
  action: number;
  side: number;
  payout: number;
  slippageBps: number;
  shareBps: number;
  maxPerDay: number;
  interval: number;
  expiresAt: number;
  maxDrift: number;
  sourceChainId: bigint;
  leader: Address;
  pool: Pool["key"];
  cap0: bigint;
  cap1: bigint;
  dayCap0: bigint;
  dayCap1: bigint;
  protect: number;
  belowTicks: number;
  aboveTicks: number;
  minValue0: bigint;
};

/** The pools a follow can land in on a chain: the mode's pools and Try's (one entry each). */
export const followPools = (chain: ChainConfig) => [...chain.pools, ...chain.tryPools].filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i);

export const tokenOf = (chain: ChainConfig, address: string): Token | undefined => chain.tokens.find((t) => t.address.toLowerCase() === address.toLowerCase());

/** What the follower has given this chain's CopyExecutor (and, for protection, the Executor): budgets, approvals and
 *  live Permit2 allowances per token. */
export type CopyAccess = {
  budget: bigint;
  owed: bigint;
  /** approve-for-all on the PositionManager: a position copy is closed when its leader closes */
  approved: boolean;
  allowance: Record<string, { amount: bigint; expiration: number }>;
  /** to Permit2 itself (the one-time ERC-20 approval) */
  toPermit2: Record<string, bigint>;
  ruleBudget: bigint;
  ruleApproved: boolean;
  ruleAllowance: Record<string, { amount: bigint; expiration: number }>;
  live: number;
  /** what the wallet holds now: each token, and ETH for the network gas of the steps */
  balances: Record<string, bigint>;
  eth: bigint;
};

export async function readCopyAccess(chain: ChainConfig, user: Address): Promise<CopyAccess> {
  const ce = chain.copyExecutor;
  if (!ce) throw new Error("Follows aren't deployed on this chain yet");
  const c = clientFor(chain.id);
  const tokens = chain.tokens.filter((t) => t.address !== zeroAddress);
  const allow = (spender: Address) =>
    Promise.all(
      tokens.map((t) =>
        c.readContract({ address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [user, t.address, spender] }).then(([amount, expiration]) => [t.address.toLowerCase(), { amount, expiration: Number(expiration) }] as const),
      ),
    ).then(Object.fromEntries);
  const [budget, owed, approved, live, ruleBudget, ruleApproved, allowance, ruleAllowance, toPermit2] = await Promise.all([
    c.readContract({ address: ce, abi: copyExecutorAbi, functionName: "budget", args: [user] }) as Promise<bigint>,
    c.readContract({ address: ce, abi: copyExecutorAbi, functionName: "owed", args: [user] }) as Promise<bigint>,
    c.readContract({ address: chain.positionManager, abi: positionManagerAbi, functionName: "isApprovedForAll", args: [user, ce] }),
    c.readContract({ address: ce, abi: copyExecutorAbi, functionName: "liveFollows", args: [user] }) as Promise<bigint>,
    c.readContract({ address: chain.executor, abi: [{ type: "function", name: "budget", stateMutability: "view", inputs: [{ name: "", type: "address" }], outputs: [{ name: "", type: "uint256" }] }] as const, functionName: "budget", args: [user] }),
    c.readContract({ address: chain.positionManager, abi: positionManagerAbi, functionName: "isApprovedForAll", args: [user, chain.executor] }),
    allow(ce),
    allow(chain.executor),
    Promise.all(tokens.map((t) => c.readContract({ address: t.address, abi: erc20Abi, functionName: "allowance", args: [user, PERMIT2] }).then((a) => [t.address.toLowerCase(), a] as const))).then(Object.fromEntries),
  ]);
  const [balances, eth] = await Promise.all([
    Promise.all(tokens.map((t) => c.readContract({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [user] }).then((b) => [t.address.toLowerCase(), b] as const))).then(Object.fromEntries),
    c.getBalance({ address: user }),
  ]);
  return { budget, owed, approved, allowance, toPermit2, ruleBudget, ruleApproved, ruleAllowance, live: Number(live), balances, eth };
}

const GAS_ORACLE = "0x420000000000000000000000000000000000000F" as const;
const gasOracleAbi = [{ type: "function", name: "getL1FeeUpperBound", stateMutability: "view", inputs: [{ name: "unsignedTxSize", type: "uint256" }], outputs: [{ name: "", type: "uint256" }] }] as const;

/** Gas ceilings per step, from real calls on Base Sepolia (2026-12-04): a follow 296k (535k for two at once), an
 *  approval or top-up about 47k. Rounded up, so the total is an upper bound. */
export const STEP_GAS = { follow: 300_000n, edit: 200_000n, other: 80_000n } as const;

/** What one more unit of gas and one transaction's L1 data cost now on an OP Stack chain (Base, Unichain): the
 *  wallet's max fee per gas, and the chain's own upper bound for a transaction's L1 fee (its GasPriceOracle). */
export async function readGasPrices(chain: ChainConfig) {
  const c = clientFor(chain.id);
  const [fees, l1] = await Promise.all([c.estimateFeesPerGas(), c.readContract({ address: GAS_ORACLE, abi: gasOracleAbi, functionName: "getL1FeeUpperBound", args: [800n] }).catch(() => 0n)]);
  return { perGas: fees.maxFeePerGas ?? 0n, l1PerTx: l1 };
}

/** A Permit2 allowance still good at `now` (seconds), as an amount. */
export const liveAmount = (a: { amount: bigint; expiration: number } | undefined, now: number) => (a && a.expiration > now ? a.amount : 0n);

export type FollowState = "starting" | "following" | "paused" | "paused-today" | "budget-empty" | "expired" | "stopped";

/** One word for where a follow stands. `listed` false: the Copier holds it off its leader's list until its budget
 *  covers a copy (or the leader's list is full). The leader's daily cap pauses every follow of it until 00:00 UTC. */
export function followState(f: FollowRow, leaders: LeaderRow[] = [], nowS = Math.floor(Date.now() / 1000)): FollowState {
  if (f.status === 5) return "stopped";
  if (f.status === 2) return "paused";
  if (f.expiresAt && f.expiresAt !== "0" && Number(f.expiresAt) <= nowS) return "expired";
  const today = Math.floor(nowS / 86_400);
  const capped = leaders.some((l) => l.address.toLowerCase() === f.leader.toLowerCase() && l.chainId === (f.sourceChainId ?? f.chainId) && l.cappedDay === today);
  if (capped) return "paused-today";
  if (f.listed === false) return "budget-empty";
  if (f.listed == null || (f.mirroredVersion ?? 0) < f.version) return "starting";
  return "following";
}

export const followStateLabel: Record<FollowState, string> = {
  starting: "Starting",
  following: "Copying",
  paused: "Paused",
  "paused-today": "Paused today",
  "budget-empty": "Budget empty",
  expired: "Expired",
  stopped: "Stopped",
};

export const followStateTone: Record<FollowState, "up" | "wait" | "down" | "muted" | "signal"> = {
  starting: "signal",
  following: "up",
  paused: "muted",
  "paused-today": "wait",
  "budget-empty": "down",
  expired: "wait",
  stopped: "muted",
};

/** The one line under a state that needs the person: what happened and what fixes it. */
export const followStateWhy: Partial<Record<FollowState, string>> = {
  "paused-today": "This wallet traded more than the daily limit. Copies resume at 00:00 UTC.",
  "budget-empty": "The copy budget can't cover a copy. Top it up and copying resumes.",
  expired: "Its time ran out. Edit it to set a new end.",
  starting: "Reactive is picking it up. Copying starts within a minute.",
};

/** "1 USDC + 0.0003 WETH a copy" from a follow's caps. */
export function capsLine(chain: ChainConfig, pool: Pool | undefined, cap0: string | bigint | null, cap1: string | bigint | null, fmt: (raw: bigint, decimals: number) => string) {
  if (!pool) return null;
  const t0 = tokenOf(chain, pool.key.currency0);
  const t1 = tokenOf(chain, pool.key.currency1);
  const parts = [
    t0 && cap0 != null && BigInt(cap0) > 0n ? `${fmt(BigInt(cap0), t0.decimals)} ${t0.symbol}` : null,
    t1 && cap1 != null && BigInt(cap1) > 0n ? `${fmt(BigInt(cap1), t1.decimals)} ${t1.symbol}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" + ") : null;
}

/** Writes a follow needs from a wallet, in order, for the Sign step's checklist. */
export type FollowStep =
  | { key: string; kind: "permit2"; chain: ChainConfig; token: Token; label: string }
  | { key: string; kind: "allow"; chain: ChainConfig; spender: Address; tokens: { token: Token; amount: bigint }[]; until: number; label: string }
  | { key: string; kind: "approve-all"; chain: ChainConfig; operator: Address; label: string }
  | { key: string; kind: "rule-budget"; chain: ChainConfig; value: bigint; label: string }
  | { key: string; kind: "follow"; chain: ChainConfig; inputs: FollowInputArg[]; value: bigint; label: string }
  | { key: string; kind: "copy-budget"; chain: ChainConfig; value: bigint; label: string }
  | { key: string; kind: "edit"; chain: ChainConfig; id: bigint; input: FollowInputArg; label: string };

export type StepState = "todo" | "active" | "done" | "failed";

export const zeroHex = `0x${"0".repeat(64)}` as Hex;

/** The pools a wallet holds open positions in, with how many (lower-case pool id → count): the Copy dialog ticks them
 *  first. The index's positions, the position NFTs it knows the wallet holds (one opened before the index began has no
 *  open row but a holder), and `extra` (positions the page read on chain), each position counted once. */
export function heldPools(idx: AccountData | undefined, extra: { chainId: number; tokenId: bigint | string; poolId: string }[] = []): Map<string, number> {
  const seen = new Map<string, string>();
  for (const p of idx?.positions ?? []) if (p.state === "open" && p.pool) seen.set(`${p.chainId}-${p.tokenId}`, p.pool.toLowerCase());
  for (const h of idx?.held ?? []) if (h.poolId) seen.set(`${h.chainId}-${h.tokenId}`, h.poolId.toLowerCase());
  for (const e of extra) seen.set(`${e.chainId}-${e.tokenId}`, e.poolId.toLowerCase());
  const m = new Map<string, number>();
  for (const pool of seen.values()) m.set(pool, (m.get(pool) ?? 0) + 1);
  return m;
}
