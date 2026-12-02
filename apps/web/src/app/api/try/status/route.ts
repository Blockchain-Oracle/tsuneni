// GET /api/try/status?address=0x…: the latest grant per chain for a test wallet (the checklist polls it).
import { NextResponse } from "next/server";
import { asAddress } from "@/lib/address";
import { fundingStatus } from "@/server/try/funding";

export async function GET(req: Request) {
  const wallet = asAddress(new URL(req.url).searchParams.get("address") ?? "");
  if (!wallet) return NextResponse.json({ error: "bad-address" }, { status: 400 });
  const grants = await fundingStatus(wallet).catch(() => null);
  if (!grants) return NextResponse.json({ error: "faucet-down" }, { status: 503 });
  return NextResponse.json({ grants }, { headers: { "cache-control": "no-store" } });
}
