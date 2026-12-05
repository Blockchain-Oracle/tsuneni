// Start Ask Tsuneni's voice: the browser's WebRTC offer in, GPT-Live's answer out (src/server/agent/voice.ts).
import { preflight, withCors } from "@/server/agent/cors";
import { clientIp } from "@/server/agent/limits";
import { startVoice } from "@/server/agent/voice";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { sdp?: unknown } | null;
  if (typeof body?.sdp !== "string" || !body.sdp.startsWith("v=") || body.sdp.length > 20_000) return withCors(req, Response.json({ error: "bad", message: "That wasn't a voice offer." }, { status: 400 }));
  const r = await startVoice(body.sdp, clientIp(req));
  return withCors(req, r.ok ? Response.json({ id: r.id, sdp: r.sdp, seconds: r.seconds }) : Response.json({ error: r.error, message: r.message }, { status: r.status }));
}
export const OPTIONS = preflight;
