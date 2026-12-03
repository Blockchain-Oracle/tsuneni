// The landing's one-tap live loop (Testnet only): GET the card's state (or one press with ?id=), POST to press.
// The client IP is the one Coolify's proxy saw; only a one-way hash of it is stored (as Try's funding route does).
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { IS_TESTNET } from "@/modes/testnet";
import { fireLoop, loopState, settle } from "@/server/loop";

function ipKey(req: Request) {
  // the Telegram bot presses from one server for many people: with its shared secret, each chat counts as its own
  // visitor (the daily cap and the cooldown still hold for everyone)
  const bot = process.env.LOOP_BOT_SECRET;
  const chat = req.headers.get("x-tsuneni-chat");
  if (bot && chat && /^-?\d{1,20}$/.test(chat) && req.headers.get("x-tsuneni-bot") === bot) return createHash("sha256").update(`tsuneni-loop:tg:${chat}`).digest("hex").slice(0, 32);
  const raw = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const ip = raw.includes(":") ? `${raw.split("::")[0]!.split(":").slice(0, 4).join(":")}::/64` : raw;
  return createHash("sha256").update(`tsuneni-loop:${ip}`).digest("hex").slice(0, 32);
}

// The AI connector's card presses and follows the loop from the chat app's sandbox (another origin), so the person's
// own address counts against the per-IP cap, never the chat app's servers. Nothing here reads cookies.
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "86400" };
const noStore = { headers: { "cache-control": "no-store", ...CORS } };

export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });

export async function GET(req: Request) {
  if (!IS_TESTNET) return NextResponse.json({ state: "off" }, noStore);
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (id > 0) {
    const row = await settle(id).catch(() => null);
    return row ? NextResponse.json(row, noStore) : NextResponse.json({ error: "not-found" }, { status: 404, ...noStore });
  }
  const st = await loopState().catch(() => null);
  return st ? NextResponse.json(st, noStore) : NextResponse.json({ state: "off" }, { status: 503, ...noStore });
}

export async function POST(req: Request) {
  if (!IS_TESTNET) return NextResponse.json({ ok: false, condition: "off" }, { status: 404, ...noStore });
  const r = await fireLoop(ipKey(req)).catch((e) => ({ ok: false as const, condition: "failed" as const, error: String(e).slice(0, 200) }));
  return NextResponse.json(r, { status: r.ok ? 200 : r.condition === "failed" ? 502 : 429, ...noStore });
}
