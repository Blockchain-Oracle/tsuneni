// A save's rules as the Executor takes them: the server sends a plan's RuleInput[] as JSON with bigints as strings.
// Shared by the card's Approve (in the browser) and the connector's fee estimate (on the server).
import type { RuleInputArg } from "@/features/position/add-rule/encode";

const BIG = new Set(["tokenId", "triggerChainId", "amount", "limit", "minFees", "destChainId", "maxGasPrice"]);
export const parseInputs = (json: string) => JSON.parse(json, (k, v) => (BIG.has(k) && typeof v === "string" ? BigInt(v) : v)) as RuleInputArg[];
