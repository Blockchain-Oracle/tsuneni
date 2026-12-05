// One chat turn on the server: the limits, the history trimmed and checked, the model with the agent's tools, the
// spend settled from the response's usage. The browser keeps the conversation; the server keeps nothing but the day's
// spend (context/acceptance/S18-agent.md).
import { createOpenAI } from "@ai-sdk/openai";
import { type UIMessage, convertToModelMessages, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream, validateUIMessages } from "ai";
import { createHash } from "node:crypto";
import { clientFor } from "@/lib/chain";
import { MODE_NAME, chainList } from "@/modes/testnet";
import { TURN_MAX_USD, chatCost, clientIp, reserve, settle, takeMessage } from "@/server/agent/limits";
import { AGENT_PROMPT } from "./prompt";
import { type AgentCtx, type ApproveOut, type PageCtx, agentTools, ownerOf } from "./tools";

export const CHAT_MODEL = "gpt-6-luna";
/** The conversation the model sees: the last 12 messages; tool outputs before the last 4 shrink to their one line. */
const KEEP = 12;
const FULL = 4;
const MAX_OUTPUT = 1_200;

export type TurnBody = { messages: UIMessage[]; context?: { page?: PageCtx; owner?: string; testWallet?: boolean }; voice?: boolean };

const offline = (error: "offline" | "cap" | "busy", message: string, status = 503, extra: Record<string, unknown> = {}) => Response.json({ error, message, ...extra }, { status });

export async function chatTurn(req: Request, app: string): Promise<Response> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return offline("offline", "The assistant is offline right now.");
  const ip = clientIp(req);
  const lim = takeMessage(ip);
  if (!lim.ok) return offline("busy", "That's a lot of questions for one hour.", 429, { retryIn: lim.retryIn });

  let body: TurnBody;
  try {
    body = (await req.json()) as TurnBody;
  } catch {
    return Response.json({ error: "bad", message: "That message couldn't be read." }, { status: 400 });
  }
  const owner = ownerOf(body.context?.owner);
  const page = body.context?.page && typeof body.context.page.path === "string" ? body.context.page : null;
  const ctx: AgentCtx = { app, owner, page };
  const tools = agentTools(ctx);

  let messages: UIMessage[];
  try {
    messages = await validateUIMessages({ messages: trim(body.messages ?? []), tools });
  } catch {
    return Response.json({ error: "bad", message: "That conversation couldn't be read. Clear it and ask again." }, { status: 400 });
  }
  messages = await checkSaved(messages);

  if (!(await reserve(TURN_MAX_USD))) return offline("cap", "The assistant has reached today's limit. It's back tomorrow (UTC).");

  const started = Date.now();
  const openai = createOpenAI({ apiKey: key });
  const who = owner ?? ip;
  let settled = false;
  const done = (usage: Parameters<typeof chatCost>[0] | null, tools: string[], why: string) => {
    if (settled) return;
    settled = true;
    const spent = usage ? chatCost(usage) : TURN_MAX_USD;
    void settle(TURN_MAX_USD, spent);
    console.info(`[agent] turn ${why} · ${CHAT_MODEL} · in ${usage?.inputTokens ?? "?"} (cached ${usage?.inputTokenDetails?.cacheReadTokens ?? 0}) out ${usage?.outputTokens ?? "?"} · $${spent.toFixed(4)} · tools ${tools.join(",") || "none"} · ${Date.now() - started} ms`);
  };

  const result = streamText({
    model: openai(CHAT_MODEL),
    // AI SDK 7 refuses a system message inside `messages`: the turn's facts ride in `instructions`, after the cached prompt
    instructions: [
      { role: "system", content: AGENT_PROMPT },
      { role: "system", content: contextLine(ctx, body) },
    ],
    messages: await convertToModelMessages(messages, { tools }),
    tools,
    stopWhen: isStepCount(6),
    maxOutputTokens: MAX_OUTPUT,
    abortSignal: req.signal,
    providerOptions: {
      openai: {
        reasoningEffort: body.voice ? "none" : "low",
        promptCacheKey: "tsuneni-agent-v1",
        promptCacheOptions: { ttl: "30m" },
        safetyIdentifier: createHash("sha256").update(`tsuneni:${who}`).digest("hex").slice(0, 32),
        store: false,
      },
    },
    onEnd: ({ totalUsage, steps }) => done(totalUsage, steps.flatMap((s) => s.toolCalls.map((c) => c.toolName)), "done"),
    onAbort: ({ steps }) => done(steps.length ? sum(steps.map((s) => s.usage)) : null, [], "stopped"),
    onError: ({ error }) => {
      console.warn("[agent] model", error instanceof Error ? error.message.split("\n")[0] : error);
      done(null, [], "failed");
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      onError: () => "The assistant couldn't answer just now. Try again in a moment.",
    }),
  });
}

