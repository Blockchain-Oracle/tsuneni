// Permit2's address and the two views the app reads, with no wallet code: lib/chain.ts imports these, and the server
// (the AI connector, the live loop) imports lib/chain, which must never reach the browser's wallet config.
import { type Address, parseAbi } from "viem";

export const PERMIT2: Address = "0x000000000022D473030F116dDEE9F6B43aC78BA3";

export const permit2Abi = parseAbi([
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function lockdown((address token, address spender)[] approvals)",
  // the owner's own allowance for a spender (AllowanceTransfer): Trade's Fix when a saved order's permit didn't take,
  // revoking one (amount 0), and the swap's allowance for the Universal Router
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
  // a signed PermitBatch submitted by the owner: sets allowances for a spender that takes no permit itself (the
  // CopyExecutor pulls a follower's tokens at copy time, as Permit2's AllowanceTransfer)
  "function permit(address owner, ((address token, uint160 amount, uint48 expiration, uint48 nonce)[] details, address spender, uint256 sigDeadline) permitBatch, bytes signature)",
]);
