// "Open with rules": mint a position and save its rules in one Executor call (openWithRules), with the position
// manager's permitForAll and a Permit2 batch signed beforehand, so a first-time wallet needs only the one-time token
// approvals and a test wallet needs no prompt at all. Domains and types from the installed v4-periphery and Permit2.
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { type Abi, type Address, type Hex, erc20Abi, maxUint256, parseAbi, parseEventLogs, zeroAddress } from "viem";
import { readContract, signTypedData, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { positionManagerAbi } from "@/lib/chain";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import type { ChainConfig, ChainId, PoolKey } from "@/modes/testnet";
import { type Approval, canBatch, sendApprovals } from "@/lib/batch";
import { PERMIT2, permit2Details } from "@/lib/permit2";
import { emptyPermits, type RuleInputArg } from "@/features/position/add-rule/encode";

const transferAbi = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 indexed id)"]);
// the same topic as an ERC-721 Transfer, but the amount isn't indexed: decoding with this ABI keeps only token moves
const erc20TransferAbi = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 value)"]);

/** What a token did in the open: pulled from the wallet, and what came back to it (what didn't fit, dust). */
export type Moved = { token: Address; out: bigint; back: bigint };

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
  /** one-token deposits: the Executor swaps the right share first (bounded by slippage, after the drift check) */
  swap?: boolean;
  /** Move to v4: the tokens come from this Uniswap v3 position (its liquidity and fees, bounded by min0/min1),
   *  not from the wallet; the v3 NFT is approved to the Executor first, then `moveFromV3` burns it and opens v4 */
  fromV3?: { tokenId: bigint; min0: bigint; min1: bigint; npm: Address; approved: boolean };
  onStep?: (step: OpenStep, hash?: Hex) => void;
};

/** Runs the whole sequence; returns the transaction and the new position's id (from its mint) once mined. */
export async function openWithRules(a: OpenArgs): Promise<{ hash: Hex; tokenId: bigint | null; moved: Moved[] }> {
  const chainId = a.chain.id;
  await onChain(chainId);
  // a v3 move pulls nothing from the wallet: its tokens come out of the v3 position inside the call
  const tokens = a.fromV3
    ? []
    : [
        { token: a.key.currency0, amount: a.amount0 },
        { token: a.key.currency1, amount: a.amount1 },
      ].filter((t) => t.amount > 0n && t.token !== "0x0000000000000000000000000000000000000000");

  // 1 · one-time: each token approved to Permit2 (an ERC-20 approval, not a spend)
  const short: { token: Address; amount: bigint }[] = [];
  for (const t of tokens) {
    const allowed = await readContract(wagmiConfig, { address: t.token, abi: erc20Abi, functionName: "allowance", args: [a.owner, PERMIT2], chainId });
    if (allowed < t.amount) short.push(t);
  }
  const approved = await readContract(wagmiConfig, {
    address: a.chain.positionManager,
    abi: positionManagerAbi,
    functionName: "isApprovedForAll",
    args: [a.owner, a.chain.executor],
    chainId,
  });
  // a position with no rules needs no permission: it's minted to the wallet and stays there
  const needsPermission = !approved && a.rules.length > 0;
  const approvals: Approval[] = short.map((t) => ({ address: t.token, abi: erc20Abi as Abi, functionName: "approve", args: [PERMIT2, maxUint256] }));
  // the v3 NFT, approved to the Executor for this one move
  if (a.fromV3 && !a.fromV3.approved)
    approvals.push({ address: a.fromV3.npm, abi: parseAbi(["function approve(address to, uint256 tokenId)"]) as Abi, functionName: "approve", args: [a.chain.executor, a.fromV3.tokenId] });
  // a wallet that batches signs the approvals and the position permission as one prompt (no permit signature then)
  const batched = approvals.length + (needsPermission ? 1 : 0) > 1 && (await canBatch(chainId));
  if (batched) {
    a.onStep?.("approve-token");
    if (needsPermission) approvals.push({ address: a.chain.positionManager, abi: positionManagerAbi as Abi, functionName: "setApprovalForAll", args: [a.chain.executor, true] });
    await sendApprovals(chainId, approvals);
  } else if (approvals.length) {
    a.onStep?.("approve-token");
    await sendApprovals(chainId, approvals);
  }

  const now = Math.floor(Date.now() / 1000);
  const permits = { ...emptyPermits };

  // 2 · the Executor allowed on the owner's positions (a signature, consumed inside the same call)
  if (needsPermission && !batched) {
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
    // added to what an open order may still pull, never replacing it
    const details = await permit2Details(chainId as ChainId, a.owner, a.chain.executor, tokens, now + 3600);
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
  const openInput = {
    key: a.key,
    lower: a.lower,
    upper: a.upper,
    amount0: a.amount0,
    amount1: a.amount1,
    swap: a.swap ?? false,
    slippageBps: a.slippageBps,
    expectedTick: a.expectedTick,
    maxDrift: a.maxDrift,
  };
  if (a.fromV3) {
    const move = { address: a.chain.executor, abi: executorAbi, functionName: "moveFromV3", args: [a.fromV3.tokenId, a.fromV3.min0, a.fromV3.min1, openInput, a.rules, permits], value: a.budget, chainId } as const;
    const mhash = await writeContract(wagmiConfig, { ...move, gas: await executorGas(move) });
    a.onStep?.("confirming", mhash);
    const mreceipt = await waitForTransactionReceipt(wagmiConfig, { hash: mhash, chainId });
    if (mreceipt.status !== "success") throw new Error("The transaction reverted on-chain. Nothing moved.");
    const mminted = parseEventLogs({ abi: transferAbi, logs: mreceipt.logs, eventName: "Transfer" }).find(
      (l) => l.address.toLowerCase() === a.chain.positionManager.toLowerCase() && l.args.from === zeroAddress && l.args.to.toLowerCase() === a.owner.toLowerCase(),
    );
    return { hash: mhash, tokenId: mminted?.args.id ?? null, moved: [] };
  }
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
        swap: a.swap ?? false,
        slippageBps: a.slippageBps,
        expectedTick: a.expectedTick,
        maxDrift: a.maxDrift,
      },
      a.rules,
      permits,
    ],
    // native ETH in the position (currency0 is ETH on Mainnet's pools) rides as value with the budget: the Executor
    // takes amount0 from msg.value and credits only the rest to the budget
    value: a.budget + (a.key.currency0 === "0x0000000000000000000000000000000000000000" ? a.amount0 : 0n),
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
  // reconcile from the receipt: what each of the pool's tokens took from the wallet and gave back
  const owner = a.owner.toLowerCase();
  const pair = [a.key.currency0, a.key.currency1].map((t) => t.toLowerCase());
  const moves = parseEventLogs({ abi: erc20TransferAbi, logs: receipt.logs.filter((l) => pair.includes(l.address.toLowerCase())), eventName: "Transfer", strict: false });
  const moved = pair.map((token) => {
    const mine = moves.filter((m) => m.address.toLowerCase() === token);
    const out = mine.filter((m) => m.args.from?.toLowerCase() === owner).reduce((x, m) => x + (m.args.value ?? 0n), 0n);
    const back = mine.filter((m) => m.args.to?.toLowerCase() === owner).reduce((x, m) => x + (m.args.value ?? 0n), 0n);
    return { token: token as Address, out, back };
  });
  return { hash, tokenId: minted?.args.id ?? null, moved };
}
