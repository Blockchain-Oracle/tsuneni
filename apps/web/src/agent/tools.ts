// The agent's tools (server): reads that reuse the AI connector's data (src/mcp/data.ts) and its plain-text answers,
// the plan check (./plan.ts), and one client tool, ask_to_approve, that only a person's click on the plan card can
// answer. Every tool returns a short line for the panel, the full text the model reads (`toModelOutput`), and for a
// plan the checked view the card draws: the card never draws a figure the model typed.
import { tool } from "ai";
import { type Address, getAddress, isAddress } from "viem";
import { z } from "zod";
import { type LeaderWindow, indexer } from "@/lib/indexer";
import { readBudgets, readSlot0, readWallet } from "@/lib/chain";
import { amount as fmtAmount, price as fmtPrice } from "@/lib/format";
import { priceAt } from "@/lib/price";
import { activityData, leadersData, positionData, positionsData, rulesData, whyData } from "@/mcp/data";
import { activityText, leadersText, positionText, positionsText, rulesText, whyText } from "@/mcp/text";
import { tradePairs } from "@/features/trade/pair-list";
import { MODE_NAME, chainList } from "@/modes/testnet";
import { type PlanView, checkPlan } from "./plan";
import { planSteps } from "./steps";

/** What a read tool hands the panel: one quiet line, and the full text behind it. */
export type ReadOut = { ok: boolean; summary: string; text: string; href?: string };
/** draft_plan's output: the checked plan the card draws, and the line the panel shows while it's drafted. */
export type PlanOut = { ok: boolean; summary: string; text: string; plan: PlanView | null };
export type SavedOn = { chainId: number; chain: string; hash: `0x${string}`; rules: number };
/** What the card answers ask_to_approve with, after a click (and, for "saved", a mined transaction per chain). */
export type ApproveOut =
  | { outcome: "saved"; saves: SavedOn[]; edited?: string }
  | { outcome: "partly saved"; saves: SavedOn[]; failed: { chain: string; reason: string }[] }
  | { outcome: "changed"; note: string }
  | { outcome: "not now" }
  | { outcome: "opened"; where: string }
  | { outcome: "failed"; reason: string };

/** What the browser says about where the person is; data, never instructions. */
export type PageCtx = { path: string; chain?: string; poolId?: string; tokenId?: string; address?: string };
export type AgentCtx = { app: string; owner: Address | null; page: PageCtx | null };

