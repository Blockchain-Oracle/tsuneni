// Mainnet's pools hold liquidity from long before this index starts (4 Dec 2026), so what a pool holds is read off the
// chain: StateView's tick bitmap for every initialised tick, then each tick's net liquidity, walked low to high into
// ranges; and slot0's protocol fee, which Uniswap takes out of each swap's fee before LPs see it. Kept five minutes a
// pool. Testnet's pools are all ours, so the index already holds every range (and their protocol fee is 0).
import { publicClients } from "ponder:api";
import type { Hex } from "viem";
import { StateViewAbi } from "../../abis/events";
import { BASE, MAINNET, SPACING, UNI, deployments } from "../deployments";

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;
const CHAIN_NAME: Record<number, string> = { [BASE]: "base", [UNI]: "unichain" };
const MAX_TICK = 887_272;
const KEEP_MS = 5 * 60_000;

export type ChainPool = {
  /** slot0's packed protocol fee in pips: the low 12 bits on a zeroForOne swap, the high 12 on oneForZero */
  protocolFee: number;
  /** every stretch between two initialised ticks with liquidity in it, low to high */
  ranges: { lower: number; upper: number; liquidity: bigint }[];
};

const kept = new Map<string, { at: number; read: Promise<ChainPool | null>; last: ChainPool | null }>();

/** A Mainnet pool's ranges and protocol fee from the chain (null on Testnet, or before the first read lands). A read
 *  takes up to a few seconds (Base's 0.05% pool has ~770 initialised ticks), so once one has landed, a request after
 *  five minutes gets it at once while the next read runs. */
export function chainPool(chainId: number, poolId: string): Promise<ChainPool | null> {
  const spacing = SPACING[poolId.toLowerCase()];
  if (!MAINNET || !spacing) return Promise.resolve(null);
  const k = `${chainId}-${poolId.toLowerCase()}`;
  const hit = kept.get(k);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.last ? Promise.resolve(hit.last) : hit.read;
  const entry = { at: Date.now(), read: readPool(chainId, poolId.toLowerCase() as Hex, spacing).catch(() => null), last: hit?.last ?? null };
  kept.set(k, entry);
  entry.read.then((r) => {
    if (r) entry.last = r;
    else entry.at = 0; // a failed read is tried again on the next request
  });
  return entry.last ? Promise.resolve(entry.last) : entry.read;
}

async function readPool(chainId: number, poolId: Hex, spacing: number): Promise<ChainPool | null> {
  const client = (publicClients as Record<string, (typeof publicClients)[keyof typeof publicClients]>)[CHAIN_NAME[chainId]!];
  const sv = deployments.stateView[chainId] as Hex | undefined;
  if (!client || !sv) return null;
  // every bitmap word a tick of this spacing can fall in (compressed tick = tick / spacing, word = compressed >> 8)
  const last = Math.floor(MAX_TICK / spacing) >> 8;
  const words = Array.from({ length: 2 * last + 2 }, (_, i) => i - last - 1);
  const [slot0, maps] = await Promise.all([
    client.readContract({ address: sv, abi: StateViewAbi, functionName: "getSlot0", args: [poolId] }),
    client.multicall({
      multicallAddress: MULTICALL3,
      allowFailure: false,
      batchSize: 16_384,
      contracts: words.map((w) => ({ address: sv, abi: StateViewAbi, functionName: "getTickBitmap", args: [poolId, w] }) as const),
    }),
  ]);
  const protocolFee = Number(slot0[2]);
  const ticks: number[] = [];
  maps.forEach((m, i) => {
    let bits = m;
    for (let b = 0; bits > 0n; b++, bits >>= 1n) if (bits & 1n) ticks.push((words[i]! * 256 + b) * spacing);
  });
  if (!ticks.length) return { protocolFee, ranges: [] };
  const nets = await client.multicall({
    multicallAddress: MULTICALL3,
    allowFailure: false,
    batchSize: 16_384,
    contracts: ticks.map((t) => ({ address: sv, abi: StateViewAbi, functionName: "getTickLiquidity", args: [poolId, t] }) as const),
  });
  const ranges: ChainPool["ranges"] = [];
  let liquidity = 0n;
  ticks.forEach((t, i) => {
    liquidity += nets[i]![1];
    const next = ticks[i + 1];
    if (next !== undefined && liquidity > 0n) ranges.push({ lower: t, upper: next, liquidity });
  });
  return { protocolFee, ranges };
}

/** The share of a swap's fee (pips) that stays with LPs, for the input side's direction. */
export function lpRate(rate: number, protocolFee: number, zeroForOne: boolean) {
  const pf = zeroForOne ? protocolFee & 0xfff : protocolFee >> 12;
  return Math.max(0, rate - pf);
}
