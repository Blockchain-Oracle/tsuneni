// Permit2's address and the two views the app reads, with no wallet code: lib/chain.ts imports these, and the server
// (the AI connector, the live loop) imports lib/chain, which must never reach the browser's wallet config.
import { type Address, parseAbi } from "viem";

export const PERMIT2: Address = "0x000000000022D473030F116dDEE9F6B43aC78BA3";

export const permit2Abi = parseAbi([
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function lockdown((address token, address spender)[] approvals)",
]);
