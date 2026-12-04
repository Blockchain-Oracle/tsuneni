// What the bot shows comes from the app's own connector (<app>/mcp, apps/web/src/mcp): the same positions, values,
// PnL, rules, words and proof the app and the AI card show, built in one place. The bot reads; it never signs.
import type { ActivityData, LeadersData, LoopData, PositionData, PositionsData, RulesData, WhyData } from "../../web/src/mcp/views.ts";
import { tickPrice } from "./format.ts";
import { APP_URL, INDEXER } from "./words.ts";

export type { ActionV, ActivityData, LeaderRowV, LeadersData, LoopData, PositionData, PositionsData, PositionV, RuleRowV, RulesData, RuleV, WhyData } from "../../web/src/mcp/views.ts";

export class DataError extends Error {}

async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${APP_URL}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25", "user-agent": "tsuneni-telegram" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    signal: AbortSignal.timeout(30_000),
  });
  const raw = await res.text();
  const json = raw.trimStart().startsWith("{") ? raw : (raw.split("\n").filter((l) => l.startsWith("data: ")).at(-1)?.slice(6) ?? "");
  const body = JSON.parse(json || "null") as { result?: { isError?: boolean; structuredContent?: T; content?: { text?: string }[] } } | null;
  const r = body?.result;
  if (!r || r.isError || !r.structuredContent) throw new DataError(r?.content?.[0]?.text ?? "Tsuneni's app didn't answer");
  return r.structuredContent;
}

// a few seconds' cache: a tap on Refresh reads again; quick taps between screens don't
const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, ms: number, load: () => Promise<T>, fresh = false): Promise<T> {
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < ms) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 500) for (const [k, v] of cache) if (Date.now() - v.at > 60_000) cache.delete(k);
  return value;
}

export const positions = (address: string, fresh = false) => cached(`pos:${address.toLowerCase()}`, 15_000, () => call<PositionsData>("tsuneni_positions", { address, limit: 40 }), fresh);
export const position = (chain: string, tokenId: string, fresh = false) => cached(`one:${chain}:${tokenId}`, 10_000, () => call<PositionData>("tsuneni_position", { chain, tokenId }), fresh);
export const loop = (fresh = false) => cached("loop", 4_000, () => call<LoopData>("tsuneni_live_loop", {}), fresh);
export const why = () => cached("why", 60_000, () => call<WhyData>("tsuneni_why_omni", {}));
export const rules = (address: string, fresh = false) => cached(`rules:${address.toLowerCase()}`, 15_000, () => call<RulesData>("tsuneni_rules", { address }), fresh);
/** The board (top LPs by profit to date, top traders by a window), the same one the app and the AI card show. */
export const leaders = (kind: "lp" | "trader", window: string, me: string | undefined, fresh = false) =>
  cached(`lead:${kind}:${window}:${me ?? ""}`, 30_000, () => call<LeadersData>("tsuneni_leaders", { kind, window, ...(me ? { me } : {}) }), fresh);
export const activity = (address: string, fresh = false) => cached(`act:${address.toLowerCase()}`, 15_000, () => call<ActivityData>("tsuneni_activity", { address }), fresh);

// Straight from the indexer: what the connector doesn't carry (the Watcher's fuel, a pool's price history, budgets)
async function index<T>(path: string): Promise<T> {
  const r = await fetch(`${INDEXER}${path}`, { signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new DataError("Tsuneni's index didn't answer");
  return (await r.json()) as T;
}
export type Watcher = { watcher: string; state: "active" | "in-debt" | "paused" | "unknown"; balance?: string; debt?: string };
export const watcher = () => cached("watcher", 30_000, () => index<Watcher>("/watcher"));

/** A position's pool price over the last week, in the position's own price (for its chart). */
export async function week(p: { chainId: number; poolId: string; frame: { inverted: boolean; dec0: number; dec1: number } | null }): Promise<number[]> {
  if (!p.frame || !p.poolId) return [];
  const since = Math.floor(Date.now() / 1000) - 7 * 86400;
  const rows = await cached(`week:${p.chainId}:${p.poolId}`, 60_000, () => index<{ tick: number }[]>(`/pool/${p.chainId}/${p.poolId}/prices?since=${since}`)).catch(() => []);
  return rows.map((r) => tickPrice(r.tick, p.frame!));
}

export type Account = {
  rules: { chainId: number; executor: string; ruleId: string; status: number; tokenId: string | null }[];
  budgets: { chainId: number; executor: string; balance: string }[];
};
export const account = (address: string) => cached(`acct:${address.toLowerCase()}`, 30_000, () => index<Account>(`/account/${address.toLowerCase()}`));
