// The gas budget a save tops up: pure, so the agent's plan check prices a plan the way the ticket's save does.
import { parseEther } from "viem";

/** Under this, a save adds to the budget. */
export const SHORT_BUDGET = parseEther("0.0001");
/** What a save adds (plus anything owed). */
export const TOP_UP = parseEther("0.0003");

/** The ETH a save sends with createRules for this budget: nothing while it's above the floor. */
export const topUpFor = (balance: bigint, owed: bigint) => (balance < SHORT_BUDGET ? TOP_UP + owed : 0n);
