// The pools a person can trade in, chain by chain, and what a pair can't do: pure, so the server (the agent's plan
// check) reads the same list the Trade ticket does. The ticket's URL state lives in ./pairs.ts.
import { type PriceFrame, frameFor } from "@/lib/price";
import { type ChainConfig, chainList, type Pool } from "@/modes/testnet";

export type Pair = { chain: ChainConfig; pool: Pool; frame: PriceFrame };

/** Every pool a person can trade in, chain by chain (the demo and Try pools; never the live-loop or bench pools). */
export function tradePairs(): Pair[] {
  return chainList.flatMap((chain) =>
    [...chain.pools, ...chain.tryPools]
      .filter((p, i, all) => all.findIndex((q) => q.id.toLowerCase() === p.id.toLowerCase()) === i)
      .flatMap((pool) => {
        const frame = frameFor(chain, pool.key.currency0, pool.key.currency1);
        return frame ? [{ chain, pool, frame }] : [];
      }),
  );
}

/** A native-ETH base can be bought but not sold by an order: Permit2 moves ERC-20s only. */
export const nativeBase = (f: PriceFrame) => /^0x0{40}$/i.test(f.base.address);
