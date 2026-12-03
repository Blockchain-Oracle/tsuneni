// GET /api/try/reserve: each chain's TestnetFunder reserve and how many test wallets it still covers (Status).
import { NextResponse } from "next/server";
import { TRY_GRANT, TRY_LIMITS } from "@/modes/try";
import { grantPace, reserves } from "@/server/try/funding";

export async function GET() {
  const [rows, pace] = await Promise.all([reserves().catch(() => null), grantPace().catch(() => new Map<number, number>())]);
  if (!rows) return NextResponse.json({ error: "unreadable" }, { status: 503 });
  const per = { eth: TRY_GRANT.eth.grant + TRY_GRANT.budget.grant, weth: TRY_GRANT.weth.grant, usdc: TRY_GRANT.usdc.grant };
  const floor = TRY_LIMITS.reserveFloorWallets;
  const body = rows.map((r) => {
    const wallets = [r.eth / per.eth, r.weth / per.weth, r.usdc / per.usdc].reduce((a, b) => (b < a ? b : a));
    return {
      chainId: r.chainId,
      eth: r.eth.toString(),
      weth: r.weth.toString(),
      usdc: r.usdc.toString(),
      operatorEth: r.operatorEth?.toString() ?? null,
      wallets: Number(wallets),
      /** public Try stops here: the rest is held back for the judge link */
      openWallets: Number(wallets > floor ? wallets - floor : 0n),
      /** grants a day over the last week (0: none sent) */
      perDay: pace.get(r.chainId) ?? 0,
      limitedBy: r.usdc / per.usdc === wallets ? "usdc" : r.weth / per.weth === wallets ? "weth" : "eth",
    };
  });
  return NextResponse.json({ chains: body }, { headers: { "cache-control": "no-store" } });
}
