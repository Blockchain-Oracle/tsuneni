// "Open with rules": mint a position and save its rules in one Executor call (openWithRules), with the position
// manager's permitForAll and a Permit2 batch signed beforehand, so a first-time wallet needs only the one-time token
// approvals and a test wallet needs no prompt at all. Domains and types from the installed v4-periphery and Permit2.
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { type Address, type Hex, erc20Abi, maxUint256, parseAbi, parseEventLogs, zeroAddress } from "viem";
import { readContract, signTypedData, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { positionManagerAbi } from "@/lib/chain";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import type { ChainConfig, PoolKey } from "@/modes/testnet";
import { emptyPermits, type RuleInputArg } from "@/features/position/add-rule/encode";

const PERMIT2: Address = "0x000000000022D473030F116dDEE9F6B43aC78BA3";
const transferAbi = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 indexed id)"]);
const permit2Abi = parseAbi([
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
]);

export type OpenStep = "approve-token" | "allow-positions" | "sign-tokens" | "open" | "confirming";

export type OpenArgs = {
  chain: ChainConfig;
  owner: Address;
  key: PoolKey;
  lower: number;
  upper: number;
  amount0: bigint;
  amount1: bigint;
  rules: RuleInputArg[]; // tokenId 0: the position this call mints
  budget: bigint; // rides along as the gas budget top-up
  slippageBps: number;
  expectedTick: number;
  maxDrift: number;
  onStep?: (step: OpenStep, hash?: Hex) => void;
};

/** Runs the whole sequence; returns the transaction and the new position's id (from its mint) once mined. */
export async function openWithRules(a: OpenArgs): Promise<{ hash: Hex; tokenId: bigint | null }> {
  const chainId = a.chain.id;
  await onChain(chainId);
  const tokens = [
    { token: a.key.currency0, amount: a.amount0 },
    { token: a.key.currency1, amount: a.amount1 },
  ].filter((t) => t.amount > 0n && t.token !== "0x0000000000000000000000000000000000000000");

  // 1 · one-time: each token approved to Permit2 (an ERC-20 approval, not a spend)
  for (const t of tokens) {
    const allowed = await readContract(wagmiConfig, { address: t.token, abi: erc20Abi, functionName: "allowance", args: [a.owner, PERMIT2], chainId });
    if (allowed >= t.amount) continue;
    a.onStep?.("approve-token");
    const hash = await writeContract(wagmiConfig, { address: t.token, abi: erc20Abi, functionName: "approve", args: [PERMIT2, maxUint256], chainId });
    await waitForTransactionReceipt(wagmiConfig, { hash, chainId });
  }

  const now = Math.floor(Date.now() / 1000);
  const permits = { ...emptyPermits };

  // 2 · the Executor allowed on the owner's positions (a signature, consumed inside the same call)
  const approved = await readContract(wagmiConfig, {
    address: a.chain.positionManager,
    abi: positionManagerAbi,
    functionName: "isApprovedForAll",
    args: [a.owner, a.chain.executor],
    chainId,
  });
  if (!approved) {
    a.onStep?.("allow-positions");
    const nonce = BigInt(Math.floor(Math.random() * 2 ** 48)) * 256n + BigInt(Math.floor(Math.random() * 256)); // unordered
    const deadline = BigInt(now + 30 * 60);
    permits.nftDeadline = deadline;
    permits.nftNonce = nonce;
    permits.nftSig = await signTypedData(wagmiConfig, {
      domain: { name: "Uniswap v4 Positions NFT", chainId, verifyingContract: a.chain.positionManager },
      types: { PermitForAll: [{ name: "operator", type: "address" }, { name: "approved", type: "bool" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] },
      primaryType: "PermitForAll",
      message: { operator: a.chain.executor, approved: true, nonce, deadline },
    });
  }

  // 3 · Permit2: the Executor may pull these amounts once, within 30 minutes
  if (tokens.length) {
    a.onStep?.("sign-tokens");
    const details = await Promise.all(
      tokens.map(async (t) => {
        const [, , nonce] = await readContract(wagmiConfig, { address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [a.owner, t.token, a.chain.executor], chainId });
        return { token: t.token, amount: t.amount, expiration: now + 3600, nonce };
      }),
    );
    const sigDeadline = BigInt(now + 30 * 60);
    permits.batch = { details, spender: a.chain.executor, sigDeadline };
    permits.batchSig = await signTypedData(wagmiConfig, {
      domain: { name: "Permit2", chainId, verifyingContract: PERMIT2 },
      types: {
        PermitBatch: [{ name: "details", type: "PermitDetails[]" }, { name: "spender", type: "address" }, { name: "sigDeadline", type: "uint256" }],
        PermitDetails: [{ name: "token", type: "address" }, { name: "amount", type: "uint160" }, { name: "expiration", type: "uint48" }, { name: "nonce", type: "uint48" }],
      },
      primaryType: "PermitBatch",
      message: { details, spender: a.chain.executor, sigDeadline },
    });
  }

  // 4 · one call: mint in the owner's wallet, save the rules, top up the gas budget
  a.onStep?.("open");
  const open = {
    address: a.chain.executor,
    abi: executorAbi,
    functionName: "openWithRules",
    args: [
      {
        key: a.key,
        lower: a.lower,
        upper: a.upper,
        amount0: a.amount0,
        amount1: a.amount1,
        swap: false,
        slippageBps: a.slippageBps,
        expectedTick: a.expectedTick,
        maxDrift: a.maxDrift,
      },
      a.rules,
      permits,
    ],
    value: a.budget,
    chainId,
  } as const;
  // headroom so the new position's subscription (a caught call) isn't starved by the estimate
  const hash = await writeContract(wagmiConfig, { ...open, gas: await executorGas(open) });
  a.onStep?.("confirming", hash);
  const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId });
  if (receipt.status !== "success") throw new Error("The transaction reverted on-chain. Nothing was opened.");
  const minted = parseEventLogs({ abi: transferAbi, logs: receipt.logs, eventName: "Transfer" }).find(
    (l) => l.address.toLowerCase() === a.chain.positionManager.toLowerCase() && l.args.from === zeroAddress && l.args.to.toLowerCase() === a.owner.toLowerCase(),
  );
  return { hash, tokenId: minted?.args.id ?? null };
}
