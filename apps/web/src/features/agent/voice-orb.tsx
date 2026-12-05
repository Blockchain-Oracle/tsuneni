"use client";
// The voice's face: a small vermilion orb that smiles. Connecting, its eyes are shut and it breathes; listening, its
// eyes are open, it blinks now and then, and a halo swells with your voice; thinking, its eyes drift side to side;
// speaking, its smile opens and closes with its own voice; muted, a small slash sits on its cheek. The level comes
// from the session's audio meters (`level()`, 0 to 1), read every frame into one CSS variable, so nothing re-renders.

import { useEffect, useId, useRef } from "react";
import { cn } from "@/lib/utils";
import type { VoiceAt } from "./use-voice";

export function VoiceOrb({ at, muted, level, size = 48, className }: { at: VoiceAt; muted?: boolean; level?: () => number; size?: number; className?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  // its own gradient id: a page can draw several orbs (the gallery, the empty chat and the bar), and an id shared with
  // one inside a hidden part of the page paints nothing in Chrome
  const fill = `voice-orb-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
  useEffect(() => {
    if (!level) return;
    let raf = 0;
    let smooth = 0;
    const tick = () => {
      // rises fast, falls slowly: a mouth that snaps open and eases shut reads as speech
      const x = Math.max(0, Math.min(1, level()));
      smooth = x > smooth ? smooth + (x - smooth) * 0.6 : smooth + (x - smooth) * 0.15;
      el.current?.style.setProperty("--lvl", smooth.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [level]);

  const waking = at === "mic" || at === "connecting";
  const listening = at === "listening";
  const thinking = at === "thinking";
  const speaking = at === "speaking";
  return (
    <span
      ref={el}
      aria-hidden
      data-at={at}
      className={cn("voice-orb relative inline-flex shrink-0 items-center justify-center", waking && "voice-orb-waking", className)}
      style={{ width: size, height: size, ["--lvl" as string]: 0 }}
    >
      {/* the halo: your voice while it listens, its own while it speaks */}
      {(listening || speaking) && !muted && <span className="voice-orb-halo absolute inset-0 rounded-full bg-accent1" />}
      <svg viewBox="0 0 48 48" width={size} height={size} className="relative">
        <defs>
          <radialGradient id={fill} cx="35%" cy="30%" r="75%">
            <stop offset="0%" stopColor="var(--accent1)" stopOpacity="0.85" />
            <stop offset="100%" stopColor="var(--accent1-fill, var(--accent1))" />
          </radialGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill={`url(#${fill})`} />
        {/* a soft shine, top left */}
        <ellipse cx="17" cy="13" rx="7" ry="4" fill="#fff" opacity="0.18" transform="rotate(-20 17 13)" />
        <g className={cn("voice-orb-eyes", thinking && "voice-orb-eyes-drift", listening && "voice-orb-eyes-blink")} fill="#fff" stroke="#fff">
          {waking ? (
            <>
              <path d="M14.5 21.5 q3 2.6 6 0" fill="none" strokeWidth="2" strokeLinecap="round" />
              <path d="M27.5 21.5 q3 2.6 6 0" fill="none" strokeWidth="2" strokeLinecap="round" />
            </>
          ) : (
            <>
              <ellipse cx="17.5" cy="20.5" rx="2.4" ry="3" stroke="none" />
              <ellipse cx="30.5" cy="20.5" rx="2.4" ry="3" stroke="none" />
            </>
          )}
        </g>
        {speaking ? (
          // the open smile: a half-moon whose depth follows its voice
          <path className="voice-orb-mouth" d="M16 28.5 Q24 28.5 32 28.5 Q24 38 16 28.5 Z" fill="#fff" />
        ) : (
          <path d={thinking ? "M18.5 30.5 q5.5 2.2 11 0" : "M16 29 q8 7 16 0"} fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
        )}
        {/* rosy cheeks */}
        <circle cx="12.5" cy="27" r="2.6" fill="#fff" opacity="0.16" />
        <circle cx="35.5" cy="27" r="2.6" fill="#fff" opacity="0.16" />
        {muted && (
          <g transform="translate(33 33)">
            <circle r="7" fill="var(--surface1)" />
            <path d="M-3.5 -3.5 L3.5 3.5" stroke="var(--neutral1)" strokeWidth="1.8" strokeLinecap="round" />
            <rect x="-1.6" y="-4" width="3.2" height="5.4" rx="1.6" fill="none" stroke="var(--neutral1)" strokeWidth="1.3" />
          </g>
        )}
      </svg>
    </span>
  );
}
