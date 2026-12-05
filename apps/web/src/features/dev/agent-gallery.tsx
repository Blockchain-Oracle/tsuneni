"use client";
// The Ask panel's plan card in its states, on plans checked live by /api/agent/check (today's pool prices, the demo
// wallet's balances, the real 30-day ETH path): no wallet, the demo wallet's figures, a level on the wrong side, an
// amount over the balance, two chains; then its life (checking again, a figure being changed, each wallet prompt, a
// test wallet signing) and the ways it ends (saved, partly saved, not now, failed). Then the panel's conversation as
// it reads: the person's words, each tool as a quiet line (running, done, failed), the agent's words and the plan card
// in place; the voice bar and every note voice leaves; the error rows; the panel started over. The words there are a
// sample (the model needs a key); the plan is checked live, once per distinct plan (the check is rate-limited per IP).
// A review tool for /dev only.
import { waitWords } from "@/agent/limit-words";
import type { UIMessage } from "ai";
import { useEffect, useState } from "react";
import type { PlanView } from "@/agent/plan";
import type { PlanStep } from "@/agent/steps";
import type { ApproveOut } from "@/agent/tools";
import { VOICE_NOTE } from "@/agent/voice-words";
import { AskEmpty, ErrorRow, LinkFallback, VoiceBar, VoiceNote } from "@/features/agent/ask-panel";
import { MessageView } from "@/features/agent/message-parts";
import { type CardPreview, PlanCard } from "@/features/agent/plan-card";
import { NeedsYou, useInbox } from "@/features/notifications/inbox";
import { testnet } from "@/modes/testnet";

type Case = { title: string; owner: string | null; steps: (m: number) => PlanStep[]; output?: (p: PlanView) => ApproveOut; preview?: CardPreview; adjust?: (p: PlanView) => PlanView };
const at = (m: number, pct: number) => Math.round(m * (1 + pct / 100));
const HASH = `0x${"ab".repeat(32)}` as `0x${string}`;
const demo = testnet.demoWallet;
const stop = (m: number): PlanStep[] => [{ kind: "order", chain: "base", side: "sell", type: "sl", at: at(m, -5), amount: 0.0003 }];
const twoChains = (): PlanStep[] => [
  { kind: "order", chain: "base", side: "sell", type: "sl", trailPct: 5, amount: 0.0003 },
  { kind: "recurring", chain: "unichain", side: "buy", each: 1, times: 5, every: "day" },
];

