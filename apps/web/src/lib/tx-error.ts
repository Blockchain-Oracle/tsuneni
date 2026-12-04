// A failed wallet call in plain words. It reads viem's error chain: the contract's own revert name, never a word found
// anywhere in the message (every open's arguments carry "maxDrift", and matching that called an empty wallet a moved
// price), then the wallet's refusal and the node's "insufficient funds". Errors are matched by name, not instanceof:
// two copies of viem (a script runner, a wallet connector's own) make instanceof miss.

type ViemLike = Error & { shortMessage?: string; walk?: (fn: (x: unknown) => boolean) => unknown };
const asViem = (e: unknown): ViemLike | null => (e instanceof Error && typeof (e as ViemLike).walk === "function" ? (e as ViemLike) : null);

/** The custom error a contract call reverted with ("Drift", "BadRule", …), or null. */
export function revertName(e: unknown): string | null {
  const rev = asViem(e)?.walk?.((x) => (x as Error | null)?.name === "ContractFunctionRevertedError") as { data?: { errorName?: string } } | null;
  return rev?.data?.errorName ?? null;
}

/** `nothing` says what didn't happen ("Nothing was opened."); `moved` is the sentence for a price that moved. */
export function txError(e: unknown, nothing: string, moved = "The price moved while you were signing."): string {
  const v = asViem(e);
  const short = v?.shortMessage ?? (e instanceof Error ? e.message : String(e));
  const full = e instanceof Error ? e.message : String(e);
  if (/user rejected|rejected the request|denied|declined/i.test(short)) return `You declined in your wallet. ${nothing}`;
  if (/insufficient funds|exceeds the balance of the account/i.test(full)) return `Not enough ETH for this and its network fee. ${nothing}`;
  const name = revertName(e);
  if (name === "Drift") return `${moved} ${nothing} Try again.`;
  if (name === "NoLiquidity") return `The pool has no liquidity in that range to work with. ${nothing}`;
  if (name === "InsufficientBudget") return `Your gas budget is too low for this. Top it up, then try again. ${nothing}`;
  if (/does not match the target chain|switch.*chain|chain.*mismatch/i.test(short)) return `Your wallet is on another chain. Switch it, then try again. ${nothing}`;
  if (name) return `The contract refused it (${name}). ${nothing}`;
  return short.split("\n")[0]!.slice(0, 220);
}
