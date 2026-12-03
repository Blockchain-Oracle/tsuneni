// POST /api/try/fund {address, token?}: reserve a test wallet's grants on both chains (Try on Testnet).
// The client IP is the one Coolify's proxy saw (it strips what clients send); an IPv6 address counts per /64.
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { asAddress } from "@/lib/address";
import { requestFunding } from "@/server/try/funding";

function clientIp(req: Request): string {
  const raw = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!raw.includes(":")) return raw;
  const [head] = raw.split("::");
  return head!.split(":").slice(0, 4).join(":") + "::/64";
}

/** The day's per-IP limit needs to match an IP, not read it: only a one-way hash is stored (the privacy page says so). */
function ipKey(ip: string) {
  return createHash("sha256").update(`tsuneni-try:${ip}`).digest("hex").slice(0, 32);
}

/** Cloudflare Turnstile, when its secret is set (fidelity asks a human check before public Try). */
async function human(token: unknown, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret) return true;
  if (typeof token !== "string" || !token) return false;
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({ secret, response: token, remoteip: ip }),
  }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as { success?: boolean } | null;
  return !!body?.success;
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { address?: string; token?: string };
  const wallet = asAddress(body.address ?? "");
  if (!wallet) return NextResponse.json({ ok: false, condition: "bad-address" }, { status: 400 });
  const ip = clientIp(req);
  if (!(await human(body.token, ip))) return NextResponse.json({ ok: false, condition: "funding-check-failed" }, { status: 403 });
  const result = await requestFunding(wallet, ipKey(ip)).catch(() => ({ ok: false as const, condition: "faucet-down" as const }));
  return NextResponse.json(result, { status: result.ok ? 200 : result.condition === "faucet-down" ? 503 : 429 });
}
