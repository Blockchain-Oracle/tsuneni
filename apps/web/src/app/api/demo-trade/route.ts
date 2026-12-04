// "Make it trade" (Testnet only): GET the card's state (or one trade with ?id=, and the caller's copy of it with
// &owner=), POST to have the demo trader swap. Only a one-way hash of the client IP is stored, as the live loop does.
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { type Address, isAddress } from "viem";
import { IS_TESTNET } from "@/modes/testnet";
import { fireTrade, tradeOf, tradeState } from "@/server/demo-trade";

function ipKey(req: Request) {
  const raw = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const ip = raw.includes(":") ? `${raw.split("::")[0]!.split(":").slice(0, 4).join(":")}::/64` : raw;
  return createHash("sha256").update(`tsuneni-trade:${ip}`).digest("hex").slice(0, 32);
}

const noStore = { headers: { "cache-control": "no-store" } };

export async function GET(req: Request) {
  if (!IS_TESTNET) return NextResponse.json({ state: "off" }, noStore);
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  if (id > 0) {
    const o = url.searchParams.get("owner");
    const r = await tradeOf(id, o && isAddress(o) ? (o as Address) : null).catch(() => null);
    return r ? NextResponse.json(r, noStore) : NextResponse.json({ error: "not-found" }, { status: 404, ...noStore });
  }
  const st = await tradeState().catch(() => null);
  return st ? NextResponse.json(st, noStore) : NextResponse.json({ state: "off" }, { status: 503, ...noStore });
}

export async function POST(req: Request) {
  if (!IS_TESTNET) return NextResponse.json({ ok: false, condition: "off" }, { status: 404, ...noStore });
  const r = await fireTrade(ipKey(req)).catch((e) => ({ ok: false as const, condition: "failed" as const, error: String(e).slice(0, 200) }));
  return NextResponse.json(r, { status: r.ok ? 200 : r.condition === "failed" ? 502 : 429, ...noStore });
}
