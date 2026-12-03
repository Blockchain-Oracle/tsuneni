"use client";
// The landing's live loop in every state, from the first real press (2026-12-03, 800 ms), for review without
// spending the Watcher's fuel: the view is the same component the landing draws.

import { LiveLoopView, type LiveLoopViewProps } from "@/features/home/live-loop";
import type { LoopRow, LoopState } from "@/server/loop";

const NOW = Date.parse("2026-12-03T12:30:00Z");
const PRESS: LoopRow = {
  id: 1,
  status: "done",
  at: NOW - 3 * 60_000,
  tx: "0x4f01312e35e2c1c1af7554778e597781c1fd0b5b3a60110e10a26a3e16239b7c",
  originMs: NOW - 3 * 60_000,
  fromTick: 192868,
  toTick: 192690,
  reactiveTx: "0x6cb2f14cf625ec67567a9fd5ee2658fa4f2fa4c75605f07ebe52a618e702f1c4",
  callbackTx: "0xd4e0224dee00495b378098bb38828b99cd9aa1cf941fa644058b246733218051",
  callbackMs: NOW - 3 * 60_000 + 800,
  latencyMs: 800,
  outcome: 0,
  error: null,
};
const state = (s: LoopState["state"], last: LoopRow | null, extra: Partial<LoopState> = {}): LoopState => ({ state: s, nextAt: null, usedToday: 3, cap: 12, last, ...extra });
const base: LiveLoopViewProps = {
  state: state("ready", PRESS),
  loading: false,
  unreachable: false,
  shown: PRESS,
  mine: false,
  startedAt: null,
  pressing: false,
  running: false,
  refused: null,
  now: NOW,
  onFire: () => {},
  onTry: () => {},
};

const STATES: { name: string; props: Partial<LiveLoopViewProps> }[] = [
  { name: "Ready, the last loop 3 min ago", props: {} },
  { name: "Ready, no loop yet", props: { state: state("ready", null, { usedToday: 0 }), shown: null } },
  { name: "Loading", props: { state: null, loading: true, shown: null } },
  { name: "Moving the price (this visitor pressed)", props: { pressing: true, running: true, shown: null, mine: true, startedAt: NOW - 700 } },
  {
    name: "Waiting for the callback (swap landed)",
    props: { running: true, mine: true, startedAt: NOW - 1_900, shown: { ...PRESS, status: "sent", at: NOW - 1_900, reactiveTx: null, callbackTx: null, latencyMs: null, outcome: null } },
  },
  {
    name: "Waiting, the reaction seen",
    props: { running: true, mine: true, startedAt: NOW - 2_400, shown: { ...PRESS, status: "sent", at: NOW - 2_400, callbackTx: null, latencyMs: null, outcome: null } },
  },
  { name: "Done, this visitor's (cooldown)", props: { mine: true, state: state("cooldown", PRESS, { nextAt: NOW + 32_000 }), shown: { ...PRESS, at: NOW - 13_000 } } },
  { name: "Someone else's just landed (cooldown)", props: { state: state("cooldown", PRESS, { nextAt: NOW + 20_000 }), shown: { ...PRESS, at: NOW - 25_000 } } },
  { name: "Someone else's in flight (busy)", props: { state: state("busy", PRESS), running: true, shown: { ...PRESS, status: "sent", callbackTx: null, latencyMs: null } } },
  {
    name: "Slow: no callback after a minute",
    props: { running: true, mine: true, startedAt: NOW - 64_000, shown: { ...PRESS, status: "slow", at: NOW - 64_000, reactiveTx: null, callbackTx: null, latencyMs: null, outcome: null } },
  },
  { name: "Failed to move the price", props: { shown: { ...PRESS, status: "failed", reactiveTx: null, callbackTx: null, latencyMs: null, outcome: null, error: "The move reverted on Base Sepolia." } } },
  { name: "Today's loops used", props: { state: state("capped", PRESS, { usedToday: 12 }) } },
  { name: "This network's loops used", props: { refused: "ip-capped" } },
  { name: "Paused: the Watcher's fuel is low", props: { state: state("low-fuel", PRESS) } },
  { name: "Off", props: { state: state("off", PRESS) } },
  { name: "Can't reach the server", props: { state: null, unreachable: true, shown: null } },
];

export function LiveLoopGallery({ Section }: { Section: (p: { title: string; children: React.ReactNode }) => React.ReactNode }) {
  return (
    <Section title="Live loop (landing), every state">
      <div className="flex flex-col gap-6">
        {STATES.map((s) => (
          <div key={s.name} className="flex flex-col gap-2" data-state={s.name}>
            <p className="text-xs text-ink-3">{s.name}</p>
            <LiveLoopView {...base} {...s.props} />
          </div>
        ))}
      </div>
    </Section>
  );
}
