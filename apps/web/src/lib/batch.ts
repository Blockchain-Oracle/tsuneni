// Fewer prompts (PLAN §2b): a wallet that already supports atomic batches (EIP-5792 `wallet_sendCalls`, capability
// `atomic: supported`) signs a task's approvals as one prompt; every other wallet gets them one by one, as numbered
// steps. Only approvals are batched (ERC-20 → Permit2, the position permission), never a call to our Executor: a
// wallet estimates a batch's gas as a whole, and the Executor's caught calls (subscribing a position) need the
// headroom `executorGas()` adds, which a batch can't carry. A wallet that could upgrade itself first ("ready") isn't
// asked to: that's a bigger question than one task deserves.

import type { Abi, Address, Hex } from "viem";
import { getAccount, getCapabilities, sendCalls, waitForCallsStatus, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { wagmiConfig } from "@/lib/wagmi";
import { testWallet } from "@/lib/test-wallet";

export type Approval = { address: Address; abi: Abi; functionName: string; args: readonly unknown[] };

type ChainId = (typeof wagmiConfig)["chains"][number]["id"];

/** Whether this wallet signs several calls as one atomic batch on this chain, as it is now. */
export async function canBatch(chainId: number): Promise<boolean> {
  const { connector } = getAccount(wagmiConfig);
  if (!connector || connector.type === testWallet.type) return false; // a test wallet signs silently anyway
  try {
    const caps = await getCapabilities(wagmiConfig, { chainId: chainId as ChainId });
    return (caps as { atomic?: { status: string } } | undefined)?.atomic?.status === "supported";
  } catch {
    return false; // a wallet without EIP-5792
  }
}

/** Sends the approvals: one prompt for a batching wallet, else one transaction each, waiting for each receipt.
 *  Returns the transaction hashes (one for a batch). */
export async function sendApprovals(chainId: number, calls: Approval[], onStep?: (i: number) => void): Promise<Hex[]> {
  if (!calls.length) return [];
  if (calls.length > 1 && (await canBatch(chainId))) {
    onStep?.(0);
    const { id } = await sendCalls(wagmiConfig, {
      chainId: chainId as ChainId,
      forceAtomic: true,
      calls: calls.map((c) => ({ to: c.address, abi: c.abi, functionName: c.functionName, args: c.args })),
    });
    const status = await waitForCallsStatus(wagmiConfig, { id });
    if (status.status !== "success") throw new Error("The wallet's batch didn't go through. Nothing changed.");
    return (status.receipts ?? []).map((r) => r.transactionHash);
  }
  const hashes: Hex[] = [];
  for (let i = 0; i < calls.length; i++) {
    onStep?.(i);
    const c = calls[i]!;
    const hash = await writeContract(wagmiConfig, { address: c.address, abi: c.abi, functionName: c.functionName, args: c.args, chainId: chainId as ChainId });
    const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chainId as ChainId });
    if (receipt.status !== "success") throw new Error("An approval reverted on-chain.");
    hashes.push(hash);
  }
  return hashes;
}
