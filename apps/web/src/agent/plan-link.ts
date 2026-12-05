// A plan as a link: the AI connector (or anyone) hands a drafted plan to the app, which opens it in Ask Tsuneni's
// panel, checked again for the visitor's own wallet, with Approve. The steps travel in the URL in their own words
// (prices, amounts, how long; never calldata), and the app checks them like any draft, so a link can only ask for what
// a ticket could. It opens beside the first step's Trade ticket.
import { type PlanStep, planSteps } from "./steps";

export const PLAN_PARAM = "plan";

/** The app path that opens these steps in the panel (relative; prefix the app's origin for a link out). */
export function planPath(steps: PlanStep[]): string {
  const chain = steps.find((s) => "chain" in s)?.chain;
  const q = new URLSearchParams();
  if (chain) q.set("chain", chain);
  q.set(PLAN_PARAM, JSON.stringify(steps));
  return `/trade?${q}`;
}

/** The steps a link carries, if they read as a plan. */
export function readPlanParam(raw: string | null): PlanStep[] | null {
  if (!raw) return null;
  try {
    const r = planSteps.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}
