// Telegram alerts, the link (one tap): POST {address} makes a one-time code for the bot's /start (10 minutes, single
// use); GET ?code= says whether the bot has used it. The bot only reads public data and can't act, so linking needs
// no signature. The bot keeps its state in the same Postgres (telegram schema), which it also creates on start.
import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { asAddress } from "@/lib/address";
import { ledger } from "@/server/try/db";

const BOT = process.env.TELEGRAM_BOT_USERNAME ?? "";
const noStore = { headers: { "cache-control": "no-store" } };

async function tables() {
  const sql = await ledger();
  if (!sql) return null;
  await sql`create schema if not exists telegram`;
  await sql`create table if not exists telegram.link_codes (
    code text primary key,
    address text not null,
    expires_at timestamptz not null,
    used_at timestamptz,
    chat_id bigint
  )`;
  await sql`alter table telegram.link_codes add column if not exists ip text`;
  return sql;
}

function ipKey(req: Request) {
  const raw = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  return createHash("sha256").update(`tsuneni-telegram:${raw}`).digest("hex").slice(0, 32);
}

export async function POST(req: Request) {
  if (!BOT) return NextResponse.json({ state: "off" }, noStore);
  const body = (await req.json().catch(() => ({}))) as { address?: string };
  const address = asAddress(body.address ?? "");
  if (!address) return NextResponse.json({ error: "bad-address" }, { status: 400 });
  const sql = await tables().catch(() => null);
  if (!sql) return NextResponse.json({ state: "down" }, { status: 503 });
  const ip = ipKey(req);
  const [{ n }] = await sql`select count(*)::int as n from telegram.link_codes where ip = ${ip} and expires_at > now() - interval '50 minutes'`;
  if (n >= 10) return NextResponse.json({ state: "limit" }, { status: 429 });
  const code = randomBytes(16).toString("base64url");
  const expiresAt = new Date(Date.now() + 10 * 60_000);
  await sql`insert into telegram.link_codes (code, address, expires_at, ip) values (${code}, ${address.toLowerCase()}, ${expiresAt}, ${ip})`;
  return NextResponse.json({ state: "ready", code, url: `https://t.me/${BOT}?start=l_${code}`, bot: BOT, expiresAt: expiresAt.getTime() }, noStore);
}

export async function GET(req: Request) {
  if (!BOT) return NextResponse.json({ state: "off" }, noStore);
  const url = new URL(req.url);
  // ?probe: whether this app has a bot at all, so Settings can say so before anyone presses (a mode's bot is its own)
  if (url.searchParams.has("probe")) return NextResponse.json({ state: "on", bot: BOT }, noStore);
  const code = url.searchParams.get("code") ?? "";
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(code)) return NextResponse.json({ error: "bad-code" }, { status: 400 });
  const sql = await tables().catch(() => null);
  if (!sql) return NextResponse.json({ state: "down" }, { status: 503 });
  const [row] = await sql`select used_at, expires_at from telegram.link_codes where code = ${code}`;
  if (!row) return NextResponse.json({ state: "unknown" }, noStore);
  if (row.used_at) return NextResponse.json({ state: "linked" }, noStore);
  if (new Date(row.expires_at).getTime() < Date.now()) return NextResponse.json({ state: "expired" }, noStore);
  return NextResponse.json({ state: "waiting" }, noStore);
}