const READ_FAIL = "Couldn't read that right now: a chain or the index didn't answer. Tell the person so; never guess a figure.";
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const chainKey = z.enum(["base", "unichain"]).describe("base = Base (Base Sepolia on Testnet), unichain = Unichain (Unichain Sepolia on Testnet)");
const chainOf = (key: string) => chainList.find((c) => c.key === key) ?? null;
const pct = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}%`;

async function safe(run: () => Promise<ReadOut>): Promise<ReadOut> {
  try {
    return await run();
  } catch (e) {
    console.warn("[agent] tool", e instanceof Error ? e.message.split("\n")[0] : e);
    return { ok: false, summary: "Couldn't read it just now", text: READ_FAIL };
  }
}

/** Token balances and gas budget per chain, as lines. */
async function money(who: Address): Promise<string[]> {
  return Promise.all(
    chainList.map(async (chain) => {
      const [w, b] = await Promise.all([readWallet(chain, who), readBudgets(chain, who).catch(() => [])]);
      const tokens = [`${fmtAmount(Number(w.eth) / 1e18)} ETH`, ...chain.tokens.flatMap((t) => {
          const b = w.tokens.find((x) => x.address.toLowerCase() === t.address.toLowerCase());
          return b && !/^0x0{40}$/i.test(t.address) ? [`${fmtAmount(Number(b.balance) / 10 ** t.decimals)} ${t.symbol}`] : [];
        })];
      const cur = b.find((x) => x.current);
      const budget = cur ? `; gas budget ${fmtAmount(Number(cur.balance) / 1e18)} ETH` : "";
      return `${chain.name}: ${tokens.join(", ")}${budget}`;
    }),
  );
}

export function agentTools(ctx: AgentCtx) {
  const { app } = ctx;
  return {
    wallet: tool({
      description:
        "A wallet on both chains: its positions (range, value, rules on each), its other rules and open orders, token balances and gas budget. Leave address out for the person's connected wallet; with none connected it reads Tsuneni's demo wallet and says so.",
      inputSchema: z.object({ address: address.optional().describe("another wallet to read (0x…)") }),
      execute: (input): Promise<ReadOut> =>
        safe(async () => {
          const who = input.address ? (getAddress(input.address) as Address) : ctx.owner;
          const pos = await positionsData(who ?? undefined, app);
          const addr = getAddress(pos.address) as Address;
          const [rules, lines] = await Promise.all([rulesData(addr, app).catch(() => null), money(addr).catch(() => [])]);
          const n = rules?.rules.length ?? 0;
          const who_ = pos.demo ? "the demo wallet" : who && ctx.owner && who === ctx.owner ? "your wallet" : "the wallet";
          return {
            ok: true,
            summary: `Read ${who_}: ${pos.summary.open} position${pos.summary.open === 1 ? "" : "s"}, ${n} rule${n === 1 ? "" : "s"}`,
            text: [positionsText(pos), rules ? rulesText(rules) : "Rules: couldn't read them just now.", lines.length ? `Balances:\n${lines.map((l) => `  ${l}`).join("\n")}` : ""].filter(Boolean).join("\n\n"),
            href: pos.accountUrl,
          };
        }),
      toModelOutput: ({ output }) => ({ type: "text", value: output.text }),
    }),

    position: tool({
      description: "One position: today's price against its range, its rules with their state and next trigger, and its latest actions with the three transactions each (the swap, Reactive's reaction, the callback).",
      inputSchema: z.object({ chain: chainKey, tokenId: z.string().regex(/^\d{1,78}$/).describe("the position's number") }),
      execute: (input): Promise<ReadOut> =>
        safe(async () => {
          const chain = chainOf(input.chain);
          if (!chain) return { ok: false, summary: "No such chain", text: `There's no ${input.chain} chain on ${MODE_NAME}.` };
          const d = await positionData(chain.id, input.tokenId, app);
          return { ok: true, summary: `Read position #${d.position.tokenId} · ${d.position.pair} on ${chain.name}`, text: positionText(d), href: d.position.url };
        }),
      toModelOutput: ({ output }) => ({ type: "text", value: output.text }),
    }),

    pool: tool({
      description:
        "The pools a plan can use on a chain, each with today's price (quote per base, e.g. USDC per ETH), its fee, the price a day ago and how many rules watch it; the first is the chain's main pool. Use these prices, never the real-world ETH price: Testnet pools have their own.",
      inputSchema: z.object({ chain: chainKey.optional().describe("leave out for both chains") }),
      execute: (input): Promise<ReadOut> =>
        safe(async () => {
          const pairs = tradePairs().filter((p) => !input.chain || p.chain.key === input.chain);
          const stats = await indexer.pools().catch(() => null);
          const lines = await Promise.all(
            pairs.map(async (p) => {
              const tick = Number((await readSlot0(p.chain.id, p.pool.id)).tick);
              const now = priceAt(p.frame, tick);
              const s = stats?.pools.find((x) => x.chainId === p.chain.id && x.poolId.toLowerCase() === p.pool.id.toLowerCase());
              const ago = s?.dayAgo ? priceAt(p.frame, s.dayAgo.tick) : null;
              const day = ago ? `, ${pct((now / ago - 1) * 100)} in 24 h` : "";
              const rules = s?.rulesWatching != null ? `, ${s.rulesWatching} rule${s.rulesWatching === 1 ? "" : "s"} watching` : "";
              return `${p.frame.base.symbol}/${p.frame.quote.symbol} ${p.pool.label.replace(/^\S+\s/, "")} on ${p.chain.name} (chain "${p.chain.key}", pool ${p.pool.id}): 1 ${p.frame.base.symbol} = ${fmtPrice(now)} ${p.frame.quote.symbol}${day}${rules}.`;
            }),
          );
          return { ok: true, summary: `Read ${pairs.length} pool${pairs.length === 1 ? "" : "s"}' prices`, text: `${MODE_NAME} pools:\n${lines.join("\n")}` };
        }),
      toModelOutput: ({ output }) => ({ type: "text", value: output.text }),
    }),

    activity: tool({
      description: "What a wallet's rules did lately: each action with its latency and its three transactions. Leave address out for the person's wallet (or the demo wallet).",
      inputSchema: z.object({ address: address.optional() }),
      execute: (input): Promise<ReadOut> =>
        safe(async () => {
          const who = input.address ?? ctx.owner ?? (await positionsData(undefined, app, 1)).address;
          const d = await activityData(who, app);
          return { ok: true, summary: `Read ${d.actions.length} recent action${d.actions.length === 1 ? "" : "s"}`, text: activityText(d) };
        }),
      toModelOutput: ({ output }) => ({ type: "text", value: output.text }),
    }),

    traders: tool({
      description: "The Copy board: the top traders (by a window's PnL at today's price) or liquidity providers (by PnL to date), with their wallets, to pick one to copy.",
      inputSchema: z.object({ kind: z.enum(["trader", "lp"]).default("trader"), window: z.enum(["24h", "7d", "30d", "all"]).default("7d") }),
      execute: (input): Promise<ReadOut> =>
        safe(async () => {
          const d = await leadersData(input.kind, input.window as LeaderWindow, null, ctx.owner ?? undefined, app);
          return { ok: true, summary: `Read the ${input.kind === "lp" ? "liquidity providers'" : "traders'"} board`, text: leadersText(d) };
        }),
      toModelOutput: ({ output }) => ({ type: "text", value: output.text }),
    }),

    latency: tool({
      description: "How fast Tsuneni acts: the measured time from a swap to the rule's action, a polling bot beside it, and what a slower stop costs in ETH's own price history.",
      inputSchema: z.object({}),
      execute: (): Promise<ReadOut> =>
        safe(async () => {
          const d = await whyData(app);
          return { ok: true, summary: "Read the measured latency", text: whyText(d) };
        }),
      toModelOutput: ({ output }) => ({ type: "text", value: output.text }),
    }),

    draft_plan: tool({
      description:
        "Check a plan before the person sees it: each step through the app's own tickets (levels against today's price, amounts against balances, Mainnet limits), grouped into one save per chain, priced, and checked against the last 30 days of real ETH moves. Returns a planId and any problems. Fix what you can and draft again; when it's ok, call ask_to_approve with the planId.",
      inputSchema: z.object({ steps: planSteps }),
      execute: async (input): Promise<PlanOut> => {
        try {
          const plan = await checkPlan(input.steps, ctx.owner, app);
          return { ok: plan.ok, summary: plan.ok ? `Drafted a plan: ${plan.steps.map((s) => s.title).join(", ")}` : "Drafted a plan with problems", text: planText(plan, !ctx.owner), plan };
        } catch (e) {
          console.warn("[agent] draft_plan", e instanceof Error ? e.message.split("\n")[0] : e);
          return { ok: false, summary: "Couldn't check the plan just now", text: READ_FAIL, plan: null };
        }
      },
      toModelOutput: ({ output }) => ({ type: "text", value: output.text }),
    }),

    ask_to_approve: tool({
      description:
        "Show the checked plan as a card with Approve. Only the person's click and their wallet answer it: saved (with each chain's transaction), changed, not now, or failed. Never say a plan is saved unless this returns saved.",
      inputSchema: z.object({ planId: z.string().regex(/^[0-9a-f]{16}$/).describe("the planId draft_plan returned") }),
      // no execute: the plan card answers it in the browser (addToolOutput), after the click and the receipt
    }),
  };
}
export type AgentTools = ReturnType<typeof agentTools>;

