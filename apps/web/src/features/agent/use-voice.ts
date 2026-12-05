"use client";
// Ask Tsuneni's voice in the browser: the mic, a WebRTC session with GPT-Live (started through /api/agent/voice, since
// Live has no browser key), and its events. The voice knows nothing: when it delegates, the words heard since the last
// delegation go into the same chat as a typed message (same tools, same plan card); once that turn ends, the panel
// hands the answer back with reply(). A readback guard compares the figures the voice says with the facts it was
// given and has it correct itself once. It never reconnects by itself (each start is billed) and ends on pagehide.
import { useCallback, useEffect, useRef, useState } from "react";
import { VOICE_NOTE, VOICE_QUIET_S } from "@/agent/voice-words";
import { useMode } from "@/modes/mode-root";
import { originOf } from "@/modes/mode-link";

export type VoiceAt = "off" | "mic" | "connecting" | "listening" | "thinking" | "speaking" | "ended" | "error";
export type VoiceState = { at: VoiceAt; note?: string };

/** How long after the voice's last words it counts as listening again (Live sends no end-of-speech event). */
const QUIET_MS = 1_200;
const figures = (t: string) => (t.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((x) => Number(x.replace(/,/g, ""))).filter((n) => Number.isFinite(n) && n >= 10);
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.01 * Math.abs(b), 0.5);

