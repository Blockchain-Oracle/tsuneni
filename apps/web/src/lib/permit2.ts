// Permit2, the way the Executor pulls tokens it doesn't hold (openWithRules, token orders, rebalance): a one-time
// ERC-20 approval to Permit2, then a signed PermitBatch naming the Executor as spender, which the Executor consumes
// inside the same call that saves the rule. Domain and types from the installed Permit2 (AllowanceTransfer).

import { type Address, type Hex, erc20Abi, maxUint256, parseAbi } from "viem";
import { readContract, signTypedData, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { wagmiConfig } from "@/lib/wagmi";
import type { ChainId } from "@/modes/testnet";

export const PERMIT2: Address = "0x000000000022D473030F116dDEE9F6B43aC78BA3";

const permit2Abi = parseAbi([
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
]);

export type PermitDetail = { token: Address; amount: bigint; expiration: number; nonce: number };
export type PermitBatch = { details: PermitDetail[]; spender: Address; sigDeadline: bigint };

/** True when the owner must first approve `token` to Permit2 for at least `amount`. */
export async function needsPermit2Approval(chainId: ChainId, owner: Address, token: Address, amount: bigint) {
  const allowed = await readContract(wagmiConfig, { address: token, abi: erc20Abi, functionName: "allowance", args: [owner, PERMIT2], chainId });
  return allowed < amount;
}

/** The one-time ERC-20 approval to Permit2 (an approval, not a spend). */
export async function approvePermit2(chainId: ChainId, token: Address) {
  const hash = await writeContract(wagmiConfig, { address: token, abi: erc20Abi, functionName: "approve", args: [PERMIT2, maxUint256], chainId });
  await waitForTransactionReceipt(wagmiConfig, { hash, chainId });
  return hash;
}

/** Signs a PermitBatch letting `spender` pull each amount until `expiresAt` (seconds); the signature is valid 30 min. */
export async function signPermit2Batch(chainId: ChainId, owner: Address, spender: Address, tokens: { token: Address; amount: bigint }[], expiresAt: number): Promise<{ batch: PermitBatch; batchSig: Hex }> {
  const now = Math.floor(Date.now() / 1000);
  const details = await Promise.all(
    tokens.map(async (t) => {
      const [, , nonce] = await readContract(wagmiConfig, { address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [owner, t.token, spender], chainId });
      return { token: t.token, amount: t.amount, expiration: expiresAt, nonce };
    }),
  );
  const sigDeadline = BigInt(now + 30 * 60);
  const batch = { details, spender, sigDeadline };
  const batchSig = await signTypedData(wagmiConfig, {
    domain: { name: "Permit2", chainId, verifyingContract: PERMIT2 },
    types: {
      PermitBatch: [
        { name: "details", type: "PermitDetails[]" },
        { name: "spender", type: "address" },
        { name: "sigDeadline", type: "uint256" },
      ],
      PermitDetails: [
        { name: "token", type: "address" },
        { name: "amount", type: "uint160" },
        { name: "expiration", type: "uint48" },
        { name: "nonce", type: "uint48" },
      ],
    },
    primaryType: "PermitBatch",
    message: batch,
  });
  return { batch, batchSig };
}
