// Permit2, the way the Executor pulls tokens it doesn't hold (openWithRules, token orders, rebalance): a one-time
// ERC-20 approval to Permit2, then a signed PermitBatch naming the Executor as spender, which the Executor consumes
// inside the same call that saves the rule. Domain and types from the installed Permit2 (AllowanceTransfer).

import { type Address, type Hex, erc20Abi, maxUint256, parseAbi } from "viem";
import { readContract, signTypedData, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { wagmiConfig } from "@/lib/wagmi";
import type { ChainId } from "@/modes/testnet";

export const PERMIT2: Address = "0x000000000022D473030F116dDEE9F6B43aC78BA3";

export const permit2Abi = parseAbi([
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function lockdown((address token, address spender)[] approvals)",
]);

export type PermitDetail = { token: Address; amount: bigint; expiration: number; nonce: number };
export type PermitBatch = { details: PermitDetail[]; spender: Address; sigDeadline: bigint };

/** What `spender` may still pull of `token` through Permit2, and until when (seconds; 0 = never set). */
export async function permit2Allowance(chainId: ChainId, owner: Address, token: Address, spender: Address) {
  const [amount, expiration] = await readContract(wagmiConfig, { address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [owner, token, spender], chainId });
  return { amount, expiration: Number(expiration) };
}

/** True when the owner must first approve `token` to Permit2 for at least `amount`. With `spender`, the amount is
 *  what that spender may pull in all once this permit is signed (permit2Details adds to a live allowance): two saved
 *  orders on one token need a token approval that covers both, or the later fill fails. */
export async function needsPermit2Approval(chainId: ChainId, owner: Address, token: Address, amount: bigint, spender?: Address) {
  const [allowed, held] = await Promise.all([
    readContract(wagmiConfig, { address: token, abi: erc20Abi, functionName: "allowance", args: [owner, PERMIT2], chainId }),
    spender
      ? readContract(wagmiConfig, { address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [owner, token, spender], chainId }).then(([a, expiration]) =>
          expiration > Math.floor(Date.now() / 1000) ? a : 0n,
        )
      : Promise.resolve(0n),
  ]);
  return allowed < held + amount;
}

/** The one-time ERC-20 approval to Permit2 (an approval, not a spend). */
export async function approvePermit2(chainId: ChainId, token: Address) {
  const hash = await writeContract(wagmiConfig, { address: token, abi: erc20Abi, functionName: "approve", args: [PERMIT2, maxUint256], chainId });
  await waitForTransactionReceipt(wagmiConfig, { hash, chainId });
  return hash;
}

const MAX_UINT160 = (1n << 160n) - 1n;

/**
 * One PermitBatch entry per token that *adds* `amount` to what the spender may still pull, keeping the later expiry.
 * A Permit2 permit replaces the allowance outright: signing only the new amount would shrink (or, once it's pulled,
 * zero) the allowance an open order on the same token still relies on, and that order would then skip with
 * "balance or allowance short" (the transaction flow: raise it, never lower what's pending).
 */
export async function permit2Details(chainId: ChainId, owner: Address, spender: Address, tokens: { token: Address; amount: bigint }[], expiresAt: number): Promise<PermitDetail[]> {
  const now = Math.floor(Date.now() / 1000);
  return Promise.all(
    tokens.map(async (t) => {
      const [held, expiration, nonce] = await readContract(wagmiConfig, { address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [owner, t.token, spender], chainId });
      const live = expiration > now;
      const amount = (live ? held : 0n) + t.amount;
      return { token: t.token, amount: amount > MAX_UINT160 ? MAX_UINT160 : amount, expiration: live && expiration > expiresAt ? expiration : expiresAt, nonce };
    }),
  );
}

/** Signs a PermitBatch letting `spender` pull each amount on top of what it may already pull, until at least
 *  `expiresAt` (seconds); the signature is valid 30 min. */
export async function signPermit2Batch(chainId: ChainId, owner: Address, spender: Address, tokens: { token: Address; amount: bigint }[], expiresAt: number): Promise<{ batch: PermitBatch; batchSig: Hex }> {
  const now = Math.floor(Date.now() / 1000);
  const details = await permit2Details(chainId, owner, spender, tokens, expiresAt);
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
