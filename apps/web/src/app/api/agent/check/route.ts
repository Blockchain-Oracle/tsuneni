// The plan card's own check, with no model: the card's edits, and Approve's last look before the wallet signs. It runs
// the same check as draft_plan on the steps the card holds; with the token the card was drawn from it says whether the
// saves are still exactly those ("same", with the inputs to sign) or "changed" (new figures, Approve again).
import { NextResponse } from "next/server";
import { checkPlan, sameAsToken } from "@/agent/plan";
import { planSteps } from "@/agent/steps";
import { ownerOf } from "@/agent/tools";
import { appOrigin } from "@/mcp/endpoint";
import { preflight, withCors } from "@/server/agent/cors";
import { clientIp, takeCheck } from "@/server/agent/limits";


export const OPTIONS = preflight;

export async function POST(req: Request) {
  return withCors(req, await check(req));
}

async function check(req: Request) {
  const lim = takeCheck(clientIp(req));
  if (!lim.ok) return NextResponse.json({ error: "busy", message: "Too many checks for now.", retryIn: lim.retryIn }, { status: 429 });
  const body = (await req.json().catch(() => null)) as { steps?: unknown; owner?: unknown; token?: unknown } | null;
  const steps = planSteps.safeParse(body?.steps);
  if (!steps.success) return NextResponse.json({ error: "bad", message: "That plan couldn't be read." }, { status: 400 });
  const owner = ownerOf(body?.owner);
  try {
    const plan = await checkPlan(steps.data, owner, appOrigin(req));
    if (typeof body?.token !== "string") return NextResponse.json({ status: "fresh", plan });
    const was = sameAsToken(body.token, owner, plan.saves);
    if (was === "bad") return NextResponse.json({ error: "bad", message: "That plan wasn't checked here." }, { status: 400 });
    // an expired token over the very same saves is still the same plan: the fresh token carries it on
    const same = was === "same" || (was === "expired" && body.token.startsWith(plan.id));
    return NextResponse.json({ status: same ? "same" : "changed", plan });
  } catch (e) {
    console.warn("[agent] check", e instanceof Error ? e.message.split("\n")[0] : e);
    return NextResponse.json({ error: "offline", message: "Couldn't check the plan just now. Try again in a moment." }, { status: 503 });
  }
}