/** The plan as the model reads it: every figure from the check, so its sentence can point at the card. */
function planText(p: PlanView, noWallet: boolean): string {
  const lines = [`planId ${p.id} · ${p.ok ? "ready to show" : "has problems"} · ${p.mode}`];
  p.steps.forEach((s, i) => {
    lines.push(`${i + 1}. ${s.title}${s.chain ? ` on ${s.chain}` : ""}${s.pool ? ` (${s.pool})` : ""}: ${s.words}. ${s.ends}`);
    for (const o of s.outcome) lines.push(`   ${o.when}: ${o.then}`);
    for (const x of s.problems) lines.push(`   PROBLEM: ${x}`);
    for (const l of s.check?.lines ?? []) lines.push(`   30-day check (if ETH moves like the last 30 days, hypothetical): ${l}`);
    if (s.link) lines.push(`   Signs in the app: ${s.link.label} ${s.link.href}`);
  });
  for (const s of p.saves) lines.push(`Wallet on ${s.chain}: ${s.prompts.join(" → ")}`);
  if (noWallet) lines.push("No wallet is connected: the card offers Connect or a test wallet before Approve.");
  if (p.ok) lines.push(`Next: ask_to_approve with planId ${p.id}.`);
  return lines.join("\n");
}

/** A wallet address the browser named, if it's one. */
export const ownerOf = (x: unknown): Address | null => (typeof x === "string" && isAddress(x) ? (getAddress(x) as Address) : null);
