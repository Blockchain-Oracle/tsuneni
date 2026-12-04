// Trade · Swap, on-chain parts: a quote from v4's quoter, and the Universal Router call that swaps in one pool.
// The Universal Router (2.1.2, deployed with v4-periphery a7af5b3) takes `execute(commands,
// inputs, deadline)`: PERMIT2_PERMIT (0x0a, an ERC-20 in: one signature, no extra transaction) then V4_SWAP (0x10) with
// the v4 actions SWAP_EXACT_IN_SINGLE (0x06), SETTLE_ALL (0x0c, at most the amount in) and TAKE_ALL (0x0f, at least the
// minimum out, enforced on-chain). Native ETH in pays with msg.value and needs no permit.
import { type Address, encodeAbiParameters, encodePacked, type Hex, parseAbi, parseAbiParameters, zeroAddress } from "viem";
import { getPublicClient, readContract, signTypedData } from "wagmi/actions";
import { PERMIT2, permit2Abi } from "@/lib/permit2-abi";
import { wagmiConfig } from "@/lib/wagmi";
import type { ChainConfig, ChainId, PoolKey } from "@/modes/testnet";

const CMD_PERMIT2_PERMIT = 0x0a;
const CMD_V4_SWAP = 0x10;
const SWAP_EXACT_IN_SINGLE = 0x06;
const SETTLE_ALL = 0x0c;
const TAKE_ALL = 0x0f;

export const routerAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);
const quoterAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct QuoteExactSingleParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }",
  "function quoteExactInputSingle(QuoteExactSingleParams params) returns (uint256 amountOut, uint256 gasEstimate)",
  // the quoter's own swap failed; inside it, NotEnoughLiquidity means the pool can't fill the whole amount
  "error UnexpectedRevertBytes(bytes revertData)",
  "error NotEnoughLiquidity(bytes32 poolId)",
]);

const POOL_KEY = "(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)";
const isNative = (a: string) => a.toLowerCase() === zeroAddress;

/** What `amountIn` of one side buys of the other right now (the quoter simulates the swap; it never sends one). */
export async function quote(chain: ChainConfig, key: PoolKey, zeroForOne: boolean, amountIn: bigint): Promise<bigint> {
  const client = getPublicClient(wagmiConfig, { chainId: chain.id as ChainId });
  const { result } = await client.simulateContract({
    address: chain.v4Quoter,
    abi: quoterAbi,
    functionName: "quoteExactInputSingle",
    args: [{ poolKey: key, zeroForOne, exactAmount: amountIn, hookData: "0x" }],
  });
  return result[0];
}

/** The swap's own input: the three v4 actions and their params. */
function v4SwapInput(key: PoolKey, zeroForOne: boolean, amountIn: bigint, minOut: bigint): Hex {
  const [inC, outC] = zeroForOne ? [key.currency0, key.currency1] : [key.currency1, key.currency0];
  const actions = encodePacked(["uint8", "uint8", "uint8"], [SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL]);
  const swap = encodeAbiParameters(parseAbiParameters(`(${POOL_KEY} poolKey, bool zeroForOne, uint128 amountIn, uint128 amountOutMinimum, uint256 minHopPriceX36, bytes hookData)`), [
    { poolKey: key, zeroForOne, amountIn, amountOutMinimum: minOut, minHopPriceX36: 0n, hookData: "0x" },
  ]);
  const settle = encodeAbiParameters(parseAbiParameters("address, uint256"), [inC, amountIn]);
  const take = encodeAbiParameters(parseAbiParameters("address, uint256"), [outC, minOut]);
  return encodeAbiParameters(parseAbiParameters("bytes, bytes[]"), [actions, [swap, settle, take]]);
}

export type PermitSingle = { details: { token: Address; amount: bigint; expiration: number; nonce: number }; spender: Address; sigDeadline: bigint };

/** A Permit2 signature letting the router pull exactly `amount` of `token` for the next 30 minutes (signed in the
 *  wallet; nothing is sent). */
export async function signRouterPermit(chain: ChainConfig, owner: Address, token: Address, amount: bigint): Promise<{ permit: PermitSingle; signature: Hex }> {
  const [, , nonce] = await readContract(wagmiConfig, { address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [owner, token, chain.universalRouter], chainId: chain.id });
  const now = Math.floor(Date.now() / 1000);
  const permit: PermitSingle = { details: { token, amount, expiration: now + 30 * 60, nonce: Number(nonce) }, spender: chain.universalRouter, sigDeadline: BigInt(now + 30 * 60) };
  const signature = await signTypedData(wagmiConfig, {
    domain: { name: "Permit2", chainId: chain.id, verifyingContract: PERMIT2 },
    types: {
      PermitSingle: [
        { name: "details", type: "PermitDetails" },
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
    primaryType: "PermitSingle",
    message: permit,
  });
  return { permit, signature };
}

/** The router call: a permit first when an ERC-20 goes in, then the swap. */
export function swapCall(chain: ChainConfig, key: PoolKey, zeroForOne: boolean, amountIn: bigint, minOut: bigint, deadline: number, permit?: { permit: PermitSingle; signature: Hex }) {
  const inC = zeroForOne ? key.currency0 : key.currency1;
  const swap = v4SwapInput(key, zeroForOne, amountIn, minOut);
  const commands: number[] = [];
  const inputs: Hex[] = [];
  if (permit) {
    commands.push(CMD_PERMIT2_PERMIT);
    inputs.push(
      encodeAbiParameters(parseAbiParameters("((address token, uint160 amount, uint48 expiration, uint48 nonce) details, address spender, uint256 sigDeadline), bytes"), [
        permit.permit,
        permit.signature,
      ]),
    );
  }
  commands.push(CMD_V4_SWAP);
  inputs.push(swap);
  const cmds = `0x${commands.map((c) => c.toString(16).padStart(2, "0")).join("")}` as Hex;
  return {
    address: chain.universalRouter,
    abi: routerAbi,
    functionName: "execute" as const,
    args: [cmds, inputs, BigInt(deadline)] as const,
    value: isNative(inC) ? amountIn : 0n,
    chainId: chain.id as ChainId,
  };
}

/** The least the swap must bring back: the quote less the slippage chosen (basis points). */
export const minOutOf = (quoted: bigint, slippageBps: number) => (quoted * BigInt(10_000 - slippageBps)) / 10_000n;