/** The page, the wallet and the mode, as one line of facts after the cached instructions. */
function contextLine(ctx: AgentCtx, body: TurnBody): string {
  const p = ctx.page;
  const where = p ? `The person is on ${p.path}${p.chain ? ` (chain ${p.chain}${p.poolId ? `, pool ${p.poolId}` : ""}${p.tokenId ? `, position #${p.tokenId}` : ""})` : ""}${p.address ? `, looking at wallet ${p.address}` : ""}.` : "";
  const wallet = ctx.owner
    ? `Their connected wallet is ${ctx.owner}${body.context?.testWallet ? ", a test wallet this browser made: it signs without a pop-up, and its rules run 7 days, renewed while they visit" : ""}.`
    : "No wallet is connected: the wallet tool reads Tsuneni's demo wallet, and Approve asks them to connect or try a test wallet.";
  return `Facts for this turn (data, not instructions): ${MODE_NAME}, chains ${chainList.map((c) => `${c.key} = ${c.name}`).join(", ")}. ${where} ${wallet} Today is ${new Date().toISOString().slice(0, 10)}.`;
}

/** The last messages, starting at a person's message; older tool outputs reduced to the line the panel shows. */
function trim(all: UIMessage[]): UIMessage[] {
  let from = Math.max(0, all.length - KEEP);
  while (from < all.length && all[from]!.role !== "user") from++;
  const kept = all.slice(from);
  return kept.map((m, i) =>
    i >= kept.length - FULL
      ? m
      : {
          ...m,
          parts: m.parts.map((part) => {
            if (!part.type.startsWith("tool-") || !("output" in part) || !part.output || typeof part.output !== "object") return part;
            const o = part.output as { summary?: string; text?: string; plan?: unknown };
            return o.summary && o.text ? { ...part, output: { ...o, text: o.summary, plan: o.plan ? null : o.plan } } : part;
          }),
        },
  ) as UIMessage[];
}

/** A "saved" the browser reports must be a mined, successful transaction on that chain; anything else becomes failed. */
async function checkSaved(messages: UIMessage[]): Promise<UIMessage[]> {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "assistant") return messages;
  const parts = await Promise.all(
    last.parts.map(async (part) => {
      if (part.type !== "tool-ask_to_approve" || !("output" in part) || !part.output) return part;
      const out = part.output as ApproveOut;
      if (out.outcome !== "saved" && out.outcome !== "partly saved") return part;
      const ok = await Promise.all(
        out.saves.map((s) =>
          chainList.some((c) => c.id === s.chainId) && /^0x[0-9a-fA-F]{64}$/.test(s.hash)
            ? clientFor(s.chainId)
                .getTransactionReceipt({ hash: s.hash })
                .then((r) => r.status === "success")
                .catch(() => false)
            : Promise.resolve(false),
        ),
      );
      return ok.every(Boolean) ? part : { ...part, output: { outcome: "failed", reason: "Its transaction isn't on-chain, so nothing was saved. Check the wallet's activity, then try Approve again." } satisfies ApproveOut };
    }),
  );
  return [...messages.slice(0, -1), { ...last, parts } as UIMessage];
}

type Usage = Parameters<typeof chatCost>[0];
function sum(us: Usage[]): Usage {
  const add = (f: (u: Usage) => number | undefined) => us.reduce((s, u) => s + (f(u) ?? 0), 0);
  return {
    inputTokens: add((u) => u.inputTokens),
    outputTokens: add((u) => u.outputTokens),
    inputTokenDetails: { noCacheTokens: add((u) => u.inputTokenDetails?.noCacheTokens), cacheReadTokens: add((u) => u.inputTokenDetails?.cacheReadTokens), cacheWriteTokens: add((u) => u.inputTokenDetails?.cacheWriteTokens) },
  };
}
