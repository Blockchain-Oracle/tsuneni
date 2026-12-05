// What the panel says when voice can't start or stops, in one place: the browser's voice (features/agent/use-voice.ts)
// and the server's start (server/agent/voice.ts) both read it, and /dev draws each one.

/** A session's length and the quiet that ends it (server/agent/limits.ts VOICE_SESSION_MIN; S18-agent.md). */
export const VOICE_SESSION_MIN = 5;
export const VOICE_QUIET_S = 60;
/** Voice minutes a day per internet connection (server/agent/limits.ts). */
export const VOICE_DAY_MIN = 10;

export const VOICE_NOTE = {
  noBrowser: "This browser can't do voice here. Typing works the same.",
  blocked: "The microphone is blocked. Allow it in your browser's site settings; typing works meanwhile.",
  noMic: "No microphone found. Typing works the same.",
  quiet: "Voice ended after a minute of quiet. The conversation is still here.",
  ended: "Voice ended. The conversation is still here.",
  dropped: "The connection dropped, so voice ended. The conversation is still here.",
  session: `Voice stops after ${VOICE_SESSION_MIN} minutes a session. The conversation is still here.`,
  today: `Today's ${VOICE_DAY_MIN} voice minutes on this internet connection are used. Typing still works.`,
  failed: "Voice couldn't start just now. Typing works the same.",
  offline: "Voice is offline right now. Typing works the same.",
} as const;

/** The notes after which talking again is one tap (not a blocked microphone, the day's minutes, or voice offline). */
export const VOICE_AGAIN: readonly string[] = [VOICE_NOTE.quiet, VOICE_NOTE.ended, VOICE_NOTE.dropped, VOICE_NOTE.session, VOICE_NOTE.failed];