const CASES: Case[] = [
  { title: "Stop loss, no wallet", owner: null, steps: (m) => [{ kind: "order", chain: "base", side: "sell", type: "sl", at: at(m, -5), amount: 0.001 }] },
  { title: "Take profit or stop, demo wallet", owner: demo, steps: (m) => [{ kind: "order", chain: "base", side: "sell", type: "both", fallsTo: at(m, -6), risesTo: at(m, 8), amount: 0.0003 }] },
  { title: "Buy the dip, then protect", owner: demo, steps: (m) => [{ kind: "order", chain: "base", side: "buy", type: "dip", at: at(m, -4), amount: 1, thenTakeProfit: at(m, 4), thenStop: at(m, -9) }] },
  { title: "Level on the wrong side", owner: demo, steps: (m) => [{ kind: "order", chain: "base", side: "sell", type: "sl", at: at(m, 3), amount: 0.0003 }] },
  { title: "More than the wallet holds", owner: demo, steps: (m) => [{ kind: "order", chain: "base", side: "buy", type: "dip", at: at(m, -5), amount: 50_000 }] },
  // the connected wallet's own plan: the ticket's ways to get the rest (Swap the other token, Get test funds, Wrap ETH)
  { title: "Short, your own wallet (USDC)", owner: demo, steps: (m) => [{ kind: "order", chain: "base", side: "buy", type: "dip", at: at(m, -5), amount: 50_000 }], preview: { address: demo } },
  { title: "Short, your own wallet (WETH)", owner: demo, steps: (m) => [{ kind: "order", chain: "base", side: "sell", type: "sl", at: at(m, -5), amount: 5 }], preview: { address: demo } },
  { title: "Two chains, trailing stop and recurring buy", owner: demo, steps: twoChains },
  { title: "Checking again (after a change)", owner: demo, steps: stop, preview: { address: demo, checking: true } },
  { title: "Changing a figure", owner: demo, steps: stop, preview: { address: demo, editing: 0 } },
  {
    title: "Allowing WETH (a wallet's first order)",
    owner: demo,
    steps: stop,
    preview: { address: demo, running: 0, phase: { at: "approving", symbol: "WETH" } },
    // the demo wallet allowed WETH long ago: drawn as a wallet that hasn't
    adjust: (p) => ({ ...p, saves: p.saves.map((s, i) => (i ? s : { ...s, prompts: ["Allow WETH for orders (once per wallet)", ...s.prompts] })) }),
  },
  { title: "Signing the permission", owner: demo, steps: stop, preview: { address: demo, running: 0, phase: { at: "signing" } } },
  { title: "Confirming in the wallet", owner: demo, steps: stop, preview: { address: demo, running: 0, phase: { at: "saving" } } },
  { title: "A test wallet signing", owner: demo, steps: stop, preview: { address: demo, running: 0, phase: { at: "confirming", hash: HASH }, testWallet: true } },
  { title: "Saved", owner: demo, steps: stop, output: (p) => ({ outcome: "saved", saves: p.saves.map((s) => ({ chainId: s.chainId, chain: s.chain, hash: HASH, rules: 1 })) }) },
  {
    title: "Partly saved",
    owner: demo,
    steps: twoChains,
    output: (p) => ({ outcome: "partly saved", saves: p.saves.slice(0, 1).map((s) => ({ chainId: s.chainId, chain: s.chain, hash: HASH, rules: 1 })), failed: p.saves.slice(1).map((s) => ({ chain: s.chain, reason: "You rejected the request in your wallet." })) }),
  },
  { title: "Not now", owner: demo, steps: (m) => [{ kind: "order", chain: "base", side: "sell", type: "tp", at: at(m, 8), amount: 0.0003 }], output: () => ({ outcome: "not now" }) },
  { title: "Failed", owner: demo, steps: (m) => [{ kind: "order", chain: "base", side: "sell", type: "tp", at: at(m, 8), amount: 0.0003 }], output: () => ({ outcome: "failed", reason: "You rejected the request in your wallet." }) },
];

