// The tokens a wallet holds on each Testnet chain (ETH, WETH, USDC), how they're priced, and the orders that trade
// them (the app spec "Tokens" and "Token home"). Orders trade WETH and USDC in our pools; ETH wraps into WETH first.
import { parseAbi, zeroAddress } from "viem";
import type { RuleRow } from "@/lib/indexer";
import { type PriceFrame, frameFor } from "@/lib/price";
import { ACTION, stateOf } from "@/lib/rules";
import type { ChainConfig, Token } from "@/modes/testnet";

export const ETH: Token = { address: zeroAddress, symbol: "ETH", name: "Ether", decimals: 18, logo: "/logos/eth.png" };

export const wethAbi = parseAbi(["function deposit() payable", "function withdraw(uint256 wad)"]);

/** Gas left in the wallet when wrapping "Max": a few transactions on either test chain. */
export const GAS_RESERVE = 300_000_000_000_000n; // 0.0003 ETH

export type ChainToken = { chain: ChainConfig; key: string; token: Token; native: boolean };

/** Every token Tsuneni reads on a chain, native ETH first; `key` is "eth" or the token's address (lowercase). */
export function tokensOf(chain: ChainConfig): ChainToken[] {
  // a chain whose pools trade native ETH (Mainnet) lists it among its tokens too: once is enough
  const erc20 = chain.tokens.filter((t) => t.address.toLowerCase() !== zeroAddress);
  return [{ chain, key: "eth", token: ETH, native: true }, ...erc20.map((t) => ({ chain, key: t.address.toLowerCase(), token: t, native: false }))];
}

export function findToken(chain: ChainConfig, key: string): ChainToken | undefined {
  const k = key.toLowerCase() === zeroAddress ? "eth" : key.toLowerCase();
  return tokensOf(chain).find((t) => t.key === k);
}

export const tokenHref = (t: Pick<ChainToken, "chain" | "key">) => `/explore/tokens/${t.chain.key}/${t.key}`;

export const weth = (chain: ChainConfig) => chain.tokens.find((t) => t.symbol === "WETH")!;

/** The pool a chain's WETH price is read from (its first demo pool), and its frame (WETH in USDC). */
export function pricePool(chain: ChainConfig): { id: `0x${string}`; frame: PriceFrame } | null {
  const p = chain.pools[0];
  const frame = p ? frameFor(chain, p.key.currency0, p.key.currency1) : undefined;
  return p && frame ? { id: p.id, frame } : null;
}

/** A token's worth in USDC at the pool's price (USDC itself at 1). */
export function valueOf(t: Token, raw: bigint, wethPrice: number | null): number | null {
  const n = Number(raw) / 10 ** t.decimals;
  if (t.stable) return n;
  return wethPrice == null ? null : n * wethPrice;
}

/** Live token orders on this chain's current Executor that sell this token or buy it. */
export function ordersFor(rules: RuleRow[] | undefined, chain: ChainConfig, token: Token): RuleRow[] {
  return (rules ?? []).filter((r) => {
    if (r.action !== ACTION.SWAP || r.chainId !== chain.id || r.executor.toLowerCase() !== chain.executor.toLowerCase()) return false;
    if (["deleted", "completed", "retired"].includes(stateOf(r))) return false;
    const sells = r.tokenIn?.toLowerCase() === token.address.toLowerCase();
    // every pool we watch is WETH/USDC: an order selling the other token buys this one
    const buys = !sells && !!r.tokenIn && chain.tokens.some((t) => t.address.toLowerCase() === r.tokenIn!.toLowerCase());
    return sells || buys;
  });
}

/** The order side for a token's Add order: sell WETH, or spend USDC to buy WETH. */
export const orderSide = (t: Token): "sell" | "buy" => (t.stable ? "buy" : "sell");

