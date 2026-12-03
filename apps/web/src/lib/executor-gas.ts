// Gas headroom for every write to our Executor, wherever it is built (the app's wallet calls in lib/wagmi.ts, the AI
// connector's unsigned steps in src/mcp/rule.ts). The Executor makes some calls under try/catch (subscribing to a new
// position, a payout's swap, Act now's action); an estimate is the least gas at which the outer call doesn't revert,
// so a caught call could run out of gas with nothing failing. The headroom keeps them fed.
export const EXECUTOR_HEADROOM = 250_000n;

/** The estimate plus headroom, never below `floor`. */
export const withHeadroom = (estimate: bigint, floor = 0n) => (estimate + EXECUTOR_HEADROOM > floor ? estimate + EXECUTOR_HEADROOM : floor);
