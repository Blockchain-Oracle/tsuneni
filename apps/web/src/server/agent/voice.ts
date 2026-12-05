// Ask Tsuneni's voice: GPT-Live over WebRTC (context/research/openai-agent-voice.md). Live has no browser key, so the
// browser's SDP offer comes here; we create the session with the project key and hand back the answer. Audio then goes
// browser ↔ OpenAI and never through us. We also attach the session's sideband (a server WebSocket) and keep it in
// this process: it's how each answer reaches the voice (thinking = facts it may use, commentary = the line it says)
// and how a session is closed at its time cap. The voice knows nothing itself: every question about positions, prices
// or plans is a client delegation, which the browser runs through the same chat (same tools, same plan card).
// One container holds the sockets: a deploy ends live sessions (the panel says "Voice ended"; the text stays).
import { VOICE_NOTE } from "@/agent/voice-words";
import { randomBytes } from "node:crypto";
import { reserve, settle, spendVoice, VOICE_PER_MIN, VOICE_SESSION_MIN, voiceLeft } from "./limits";

const API = "https://api.openai.com/v1/live/sessions";
export const VOICE_MODEL = "gpt-live-1.1";
/** An append to a live session is at most 500 tokens: keep each under ~1,800 characters. */
const APPEND_MAX = 1_800;

export const VOICE_PROMPT = `You are the voice of Ask Tsuneni, inside the Tsuneni app (Uniswap v4 LPs and traders set rules on their positions and tokens; Reactive Network runs them on-chain in about a second).

You know nothing yourself about the person's wallet, positions, prices, rules, plans or the app's figures. Delegate every such question or request, and every request to plan, change or explain a rule, then say what comes back.

- Say only figures you were given, rounded, one or two at most; the card on screen has the rest. Never invent a number, a price or an outcome.
- When a plan is on screen, read back what it does in one sentence, then say it's on screen and that Approve on the card opens their wallet. A spoken yes never approves anything: only the card's button does.
- No financial advice, no predictions. The 30-day check is a replay of ETH's past, not a forecast.
- Short turns: one or two sentences. Plain words. If interrupted, stop and listen.
- Never ask for a seed phrase or a private key.`;

type Live = { id: string; ws: WebSocket; ip: string; started: number; held: number; timer: ReturnType<typeof setTimeout>; seen: Set<string>; done: boolean };
// kept on globalThis so a dev reload doesn't orphan sockets
const g = globalThis as unknown as { __tsuneniLive?: Map<string, Live> };
const live = (g.__tsuneniLive ??= new Map<string, Live>());

const key = () => process.env.OPENAI_API_KEY;
const eventId = () => `evt_${randomBytes(8).toString("hex")}`;

function send(l: Live, event: Record<string, unknown>) {
  if (l.ws.readyState === 1) l.ws.send(JSON.stringify({ event_id: eventId(), ...event }));
}

/** End a session's bookkeeping once: minutes spent (by the IP and the day's ceiling), the timer, the socket. */
function finish(l: Live, seconds?: number) {
  if (l.done) return;
  l.done = true;
  clearTimeout(l.timer);
  live.delete(l.id);
  // it bills 15 s at start, so a session costs at least that
  const s = Math.max(15, seconds ?? (Date.now() - l.started) / 1000);
  spendVoice(l.ip, s / 60);
  void settle(l.held, (s / 60) * VOICE_PER_MIN);
  try {
    l.ws.close();
  } catch {}
}

export type VoiceStart = { ok: true; id: string; sdp: string; seconds: number } | { ok: false; status: number; error: string; message: string };

