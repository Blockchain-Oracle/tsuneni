// Uniswap tick, price and amount math in bigint: a port of the Uniswap SDK's v3-sdk `tickMath.ts` and
// `sqrtPriceMath.ts` (the same constants and rounding as v4-core's TickMath and SqrtPriceMath). Used by the indexer
// (deposits and withdrawals at the block's price) and the app (live amounts and uncollected fees).

const Q32 = 1n << 32n;
const Q96 = 1n << 96n;
const Q128 = 1n << 128n;
const MAX_UINT256 = (1n << 256n) - 1n;
export const MIN_TICK = -887272;
export const MAX_TICK = 887272;

const STEPS: [number, bigint][] = [
  [0x2, 0xfff97272373d413259a46990580e213an],
  [0x4, 0xfff2e50f5f656932ef12357cf3c7fdccn],
  [0x8, 0xffe5caca7e10e4e61c3624eaa0941cd0n],
  [0x10, 0xffcb9843d60f6159c9db58835c926644n],
  [0x20, 0xff973b41fa98c081472e6896dfb254c0n],
  [0x40, 0xff2ea16466c96a3843ec78b326b52861n],
  [0x80, 0xfe5dee046a99a2a811c461f1969c3053n],
  [0x100, 0xfcbe86c7900a88aedcffc83b479aa3a4n],
  [0x200, 0xf987a7253ac413176f2b074cf7815e54n],
  [0x400, 0xf3392b0822b70005940c7a398e4b70f3n],
  [0x800, 0xe7159475a2c29b7443b29c7fa6e889d9n],
  [0x1000, 0xd097f3bdfd2022b8845ad8f792aa5825n],
  [0x2000, 0xa9f746462d870fdf8a65dc1f90e061e5n],
  [0x4000, 0x70d869a156d2a1b890bb3df62baf32f7n],
  [0x8000, 0x31be135f97d08fd981231505542fcfa6n],
  [0x10000, 0x9aa508b5b7a84e1c677de54f3e99bc9n],
  [0x20000, 0x5d6af8dedb81196699c329225ee604n],
  [0x40000, 0x2216e584f5fa1ea926041bedfe98n],
  [0x80000, 0x48a170391f7dc42444e8fa2n],
];

/** sqrt(1.0001^tick) as a Q64.96 (TickMath.getSqrtPriceAtTick). */
export function sqrtPriceAtTick(tick: number): bigint {
  if (!Number.isInteger(tick) || tick < MIN_TICK || tick > MAX_TICK) throw new Error(`tick out of range: ${tick}`);
  const abs = Math.abs(tick);
  let ratio = abs & 0x1 ? 0xfffcb933bd6fad37aa2d162d1a594001n : 0x100000000000000000000000000000000n;
  for (const [bit, k] of STEPS) if (abs & bit) ratio = (ratio * k) >> 128n;
  if (tick > 0) ratio = MAX_UINT256 / ratio;
  return ratio % Q32 > 0n ? ratio / Q32 + 1n : ratio / Q32;
}

function divUp(a: bigint, b: bigint) {
  return a % b === 0n ? a / b : a / b + 1n;
}

/** SqrtPriceMath.getAmount0Delta */
export function amount0Delta(a: bigint, b: bigint, liquidity: bigint, roundUp: boolean): bigint {
  if (a > b) [a, b] = [b, a];
  const n1 = liquidity << 96n;
  const n2 = b - a;
  return roundUp ? divUp(divUp(n1 * n2, b), a) : (n1 * n2) / b / a;
}

/** SqrtPriceMath.getAmount1Delta */
export function amount1Delta(a: bigint, b: bigint, liquidity: bigint, roundUp: boolean): bigint {
  if (a > b) [a, b] = [b, a];
  return roundUp ? divUp(liquidity * (b - a), Q96) : (liquidity * (b - a)) / Q96;
}

/**
 * Token amounts for a liquidity change at the pool's current tick, as v4-core's Pool.modifyLiquidity computes them:
 * a deposit (delta > 0) rounds up, a withdrawal rounds down. Signs follow the delta: positive = into the pool.
 */
export function amountsForDelta(tick: number, sqrtPrice: bigint, lower: number, upper: number, delta: bigint) {
  const up = delta > 0n;
  const l = up ? delta : -delta;
  const sa = sqrtPriceAtTick(lower);
  const sb = sqrtPriceAtTick(upper);
  let a0 = 0n;
  let a1 = 0n;
  if (tick < lower) a0 = amount0Delta(sa, sb, l, up);
  else if (tick < upper) {
    a0 = amount0Delta(sqrtPrice, sb, l, up);
    a1 = amount1Delta(sa, sqrtPrice, l, up);
  } else a1 = amount1Delta(sa, sb, l, up);
  return up ? { amount0: a0, amount1: a1 } : { amount0: -a0, amount1: -a1 };
}

/** What a position's liquidity is worth in each token right now (rounded down, like a withdrawal). */
export function amountsForLiquidity(tick: number, sqrtPrice: bigint, lower: number, upper: number, liquidity: bigint) {
  const { amount0, amount1 } = amountsForDelta(tick, sqrtPrice, lower, upper, -liquidity);
  return { amount0: -amount0, amount1: -amount1 };
}

/** Uncollected fees in one token: (growth inside now − growth inside at the last touch) × liquidity / 2^128, wrapping. */
export function feesOwed(liquidity: bigint, growthInsideNow: bigint, growthInsideLast: bigint) {
  const diff = (growthInsideNow - growthInsideLast) & MAX_UINT256;
  return (diff * liquidity) / Q128;
}

/** Price of token0 quoted in token1, adjusted for decimals (a float, for display). */
export function priceAtSqrt(sqrtPrice: bigint, decimals0: number, decimals1: number) {
  const r = Number(sqrtPrice) / 2 ** 96;
  return r * r * 10 ** (decimals0 - decimals1);
}

export function priceAtTick(tick: number, decimals0: number, decimals1: number) {
  return 1.0001 ** tick * 10 ** (decimals0 - decimals1);
}

/**
 * The most liquidity two amounts can add to a range at the current price (v4-periphery's LiquidityAmounts
 * .getLiquidityForAmounts): below the range only token0 counts, above it only token1, inside it the smaller of the two.
 */
export function liquidityForAmounts(sqrtPrice: bigint, lower: number, upper: number, amount0: bigint, amount1: bigint): bigint {
  const a = sqrtPriceAtTick(lower);
  const b = sqrtPriceAtTick(upper);
  const from0 = (x: bigint, lo: bigint, hi: bigint) => (hi > lo ? (x * ((lo * hi) / Q96)) / (hi - lo) : 0n);
  const from1 = (y: bigint, lo: bigint, hi: bigint) => (hi > lo ? (y * Q96) / (hi - lo) : 0n);
  if (sqrtPrice <= a) return from0(amount0, a, b);
  if (sqrtPrice >= b) return from1(amount1, a, b);
  const l0 = from0(amount0, sqrtPrice, b);
  const l1 = from1(amount1, a, sqrtPrice);
  return l0 < l1 ? l0 : l1;
}
