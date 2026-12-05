// The Ask panel's chat: one streamed turn of the agent (src/agent/turn.ts). Node runtime: the plan check reads chains.
import { chatTurn } from "@/agent/turn";
import { appOrigin } from "@/mcp/endpoint";
import { preflight, withCors } from "@/server/agent/cors";

export const maxDuration = 60;

export async function POST(req: Request) {
  return withCors(req, await chatTurn(req, appOrigin(req)));
}
/** Whether the assistant can answer here, for the panel before anyone sends (no model call). */
export async function GET(req: Request) {
  return withCors(req, Response.json({ online: !!process.env.OPENAI_API_KEY, voice: !!process.env.OPENAI_API_KEY && process.env.AGENT_VOICE !== "off" }));
}
export const OPTIONS = preflight;
