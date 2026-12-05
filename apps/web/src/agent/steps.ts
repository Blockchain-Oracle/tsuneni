// What the agent may put in a plan: the three jobs in the tickets' own terms (prices in the quote token, amounts in the
// token spent), never calldata, ticks or raw units. The server turns each step into the Executor's rules with the
// same encoders the tickets use (./plan.ts), so a plan can only ask for what a ticket could.
import { z } from "zod";

const chain = z.enum(["base", "unichain"]).describe("base = Base Sepolia (Base on Mainnet), unichain = Unichain Sepolia (Unichain on Mainnet)");
const pool = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/)
  .optional()
  .describe("the pool id (0x…64 hex) from the pool tool; leave it out for the chain's main ETH/USDC pool");
const price = z.number().positive();

export const orderStep = z.object({
  kind: z.literal("order"),
  chain,
  pool,
  side: z.enum(["sell", "buy"]).describe("sell ETH, or buy ETH with USDC"),
  type: z.enum(["tp", "sl", "both", "dip", "pump"]).describe("sell: tp (take profit, a rise), sl (stop loss, a fall), both (whichever first); buy: dip (a fall), pump (a rise)"),
  at: price.optional().describe("the one price for tp, sl, dip or pump (quote per base, e.g. USDC per ETH)"),
  fallsTo: price.optional().describe("both: the stop"),
  risesTo: price.optional().describe("both: the take profit"),
  trailPct: z.number().min(0.1).max(50).optional().describe("sl or dip only: trail this % from the best (sl) or the low (dip) instead of a fixed price"),
  amount: z.number().positive().optional().describe("what it spends: ETH for a sell, USDC for a buy"),
  all: z.boolean().optional().describe("sell only: all the ETH the wallet holds when it fires"),
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]).optional().describe("how long it stays live (default 30)"),
  slippagePct: z.union([z.literal(0.5), z.literal(1), z.literal(3)]).optional().describe("how far from the level it may fill (default 1)"),
  thenTakeProfit: price.optional().describe("buy only: after it fills, sell what it bought if the price rises to this"),
  thenStop: price.optional().describe("buy only: after it fills, sell what it bought if the price falls to this (give both)"),
});

export const recurringStep = z.object({
  kind: z.literal("recurring"),
  chain,
  pool,
  side: z.enum(["buy", "sell"]),
  each: z.number().positive().describe("per time: USDC for a buy, ETH for a sell"),
  times: z.number().int().min(2).max(100).describe("how many times"),
  every: z.enum(["hour", "day", "week"]),
});

export const mixStep = z.object({
  kind: z.literal("mix"),
  chain,
  pool,
  quotePct: z.number().min(5).max(95).describe("the share kept in USDC by value, e.g. 50 for 50 / 50"),
  offByPct: z.number().min(1).max(20).describe("act when the mix is off by more than this many percentage points"),
  every: z.enum(["1 h", "6 h", "1 day"]).describe("act at most this often"),
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]).optional(),
});

export const protectStep = z.object({
  kind: z.literal("protect"),
  chain,
  tokenId: z.string().regex(/^\d+$/).describe("the position's number"),
  rule: z.enum(["keep", "exit", "trailing", "fees"]).describe("keep = follow the price (re-range when it leaves); exit = close at a price; trailing = close if it turns trailPct from its best; fees = collect or compound on a clock"),
  fallsTo: price.optional().describe("exit: close if the price falls to this"),
  risesTo: price.optional().describe("exit: close if the price rises to this"),
  payout: z.enum(["both", "quote", "base"]).optional().describe("exit, trailing: pay out in both tokens, USDC, or ETH"),
  bufferPct: z.number().min(0).max(20).optional().describe("keep: how far past an edge before it re-ranges"),
  stopAt: price.optional().describe("keep: also close the position if the price falls to this"),
  trailPct: z.number().min(0.1).max(50).optional(),
  feeMode: z.enum(["collect", "compound"]).optional(),
  everyHours: z.number().min(1).max(720).optional(),
});

export const copyStep = z.object({
  kind: z.literal("copy"),
  leader: z.string().regex(/^0x[0-9a-fA-F]{40}$/).describe("the wallet to copy, from the traders tool"),
  what: z.enum(["swaps", "positions"]).describe("their trades, or their liquidity"),
  putIn: z.number().positive().describe("USDC to put in"),
  perTrade: z.number().positive().optional().describe("the most one copied trade may use, USDC"),
});

export const planStep = z.discriminatedUnion("kind", [orderStep, recurringStep, mixStep, protectStep, copyStep]);
export type PlanStep = z.infer<typeof planStep>;
export const planSteps = z.array(planStep).min(1).max(6);
