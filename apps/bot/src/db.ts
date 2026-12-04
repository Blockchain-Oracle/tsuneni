// The bot's own state, in a `telegram` schema of the Postgres the Try ledger uses (created on start). It keeps the
// least it needs: a chat id, the public addresses it follows, one-time link codes, and what it sent (so nothing is
// sent twice across restarts, and a message can be edited when its proof completes). No names, usernames or numbers.
import postgres from "postgres";

type Sql = ReturnType<typeof postgres>;
let sql: Sql | null = null;

export async function db(): Promise<Sql> {
  if (sql) return sql;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const s = postgres(url, { max: 4, idle_timeout: 30, connect_timeout: 10, onnotice: () => {} });
  await s`create schema if not exists telegram`;
  await s`create table if not exists telegram.chats (
    chat_id bigint primary key,
    muted_until timestamptz,
    created_at timestamptz not null default now()
  )`;
  await s`create table if not exists telegram.follows (
    chat_id bigint not null,
    address text not null,
    followed_at timestamptz not null default now(),
    primary key (chat_id, address)
  )`;
  await s`create index if not exists follows_address on telegram.follows (address)`;
  // made by the web app (POST /api/telegram/link), used once by /start l_<code>
  await s`create table if not exists telegram.link_codes (
    code text primary key,
    address text not null,
    expires_at timestamptz not null,
    used_at timestamptz,
    chat_id bigint
  )`;
  await s`create table if not exists telegram.sent (
    event_key text not null,
    chat_id bigint not null,
    message_id integer,
    complete boolean not null default false,
    created_at timestamptz not null default now(),
    primary key (event_key, chat_id)
  )`;
  // what each chat wants (S14): the wallet Home shows, the alert kinds it gets, a daily summary hour (UTC)
  await s`alter table telegram.chats add column if not exists active_address text`;
  await s`alter table telegram.chats add column if not exists alerts jsonb not null default '{}'::jsonb`;
  await s`alter table telegram.chats add column if not exists daily_hour smallint`;
  await s`alter table telegram.chats add column if not exists daily_sent_on date`;
  await s`alter table telegram.follows add column if not exists label text`;
  await s`alter table telegram.follows add column if not exists linked boolean not null default false`;
  await s`alter table telegram.chats add column if not exists tz_minutes smallint`;
  await s`alter table telegram.chats add column if not exists quiet_hours boolean not null default false`;
  await s`alter table telegram.chats add column if not exists panel_message integer`;
  await s`create table if not exists telegram.position_mutes (
    chat_id bigint not null,
    chain_id integer not null,
    token_id text not null,
    primary key (chat_id, chain_id, token_id)
  )`;
  // the last state seen per address and thing (a position's "needs you", a rule's state, a chain's budget), so an alert
  // goes out once when it changes, not on every read
  await s`create table if not exists telegram.watch_state (
    address text not null,
    key text not null,
    value text not null,
    changed_at timestamptz not null default now(),
    primary key (address, key)
  )`;
  // a chat waiting for a typed answer (an address to follow, a wallet's name)
  await s`create table if not exists telegram.prompts (
    chat_id bigint primary key,
    kind text not null,
    arg text,
    created_at timestamptz not null default now()
  )`;
  sql = s;
  return s;
}