export function useVoice(onAsk: (text: string, delegationId: string) => void) {
  const { mode } = useMode();
  const [state, setState] = useState<VoiceState>({ at: "off" });
  const [heard, setHeard] = useState("");
  // what the voice is saying (its caption), kept until you speak again
  const [saying, setSaying] = useState("");
  const [muted, setMuted] = useState(false);
  const [left, setLeft] = useState(0);
  // the audio meters behind the orb: your microphone, and the voice's own sound
  const meters = useRef<{ ctx: AudioContext; mic: AnalyserNode; out: AnalyserNode | null; buf: Uint8Array<ArrayBuffer> } | null>(null);
  // `heardAt`: the last time either side spoke (a minute of quiet while listening ends the session)
  const s = useRef<{ pc: RTCPeerConnection; dc: RTCDataChannel; mic: MediaStream; audio: HTMLAudioElement; id: string | null; buf: string; quiet?: ReturnType<typeof setTimeout>; tick?: ReturnType<typeof setInterval>; said: string; expect: number[] | null; corrected: boolean; last: string | null; heardAt: number } | null>(null);
  const ask = useRef(onAsk);
  useEffect(() => {
    ask.current = onAsk;
  });
  const base = originOf(mode);

  const teardown = useCallback((at: VoiceAt, note?: string) => {
    const v = s.current;
    s.current = null;
    if (v) {
      clearTimeout(v.quiet);
      clearInterval(v.tick);
      v.mic.getTracks().forEach((t) => t.stop());
      v.dc.close();
      v.pc.close();
      v.audio.srcObject = null;
    }
    void meters.current?.ctx.close().catch(() => null);
    meters.current = null;
    setHeard("");
    setSaying("");
    setMuted(false);
    setState({ at, note });
  }, []);

  /** Hand a delegation its answer: the facts the voice may use (silently) and the line it says. */
  const reply = useCallback(
    async (delegationId: string | null, line: string, facts?: string) => {
      const v = s.current;
      if (!v?.id) return;
      v.said = "";
      v.corrected = false;
      v.last = delegationId;
      v.expect = figures(`${facts ?? ""} ${line}`);
      const r = await fetch(`${base}/api/agent/voice/${v.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ delegationId, facts, line }) }).catch(() => null);
      if (r?.status === 410) teardown("ended", VOICE_NOTE.ended);
    },
    [base, teardown],
  );

  const onEvent = useCallback(
    (e: { type: string; delta?: string; delegation?: { id: string }; usage?: unknown }) => {
      const v = s.current;
      if (!v) return;
      if (e.type === "session.started" || e.type === "session.resumed") setState({ at: "listening" });
      else if (e.type === "session.input_transcript.delta" && e.delta) {
        if (!v.buf) setSaying("");
        v.buf += e.delta;
        v.heardAt = Date.now();
        setHeard(v.buf);
        // talked over: Live stops speaking when the person does, so the bar listens again at once
        clearTimeout(v.quiet);
        setState((st) => (st.at === "speaking" ? { at: "listening" } : st));
      } else if (e.type === "session.delegation.created" && e.delegation) {
        const text = v.buf.trim();
        v.buf = "";
        setHeard("");
        setState({ at: "thinking" });
        if (text) ask.current(text, e.delegation.id);
        else void reply(e.delegation.id, "Sorry, I didn't catch that. Say it again?");
      } else if (e.type === "session.output_transcript.delta" && e.delta) {
        setState({ at: "speaking" });
        v.heardAt = Date.now();
        if (!v.said) setSaying("");
        v.said += e.delta;
        setSaying((x) => x + e.delta);
        clearTimeout(v.quiet);
        v.quiet = setTimeout(() => {
          setState((st) => (st.at === "speaking" ? { at: "listening" } : st));
          // the readback guard: a figure it said that isn't among the facts gets one spoken correction
          if (v.expect && !v.corrected && figures(v.said).some((n) => !v.expect!.some((x) => near(n, x)))) {
            v.corrected = true;
            void reply(v.last, "One correction: the figures on the card are the exact ones; please read them there.");
          }
          v.said = "";
        }, QUIET_MS);
      } else if (e.type === "session.closed") teardown("ended", VOICE_NOTE.ended);
      else if (e.type === "error") console.warn("[voice]", e);
    },
    [reply, teardown],
  );

  const stateRef = useRef<VoiceAt>("off");
  useEffect(() => {
    stateRef.current = state.at;
  });
  /** Close the session on both sides: off when the person ends it, ended (with why) when the time or the quiet does. */
  const close = useCallback(
    (note?: string) => {
      const v = s.current;
      if (!v) return setState({ at: "off" });
      try {
        v.dc.send(JSON.stringify({ type: "session.close" }));
      } catch {}
      if (v.id) void fetch(`${base}/api/agent/voice/${v.id}`, { method: "DELETE", keepalive: true }).catch(() => null);
      teardown(note ? "ended" : "off", note);
    },
    [base, teardown],
  );

  const start = useCallback(async () => {
    if (s.current) return;
    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) return setState({ at: "error", note: VOICE_NOTE.noBrowser });
    setState({ at: "mic" });
    let mic: MediaStream;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      const blocked = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
      return setState({ at: "error", note: blocked ? VOICE_NOTE.blocked : VOICE_NOTE.noMic });
    }
    setState({ at: "connecting" });
    const pc = new RTCPeerConnection();
    const audio = new Audio();
    audio.autoplay = true;
    // the meters: an analyser on the microphone now, one on the voice's sound once it arrives (started inside the
    // press, so the browser lets the audio context run)
    try {
      const ctx = new AudioContext();
      const an = (stream: MediaStream) => {
        const a = ctx.createAnalyser();
        a.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(a);
        return a;
      };
      meters.current = { ctx, mic: an(mic), out: null, buf: new Uint8Array(new ArrayBuffer(512)) };
      pc.ontrack = (t) => {
        audio.srcObject = t.streams[0] ?? null;
        if (meters.current && t.streams[0]) meters.current.out = an(t.streams[0]);
      };
    } catch {
      pc.ontrack = (t) => (audio.srcObject = t.streams[0] ?? null);
    }
    pc.addTrack(mic.getAudioTracks()[0]!, mic);
    const dc = pc.createDataChannel("oai-events");
    s.current = { pc, dc, mic, audio, id: null, buf: "", said: "", expect: null, corrected: false, last: null, heardAt: Date.now() };
    dc.onmessage = (m) => {
      try {
        onEvent(JSON.parse(String(m.data)));
      } catch {}
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") teardown("ended", VOICE_NOTE.dropped);
    };
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const r = await fetch(`${base}/api/agent/voice`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sdp: offer.sdp }) });
      const j = (await r.json()) as { id?: string; sdp?: string; seconds?: number; message?: string };
      if (!r.ok || !j.id || !j.sdp) return teardown("error", j.message ?? VOICE_NOTE.failed);
      if (!s.current) return; // stopped while it connected
      s.current.id = j.id;
      await pc.setRemoteDescription({ type: "answer", sdp: j.sdp });
      const until = Date.now() + (j.seconds ?? 300) * 1000;
      setLeft(j.seconds ?? 300);
      s.current.tick = setInterval(() => {
        const sec = Math.max(0, Math.round((until - Date.now()) / 1000));
        setLeft(sec);
        const v = s.current;
        if (sec === 0) close(VOICE_NOTE.session);
        // a minute with nobody speaking while it listens: end it (each active minute is billed)
        else if (v && Date.now() - v.heardAt > VOICE_QUIET_S * 1000 && stateRef.current === "listening") close(VOICE_NOTE.quiet);
      }, 1000);
    } catch {
      teardown("error", VOICE_NOTE.failed);
    }
  }, [base, onEvent, teardown, close]);

  const stop = useCallback(() => close(), [close]);

  // leaving the page ends the session (it never reconnects by itself)
  useEffect(() => {
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
    };
  }, [stop]);
  useEffect(() => () => stop(), [stop]);

  /** Mute or unmute the microphone: the session stays open (and its minutes run), it just hears nothing. */
  const mute = useCallback(() => {
    const v = s.current;
    if (!v) return;
    const next = !v.mic.getAudioTracks()[0]?.enabled;
    v.mic.getAudioTracks().forEach((t) => (t.enabled = next));
    setMuted(!next);
  }, []);

  /** How loud it is now, 0 to 1: the voice while it speaks, else your microphone (0 while muted). */
  const level = useCallback(() => {
    const m = meters.current;
    if (!m) return 0;
    const a = stateRef.current === "speaking" ? m.out : m.mic;
    if (!a) return 0;
    a.getByteTimeDomainData(m.buf);
    let sum = 0;
    for (let i = 0; i < m.buf.length; i++) {
      const x = (m.buf[i]! - 128) / 128;
      sum += x * x;
    }
    return Math.min(1, Math.sqrt(sum / m.buf.length) * 4);
  }, []);

  const on = state.at !== "off" && state.at !== "ended" && state.at !== "error";
  return { state, on, heard, saying, muted, left, start, stop, reply, mute, level, dismiss: () => setState({ at: "off" }) };
}