/** Create a session from the browser's offer, attach its sideband, and arm the time cap. */
export async function startVoice(offer: string, ip: string): Promise<VoiceStart> {
  const k = key();
  if (!k) return { ok: false, status: 503, error: "offline", message: VOICE_NOTE.offline };
  const left = voiceLeft(ip);
  if (left < 1) return { ok: false, status: 429, error: "busy", message: VOICE_NOTE.today };
  const minutes = Math.min(VOICE_SESSION_MIN, Math.floor(left));
  const held = minutes * VOICE_PER_MIN;
  if (!(await reserve(held))) return { ok: false, status: 503, error: "cap", message: "The assistant has used today's budget. Typing the plan by hand still works." };

  const res = await fetch(API, {
    method: "POST",
    headers: { authorization: `Bearer ${k}`, "content-type": "application/json" },
    body: JSON.stringify({
      session: {
        model: VOICE_MODEL,
        instructions: VOICE_PROMPT,
        audio: { output: { voice: "marin" } },
        delegation: { type: "client", acknowledgement_delay_ms: 800 },
        idle_timeout_s: 20,
        wake_policy: { type: "speech" },
      },
      transport: { type: "webrtc", sdp: offer },
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch((e: Error) => e);
  if (res instanceof Error || !res.ok) {
    void settle(held, 0);
    const why = res instanceof Error ? res.message : `${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`;
    console.warn(`[agent voice] couldn't start: ${why}`);
    return { ok: false, status: 502, error: "voice", message: VOICE_NOTE.failed };
  }
  const body = (await res.json()) as { session?: { id?: string }; transport?: { sdp?: string } };
  const id = body.session?.id;
  const sdp = body.transport?.sdp;
  if (!id || !sdp) {
    void settle(held, 0);
    return { ok: false, status: 502, error: "voice", message: VOICE_NOTE.failed };
  }

  // the sideband: Node's WebSocket (undici) takes headers as a second argument
  const ws = new (WebSocket as unknown as new (url: string, init: { headers: Record<string, string> }) => WebSocket)(`${API}/${id}/attach`.replace(/^https/, "wss"), { headers: { authorization: `Bearer ${k}` } });
  const l: Live = { id, ws, ip, started: Date.now(), held, seen: new Set(), done: false, timer: setTimeout(() => closeVoice(id), minutes * 60_000) };
  live.set(id, l);
  ws.onmessage = (m) => {
    let e: { type?: string; event_id?: string; usage?: { seconds?: number }; error?: unknown };
    try {
      e = JSON.parse(String(m.data));
    } catch {
      return;
    }
    // the sideband replays the last 3 s on attach: once per event
    if (e.event_id) {
      if (l.seen.has(e.event_id)) return;
      l.seen.add(e.event_id);
    }
    if (e.type === "session.closed") finish(l, e.usage?.seconds);
    else if (e.type === "error") console.warn(`[agent voice] ${id}: ${JSON.stringify(e.error).slice(0, 300)}`);
  };
  ws.onclose = () => finish(l);
  ws.onerror = () => console.warn(`[agent voice] ${id}: sideband error`);
  return { ok: true, id, sdp, seconds: minutes * 60 };
}

/** The answer to one delegation: the facts it may use (silent) and the line it says. Only from the IP that started it. */
export function replyVoice(id: string, ip: string, r: { delegationId: string | null; facts?: string; line: string }): boolean {
  const l = live.get(id);
  if (!l || l.ip !== ip) return false;
  if (r.facts) send(l, { type: "session.thinking.append", delegation_id: r.delegationId, content: r.facts.slice(0, APPEND_MAX) });
  send(l, { type: "session.commentary.append", delegation_id: r.delegationId, content: r.line.slice(0, APPEND_MAX) });
  return true;
}

/** Close a session (the time cap, or the browser leaving); the sideband's session.closed settles it. */
export function closeVoice(id: string, ip?: string): boolean {
  const l = live.get(id);
  if (!l || (ip && l.ip !== ip)) return false;
  send(l, { type: "session.close" });
  // if session.closed never comes back, settle on the clock
  setTimeout(() => finish(l), 10_000).unref?.();
  return true;
}
