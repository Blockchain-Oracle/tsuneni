// One live voice session: POST passes a delegation's answer to the voice (facts, then the line it says); DELETE ends it.
// Only the IP that started the session can do either.
import { preflight, withCors } from "@/server/agent/cors";
import { clientIp } from "@/server/agent/limits";
import { closeVoice, replyVoice } from "@/server/agent/voice";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const b = (await req.json().catch(() => null)) as { delegationId?: unknown; facts?: unknown; line?: unknown } | null;
  if (!b || typeof b.line !== "string" || !b.line.trim() || (b.delegationId != null && typeof b.delegationId !== "string") || (b.facts != null && typeof b.facts !== "string"))
    return withCors(req, Response.json({ error: "bad" }, { status: 400 }));
  const ok = replyVoice(id, clientIp(req), { delegationId: (b.delegationId as string | null) ?? null, facts: b.facts as string | undefined, line: b.line });
  return withCors(req, ok ? Response.json({ ok }) : Response.json({ error: "ended", message: "Voice ended." }, { status: 410 }));
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { id } = await params;
  return withCors(req, Response.json({ ok: closeVoice(id, clientIp(req)) }));
}
export const OPTIONS = preflight;