type Checked = { plan: PlanView } | { error: string };
/** One check per distinct plan for the whole page (several states draw the same plan). */
const checks = new Map<string, Promise<Checked>>();
function checkOnce(steps: PlanStep[], owner: string | null): Promise<Checked> {
  const key = JSON.stringify({ steps, owner });
  if (!checks.has(key))
    checks.set(
      key,
      fetch("/api/agent/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ steps, owner }) })
        .then((r) => r.json())
        .then((j: { plan?: PlanView; message?: string; retryIn?: number }) => (j.plan ? { plan: j.plan } : { error: `${j.message ?? "No plan."}${waitWords(j.retryIn)}` }))
        .catch((e: Error) => ({ error: e.message })),
    );
  return checks.get(key)!;
}

function One({ c, market }: { c: Case; market: number }) {
  const [state, setState] = useState<{ plan: PlanView; steps: PlanStep[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const steps = c.steps(market);
    void checkOnce(steps, c.owner).then((r) => ("plan" in r ? setState({ plan: c.adjust ? c.adjust(r.plan) : r.plan, steps }) : setError(r.error)));
  }, [c, market]);
  return (
    <div className="flex w-full max-w-[368px] flex-col gap-2">
      <p className="text-xs text-neutral2">{c.title}</p>
      {error ? <p className="text-xs text-critical">{error}</p> : state ? <PlanCard draft={state} output={c.output?.(state.plan)} onResolve={() => {}} preview={c.preview} /> : <div className="h-72 animate-pulse rounded-xl bg-surface2" />}
    </div>
  );
}

type Part = UIMessage["parts"][number];
const tool = (name: string, id: string, state: string, input: unknown, output?: unknown, errorText?: string) => ({ type: `tool-${name}`, toolCallId: id, state, input, output, errorText }) as unknown as Part;

/** The panel's conversation in its states, around a plan checked live for the demo wallet. */
function Conversation({ market }: { market: number }) {
  const [msgs, setMsgs] = useState<UIMessage[] | null>(null);
  useEffect(() => {
    const steps = stop(market);
    void checkOnce(steps, demo).then((r) => {
      if (!("plan" in r)) return;
      const plan = r.plan;
      setMsgs([
        { id: "u1", role: "user", parts: [{ type: "text", text: "Protect my ETH: sell it if it drops 5%" }] },
        {
          id: "a1",
          role: "assistant",
          parts: [
            tool("wallet", "t1", "output-available", {}, { ok: true, summary: "Read the demo wallet: 20 positions, 6 rules", text: "(the wallet tool's lines)" }),
            tool("pool", "t2", "output-available", { chain: "base" }, { ok: true, summary: "Read 4 pools' prices", text: "(the pool tool's lines)" }),
            tool("draft_plan", "t3", "output-available", { steps }, { ok: plan.ok, summary: `Drafted a plan: ${plan.steps.map((x) => x.title).join(", ")}`, text: "(the plan in words)", plan }),
            { type: "text", text: "A stop loss 5% under today's price, for the demo wallet's WETH. The card has the figures and what the wallet will ask." },
            tool("ask_to_approve", "t4", "input-available", { planId: plan.id }),
          ],
        },
        { id: "u2", role: "user", parts: [{ type: "text", text: "And what did my rules do this week?" }] },
        {
          id: "a2",
          role: "assistant",
          parts: [tool("activity", "t5", "output-error", {}, undefined, "timeout"), tool("activity", "t6", "input-available", {})],
        },
      ]);
    });
  }, [market]);
  if (!msgs) return <div className="h-96 w-[400px] animate-pulse rounded-xl bg-surface2" />;
  return (
    <div className="flex w-full max-w-[400px] flex-col gap-4 rounded-xl border border-surface3 bg-surface1 p-4">
      {msgs.map((m) => (
        <MessageView key={m.id} message={m} all={msgs} onApprove={() => {}} />
      ))}
      <p className="text-xs text-neutral2">Thinking…</p>
    </div>
  );
}

/** What needs the demo wallet today (the drawer's list, read live), each with its Plan it. */
function DemoNeeds() {
  const inbox = useInbox(demo);
  return (
    <div className="flex w-full max-w-[400px] flex-col gap-1.5">
      <p className="text-xs text-neutral2">Needs you · the demo wallet, live</p>
      {inbox.needs.length ? <NeedsYou needs={inbox.needs} /> : <p className="text-sm text-neutral2">{inbox.idx.isLoading ? "Reading the demo wallet…" : "Nothing needs the demo wallet now."}</p>}
    </div>
  );
}

function Labelled({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-neutral2">{title}</p>
      {children}
    </div>
  );
}

export function AgentGallery() {
  const [market, setMarket] = useState<number | null>(null);
  // today's Base Sepolia price, from a plan check with no levels to judge (the pool tool's own read)
  useEffect(() => {
    void checkOnce([{ kind: "order", chain: "base", side: "sell", type: "sl", trailPct: 5, amount: 0.001 }], null).then((r) => setMarket("plan" in r ? (r.plan.path?.[0]?.price ?? null) : null));
  }, []);
  const none = () => {};
  // the speaking orb's mouth in the gallery: a level that rises and falls like speech (the live one reads its audio)
  const talking = () => 0.3 + 0.35 * Math.abs(Math.sin(performance.now() / 130) * Math.sin(performance.now() / 410));
  return (
    <section className="flex flex-col gap-4 border-t border-surface3 pt-6">
      <h2 className="text-sm text-neutral2">Ask Tsuneni · plan card</h2>
      {market == null ? (
        <p className="text-xs text-neutral2">Reading today&apos;s price…</p>
      ) : (
        <>
          <div className="flex flex-wrap items-start gap-6">
            {CASES.map((c) => (
              <One key={c.title} c={c} market={market} />
            ))}
          </div>
          <h2 className="pt-4 text-sm text-neutral2">Ask Tsuneni · the conversation (sample words, live plan), voice, the error rows, started over</h2>
          <div className="flex flex-wrap items-start gap-6">
            <Conversation market={market} />
            <div className="flex w-full max-w-[400px] flex-col gap-3">
              <VoiceBar at="mic" heard="" left={0} onEnd={none} />
              <VoiceBar at="connecting" heard="" left={0} onEnd={none} onMute={none} onType={none} />
              <VoiceBar at="listening" heard="" left={300} onEnd={none} onMute={none} onType={none} />
              <VoiceBar at="listening" heard="Sell my ETH if it drops five percent" left={274} onEnd={none} onMute={none} onType={none} />
              <VoiceBar at="thinking" heard="Sell my ETH if it drops five percent" left={262} onEnd={none} onMute={none} onType={none} />
              <VoiceBar
                at="speaking"
                heard="Sell my ETH if it drops five percent"
                saying="Done. A stop loss on all your ETH at 4,255, five percent under today's 4,479. The card below has it; press Save when it looks right."
                left={251}
                level={talking}
                onEnd={none}
                onMute={none}
                onType={none}
              />
              <Labelled title="Muted: it stops hearing you">
                <VoiceBar at="listening" heard="" muted left={240} onEnd={none} onMute={none} onType={none} />
              </Labelled>
              <Labelled title="Talked over: it stops and listens">
                <VoiceBar at="listening" heard="Actually, make it three percent" left={248} onEnd={none} onMute={none} onType={none} />
              </Labelled>
              <Labelled title="Voice stopped, or couldn't start">
                <div className="flex flex-col">
                  {[VOICE_NOTE.blocked, VOICE_NOTE.noMic, VOICE_NOTE.quiet, VOICE_NOTE.session, VOICE_NOTE.today, VOICE_NOTE.dropped].map((n) => (
                    <VoiceNote key={n} note={n} onDismiss={none} onAgain={none} />
                  ))}
                </div>
              </Labelled>
            </div>
            <div className="flex w-full max-w-[400px] flex-col gap-3">
              <ErrorRow err={{ error: "busy", message: "That's a lot of questions from here this hour.", retryIn: 1500 }} onRetry={none} />
              <ErrorRow err={{ error: "cap", message: "The assistant has used today's budget." }} onRetry={none} />
              <ErrorRow err={{ error: "network", message: "The assistant couldn't be reached. Check your connection and try again." }} onRetry={none} />
              <Labelled title="A plan link while checks are limited">
                <LinkFallback
                  steps={[
                    { kind: "order", chain: "base", side: "sell", type: "both", fallsTo: 4255.6, risesTo: 4836.7, amount: 0.0003 },
                    { kind: "recurring", chain: "unichain", side: "buy", each: 1, times: 5, every: "day" },
                  ]}
                  err={{ error: "busy", message: "Too many checks for now.", retryIn: 1020 }}
                  onRetry={none}
                />
              </Labelled>
              <Labelled title="Started over (the bin), with voice on">
                <div className="rounded-xl border border-surface3 bg-surface1 p-4">
                  <AskEmpty page={{ path: "/trade", chain: "base", label: null }} offline={false} cleared onPick={none} onTalk={none} />
                </div>
              </Labelled>
            </div>
            <DemoNeeds />
          </div>
        </>
      )}
    </section>
  );
}
