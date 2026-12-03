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
  const s = postgres(url, { max: 4, idle_timeout: 30, connect_timeout: 10 });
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
  sql = s;
  return s;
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
