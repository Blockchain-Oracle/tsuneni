// Uniswap v3 positions a wallet holds on our chains, for "Move to v4" (the app spec Position: "Move to v4 (v3
// positions)"; Executor.moveFromV3). The v3 NonfungiblePositionManager is enumerable, so the wallet's positions are
// read straight from it; each one's amounts come from its pool's price. Addresses: refs/uniswap-sdks sdk-core
// addresses.ts (v3CoreFactoryAddress, nonfungiblePositionManagerAddress), the same as the address book's.
import { amountsForLiquidity } from "@tsuneni/shared";
import { type Address, parseAbi, zeroAddress } from "viem";
import { clientFor } from "@/lib/chain";
import { type ChainConfig, tokenOn } from "@/modes/testnet";
import book from "@tsuneni/shared/addresses/testnet.json";
import mainBook from "@tsuneni/shared/addresses/mainnet.json";

export const v3NpmAbi = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)",
  "function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
  "function getApproved(uint256 tokenId) view returns (address)",
  "function isApprovedForAll(address owner, address operator) view returns (bool)",
  "function approve(address to, uint256 tokenId)",
  "function setApprovalForAll(address operator, bool approved)",
]);
const factoryAbi = parseAbi(["function getPool(address tokenA, address tokenB, uint24 fee) view returns (address)"]);
const poolAbi = parseAbi(["function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)"]);

const V3: Record<number, { npm: Address; factory: Address }> = {
  84532: { npm: book.baseSepolia.v3PositionManager as Address, factory: "0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24" },
  1301: { npm: book.unichainSepolia.v3PositionManager as Address, factory: "0x1F98431c8aD98523631AE4a59f267346ea31F984" },
  // Mainnet (each NPM's factory(), checked 2026-12-03)
  8453: { npm: mainBook.base.v3PositionManager as Address, factory: "0x33128a8fC17869897dcE68Ed026d694621f6FDfD" },
  130: { npm: mainBook.unichain.v3PositionManager as Address, factory: "0x1F98400000000000000000000000000000000003" },
};

export const v3On = (chainId: number) => V3[chainId];

export type V3Position = {
  chain: ChainConfig;
  tokenId: bigint;
  token0: Address;
  token1: Address;
  fee: number;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  /** what it holds at its pool's price now, and the fees already owed to it */
  amount0: bigint;
  amount1: bigint;
  owed0: bigint;
  owed1: bigint;
  tick: number | null;
  /** the Executor may take it (approved for this token or for all) */
  approved: boolean;
};

/** The wallet's v3 positions on a chain in the two tokens our pools trade (others can't move into them). */
export async function readV3Positions(chain: ChainConfig, owner: Address): Promise<V3Position[]> {
  const v3 = V3[chain.id];
  if (!v3) return [];
  const c = clientFor(chain.id);
  const n = await c.readContract({ address: v3.npm, abi: v3NpmAbi, functionName: "balanceOf", args: [owner] });
  const count = Number(n > 50n ? 50n : n);
  const ids = await Promise.all(Array.from({ length: count }, (_, i) => c.readContract({ address: v3.npm, abi: v3NpmAbi, functionName: "tokenOfOwnerByIndex", args: [owner, BigInt(i)] })));
  const all = await c.readContract({ address: v3.npm, abi: v3NpmAbi, functionName: "isApprovedForAll", args: [owner, chain.executor] });
  const out: V3Position[] = [];
  for (const id of ids) {
    const p = await c.readContract({ address: v3.npm, abi: v3NpmAbi, functionName: "positions", args: [id] });
    const [, , token0, token1, fee, tickLower, tickUpper, liquidity, , , owed0, owed1] = p;
    if (!tokenOn(chain, token0) || !tokenOn(chain, token1)) continue;
    if (liquidity === 0n && owed0 === 0n && owed1 === 0n) continue;
    const pool = await c.readContract({ address: v3.factory, abi: factoryAbi, functionName: "getPool", args: [token0, token1, fee] }).catch(() => zeroAddress);
    const slot = pool !== zeroAddress ? await c.readContract({ address: pool, abi: poolAbi, functionName: "slot0" }).catch(() => null) : null;
    const amounts = slot ? amountsForLiquidity(slot[1], slot[0], tickLower, tickUpper, liquidity) : null;
    const approved = all || (await c.readContract({ address: v3.npm, abi: v3NpmAbi, functionName: "getApproved", args: [id] }).catch(() => zeroAddress)).toLowerCase() === chain.executor.toLowerCase();
    out.push({
      chain,
      tokenId: id,
      token0,
      token1,
      fee,
      tickLower,
      tickUpper,
      liquidity,
      amount0: amounts?.amount0 ?? 0n,
      amount1: amounts?.amount1 ?? 0n,
      owed0,
      owed1,
      tick: slot ? slot[1] : null,
      approved,
    });
  }
  return out;
}
