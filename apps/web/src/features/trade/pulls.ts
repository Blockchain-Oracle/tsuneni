// What a save lets the Executor pull, merged by token: two orders that spend the same token sign one Permit2 entry
// for both (the batch has one nonce per token, so a second entry for it would be refused and its order would skip for
// funds). Pure, so the plan check on the server and the save in the browser merge alike.
import { type Address, maxUint256 } from "viem";
import { MAX_UINT160 } from "./encode-order";

export function mergePulls<T extends { token: { address: Address }; amount: bigint; approve?: bigint }>(pulls: T[]): T[] {
  const by = new Map<string, T>();
  for (const p of pulls) {
    const k = p.token.address.toLowerCase();
    const was = by.get(k);
    if (!was) by.set(k, { ...p });
    else {
      const sum = was.amount + p.amount;
      const amount = sum > MAX_UINT160 ? MAX_UINT160 : sum;
      const both = was.approve != null || p.approve != null ? (was.approve ?? was.amount) + (p.approve ?? p.amount) : undefined;
      const approve = both != null && both > maxUint256 ? maxUint256 : both;
      by.set(k, { ...was, amount, ...(approve != null ? { approve } : {}) });
    }
  }
  return [...by.values()];
}