/** What a chat hears, per kind: on (with sound), silent (no sound), off. */
export type Level = "on" | "silent" | "off";
export const ALERT_KINDS = ["acted", "skipped", "needs", "out", "back", "edge", "trigger", "budget", "moves", "copies", "digest"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
/** Defaults for your own wallet; a watched wallet (not linked from Tsuneni) hears only what its rules did and copied. */
export const DEFAULT_LEVEL: Record<AlertKind, Level> = { acted: "on", skipped: "silent", needs: "on", out: "on", back: "silent", edge: "off", trigger: "off", budget: "on", moves: "on", copies: "on", digest: "off" };
export type Chat = {
  chatId: number;
  active: string | null;
  levels: Record<AlertKind, Level>;
  pausedUntil: number | null;
  dailyHour: number | null;
  /** minutes east of UTC, from "what time is it where you are?" (null until asked) */
  tz: number | null;
  quiet: boolean;
  panel: number | null;
  /** "near the edge" / "near a trigger": within this many percent */
  near: number;
};

export async function chat(chatId: number): Promise<Chat> {
  const s = await db();
  await s`insert into telegram.chats (chat_id) values (${chatId}) on conflict do nothing`;
  const [r] = await s`select active_address, alerts, muted_until, daily_hour, tz_minutes, quiet_hours, panel_message from telegram.chats where chat_id = ${chatId}`;
  const raw = (r?.alerts ?? {}) as Partial<Record<AlertKind, Level>> & { near?: number };
  const levels = Object.fromEntries(ALERT_KINDS.map((k) => [k, raw[k] ?? DEFAULT_LEVEL[k]])) as Record<AlertKind, Level>;
  const until = r?.muted_until ? new Date(r.muted_until).getTime() : null;
  return {
    chatId,
    active: (r?.active_address as string) ?? null,
    levels,
    pausedUntil: until && until > Date.now() ? until : null,
    dailyHour: r?.daily_hour ?? null,
    tz: r?.tz_minutes ?? null,
    quiet: !!r?.quiet_hours,
    panel: r?.panel_message ?? null,
    near: typeof raw.near === "number" ? raw.near : 2,
  };
}
export async function setNear(chatId: number, pct: number) {
  const s = await db();
  await s`update telegram.chats set alerts = alerts || ${s.json({ near: pct })} where chat_id = ${chatId}`;
}

export async function setLevel(chatId: number, kind: AlertKind, level: Level) {
  const s = await db();
  await s`update telegram.chats set alerts = alerts || ${s.json({ [kind]: level })} where chat_id = ${chatId}`;
}
export async function setTz(chatId: number, minutes: number) {
  const s = await db();
  await s`update telegram.chats set tz_minutes = ${minutes} where chat_id = ${chatId}`;
}
export async function setQuiet(chatId: number, on: boolean) {
  const s = await db();
  await s`update telegram.chats set quiet_hours = ${on} where chat_id = ${chatId}`;
}
export async function setPanel(chatId: number, messageId: number | null) {
  const s = await db();
  await s`update telegram.chats set panel_message = ${messageId} where chat_id = ${chatId}`;
}
export async function markLinked(chatId: number, address: string) {
  const s = await db();
  await s`update telegram.follows set linked = true where chat_id = ${chatId} and address = ${address.toLowerCase()}`;
}
export async function setDaily(chatId: number, hour: number | null) {
  const s = await db();
  await s`update telegram.chats set daily_hour = ${hour} where chat_id = ${chatId}`;
}
export async function setActive(chatId: number, address: string | null) {
  const s = await db();
  await s`update telegram.chats set active_address = ${address?.toLowerCase() ?? null} where chat_id = ${chatId}`;
}
export async function setLabel(chatId: number, address: string, label: string | null) {
  const s = await db();
  await s`update telegram.follows set label = ${label} where chat_id = ${chatId} and address = ${address.toLowerCase()}`;
}
export type Wallet = { address: string; label: string | null; linked: boolean };
export async function wallets(chatId: number): Promise<Wallet[]> {
  const s = await db();
  const rows = await s`select address, label, linked from telegram.follows where chat_id = ${chatId} order by linked desc, followed_at`;
  return rows.map((r) => ({ address: r.address as string, label: (r.label as string) ?? null, linked: !!r.linked }));
}

/** Every chat following an address, with what it wants to hear (alerts read this). */
export async function audience(address: string): Promise<{ chatId: number; linked: boolean; label: string | null; since: number }[]> {
  const s = await db();
  const rows = await s`select chat_id, linked, label, followed_at from telegram.follows where address = ${address.toLowerCase()}`;
  return rows.map((r) => ({ chatId: Number(r.chat_id), linked: !!r.linked, label: (r.label as string) ?? null, since: new Date(r.followed_at).getTime() }));
}
export async function followedAddresses(): Promise<string[]> {
  const s = await db();
  const rows = await s`select distinct address from telegram.follows`;
  return rows.map((r) => r.address as string);
}

export async function mutePosition(chatId: number, chainId: number, tokenId: string, on: boolean) {
  const s = await db();
  if (on) await s`insert into telegram.position_mutes (chat_id, chain_id, token_id) values (${chatId}, ${chainId}, ${tokenId}) on conflict do nothing`;
  else await s`delete from telegram.position_mutes where chat_id = ${chatId} and chain_id = ${chainId} and token_id = ${tokenId}`;
}
export async function mutedPositions(chatId: number): Promise<Set<string>> {
  const s = await db();
  const rows = await s`select chain_id, token_id from telegram.position_mutes where chat_id = ${chatId}`;
  return new Set(rows.map((r) => `${r.chain_id}:${r.token_id}`));
}

/** Compare and store a thing's state: the previous value (null the first time it's seen). */
export async function swapState(address: string, key: string, value: string): Promise<string | null> {
  const s = await db();
  const [prev] = await s`select value from telegram.watch_state where address = ${address} and key = ${key}`;
  if (prev?.value === value) return value;
  await s`insert into telegram.watch_state (address, key, value) values (${address}, ${key}, ${value})
    on conflict (address, key) do update set value = ${value}, changed_at = now()`;
  return (prev?.value as string) ?? null;
}

export async function setPrompt(chatId: number, kind: string | null, arg: string | null = null) {
  const s = await db();
  if (!kind) await s`delete from telegram.prompts where chat_id = ${chatId}`;
  else await s`insert into telegram.prompts (chat_id, kind, arg) values (${chatId}, ${kind}, ${arg}) on conflict (chat_id) do update set kind = ${kind}, arg = ${arg}, created_at = now()`;
}
export async function prompt(chatId: number): Promise<{ kind: string; arg: string | null } | null> {
  const s = await db();
  const [r] = await s`select kind, arg from telegram.prompts where chat_id = ${chatId} and created_at > now() - interval '10 minutes'`;
  return r ? { kind: r.kind as string, arg: (r.arg as string) ?? null } : null;
}

/** Chats whose daily summary is due this hour (UTC) and not sent today. */
export async function dailyDue(hour: number): Promise<number[]> {
  const s = await db();
  const rows = await s`update telegram.chats set daily_sent_on = (now() at time zone 'utc')::date
    where daily_hour = ${hour} and (daily_sent_on is null or daily_sent_on < (now() at time zone 'utc')::date)
    returning chat_id`;
  return rows.map((r) => Number(r.chat_id));
}

export const MAX_FOLLOWS = 5;

export async function follow(chatId: number, address: string): Promise<"ok" | "full" | "already"> {
  const s = await db();
  const a = address.toLowerCase();
  return s.begin(async (tx) => {
    await tx`insert into telegram.chats (chat_id) values (${chatId}) on conflict do nothing`;
    const [have] = await tx`select 1 from telegram.follows where chat_id = ${chatId} and address = ${a}`;
    if (have) return "already" as const;
    const [{ n }] = await tx`select count(*)::int as n from telegram.follows where chat_id = ${chatId}`;
    if (n >= MAX_FOLLOWS) return "full" as const;
    await tx`insert into telegram.follows (chat_id, address) values (${chatId}, ${a})`;
    return "ok" as const;
  });
}

export async function unfollow(chatId: number, address: string) {
  const s = await db();
  await s`delete from telegram.follows where chat_id = ${chatId} and address = ${address.toLowerCase()}`;
}

export async function followsOf(chatId: number): Promise<string[]> {
  const s = await db();
  const rows = await s`select address from telegram.follows where chat_id = ${chatId} order by followed_at`;
  return rows.map((r) => r.address as string);
}

/** Every followed address with its chats and when each started following (alerts start from then). */
export async function followers(): Promise<Map<string, { chatId: number; since: number }[]>> {
  const s = await db();
  const rows = await s`select f.chat_id, f.address, f.followed_at, c.muted_until from telegram.follows f
    join telegram.chats c on c.chat_id = f.chat_id`;
  const out = new Map<string, { chatId: number; since: number }[]>();
  const now = Date.now();
  for (const r of rows) {
    if (r.muted_until && new Date(r.muted_until).getTime() > now) continue;
    const list = out.get(r.address) ?? [];
    list.push({ chatId: Number(r.chat_id), since: new Date(r.followed_at).getTime() });
    out.set(r.address, list);
  }
  return out;
}

/** Use a one-time link code: the address it was made for, or why not. */
export async function useCode(code: string, chatId: number): Promise<{ address: string } | { error: "unknown" | "used" | "expired" }> {
  const s = await db();
  return s.begin(async (tx) => {
    const [row] = await tx`select address, expires_at, used_at from telegram.link_codes where code = ${code} for update`;
    if (!row) return { error: "unknown" as const };
    if (row.used_at) return { error: "used" as const };
    if (new Date(row.expires_at).getTime() < Date.now()) return { error: "expired" as const };
    await tx`update telegram.link_codes set used_at = now(), chat_id = ${chatId} where code = ${code}`;
    return { address: row.address as string };
  });
}

export async function mute(chatId: number, until: Date | null) {
  const s = await db();
  await s`insert into telegram.chats (chat_id, muted_until) values (${chatId}, ${until})
    on conflict (chat_id) do update set muted_until = ${until}`;
}

export async function forget(chatId: number) {
  const s = await db();
  await s`delete from telegram.position_mutes where chat_id = ${chatId}`;
  await s`delete from telegram.prompts where chat_id = ${chatId}`;
  await s`delete from telegram.follows where chat_id = ${chatId}`;
  await s`delete from telegram.sent where chat_id = ${chatId}`;
  await s`delete from telegram.chats where chat_id = ${chatId}`;
}

/** Record a send before it happens (true = this chat hasn't had it yet). */
export async function claim(eventKey: string, chatId: number): Promise<boolean> {
  const s = await db();
  const rows = await s`insert into telegram.sent (event_key, chat_id) values (${eventKey}, ${chatId}) on conflict do nothing returning 1`;
  return rows.length > 0;
}

export async function sentMessage(eventKey: string, chatId: number, messageId: number, complete: boolean) {
  const s = await db();
  await s`update telegram.sent set message_id = ${messageId}, complete = ${complete} where event_key = ${eventKey} and chat_id = ${chatId}`;
}

/** Messages sent before their proof was complete, to edit once it is. */
export async function incomplete(): Promise<{ eventKey: string; chatId: number; messageId: number }[]> {
  const s = await db();
  const rows = await s`select event_key, chat_id, message_id from telegram.sent
    where not complete and message_id is not null and created_at > now() - interval '30 minutes'`;
  return rows.map((r) => ({ eventKey: r.event_key as string, chatId: Number(r.chat_id), messageId: Number(r.message_id) }));
}
