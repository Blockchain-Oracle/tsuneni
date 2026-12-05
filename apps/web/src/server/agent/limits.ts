// The agent's limits (server only), so a public app on Abu's OpenAI key can't run away:
//  · per IP: messages an hour and voice minutes a day, in this process (a deploy resets them; acceptable);
//  · a daily dollar ceiling for chat and voice together, in Postgres: each turn reserves its most it can cost before
//    it streams, and settles to what it really cost from the response's usage (context/acceptance/S18-agent.md, 8).
// The client IP is the one Coolify's proxy saw (it strips what clients send); IPv6 counts per /64.
import { VOICE_DAY_MIN } from "@/agent/voice-words";
import { ledger } from "@/server/try/db";

/** gpt-6-luna, $ per 1M tokens (developers.openai.com/api/docs/models/gpt-6-luna, 2026-12-05). */
export const CHAT_PRICE = { input: 0.1, cached: 0.01, cacheWrite: 0.125, output: 0.5 };
/** gpt-live-1.1, $ a minute active (it bills 15 s at start). */
export const VOICE_PER_MIN = 0.05;
/** The most one chat turn may cost: 6 steps of up to ~25k fresh input tokens, and its output cap. */
export const TURN_MAX_USD = (6 * 25_000 * CHAT_PRICE.input + 6 * 1_200 * CHAT_PRICE.output) / 1e6;
export const MESSAGES_PER_HOUR = 40;
export const VOICE_MIN_PER_DAY = VOICE_DAY_MIN;
export { VOICE_SESSION_MIN } from "@/agent/voice-words";
const DAILY_USD = Number(process.env.AGENT_DAILY_USD || 5);

export function clientIp(req: Request): string {
  const raw = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!raw.includes(":")) return raw;
  const [head] = raw.split("::");
  return head!.split(":").slice(0, 4).join(":") + "::/64";
}

const hits = new Map<string, number[]>();
/** A message from this IP within the hour's allowance? If not, the seconds until one opens. */
export function takeMessage(ip: string): { ok: true } | { ok: false; retryIn: number } {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= MESSAGES_PER_HOUR) return { ok: false, retryIn: Math.ceil((recent[0]! + 3_600_000 - now) / 1000) };
  recent.push(now);
  hits.set(ip, recent);
  return { ok: true };
}

const checks = new Map<string, number[]>();
/** The plan card's own checks (no model, but chain reads): 240 an hour per IP. */
export function takeCheck(ip: string): { ok: true } | { ok: false; retryIn: number } {
  const now = Date.now();
  const recent = (checks.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 240) return { ok: false, retryIn: Math.ceil((recent[0]! + 3_600_000 - now) / 1000) };
  recent.push(now);
  checks.set(ip, recent);
  return { ok: true };
}

const voice = new Map<string, { day: string; min: number }>();
const today = () => new Date().toISOString().slice(0, 10);
/** Minutes of voice left today for this IP. */
export function voiceLeft(ip: string) {
  const v = voice.get(ip);
  return VOICE_MIN_PER_DAY - (v && v.day === today() ? v.min : 0);
}
export function spendVoice(ip: string, min: number) {
  const v = voice.get(ip);
  voice.set(ip, { day: today(), min: (v && v.day === today() ? v.min : 0) + min });
}

let ready: Promise<boolean> | null = null;
async function sql() {
  const s = await ledger();
  if (!s) return null;
  ready ??= (async () => {
    await s`create schema if not exists agent`;
    await s`create table if not exists agent.spend (day date primary key, usd numeric not null default 0)`;
    return true;
  })().catch(() => {
    ready = null;
    return false;
  });
  return (await ready) ? s : null;
}

/** Hold `usd` of today's ceiling; false when it would pass it. Without a database (local dev) there is no ceiling. */
export async function reserve(usd: number): Promise<boolean> {
  const s = await sql();
  if (!s) return true;
  const rows = await s`
    insert into agent.spend (day, usd) values ((now() at time zone 'utc')::date, ${usd})
    on conflict (day) do update set usd = agent.spend.usd + ${usd}
      where agent.spend.usd + ${usd} <= ${DAILY_USD}
    returning usd`;
  return rows.length > 0;
}

/** Give back what a turn held and didn't use (negative when it cost more, which the next reserve sees). */
export async function settle(held: number, spent: number) {
  const s = await sql();
  if (!s) return;
  await s`update agent.spend set usd = greatest(0, usd - ${held - spent}) where day = (now() at time zone 'utc')::date`.catch(() => undefined);
}

/** What a turn cost, from its usage. */
export function chatCost(u: { inputTokens?: number; inputTokenDetails?: { noCacheTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number }; outputTokens?: number }) {
  const d = u.inputTokenDetails ?? {};
  const fresh = d.noCacheTokens ?? Math.max(0, (u.inputTokens ?? 0) - (d.cacheReadTokens ?? 0) - (d.cacheWriteTokens ?? 0));
  return ((fresh * CHAT_PRICE.input + (d.cacheReadTokens ?? 0) * CHAT_PRICE.cached + (d.cacheWriteTokens ?? 0) * CHAT_PRICE.cacheWrite + (u.outputTokens ?? 0) * CHAT_PRICE.output) / 1e6);
}
