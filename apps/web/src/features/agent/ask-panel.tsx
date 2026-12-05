"use client";
// Ask Tsuneni: the panel. From 1025 px it stands beside the page (which narrows), under that it's a full-height sheet.
// Its foot names what it knows about the page (a chip you can drop); empty, it shows what needs this wallet (each with
// Plan it) and three starters for this page; while the assistant is offline (a status read before anyone sends) each
// opens what does it by hand: a set-up its ticket filled in, a question the part of the page that answers it. The composer sends on Enter, breaks a line on Shift+Enter, closes on Esc, and becomes
// Stop while it answers.
import { useQuery } from "@tanstack/react-query";
import { ActivityIcon, ArrowUpIcon, ArrowUpRightIcon, ChevronRightIcon, KeyboardIcon, LayersIcon, type LucideIcon, MessageSquareTextIcon, MicIcon, MicOffIcon, RotateCcwIcon, SquareIcon, Trash2Icon, XIcon } from "lucide-react";
import { POSITION_ACTIVITY, walletTabHref } from "@/lib/address";
import { landNow } from "@/hooks/use-land-on";
import { amount as fmtAmount, price as fmtPrice, keepUnits } from "@/lib/format";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { waitWords } from "@/agent/limit-words";
import { VOICE_AGAIN, VOICE_NOTE } from "@/agent/voice-words";
import type { PlanView } from "@/agent/plan";
import { PLAN_PARAM, readPlanParam } from "@/agent/plan-link";
import type { PlanStep } from "@/agent/steps";
import type { ApproveOut } from "@/agent/tools";
import { Seal } from "@/components/brand/seal";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { Button } from "@/components/ui/button";
import { useNow } from "@/hooks/use-now";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useLivePosition, usePoolPrice } from "@/features/data/hooks";
import { seedLevel } from "@/features/ticket/price-card";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useMedia } from "@/hooks/use-media";
import { priceAt } from "@/lib/price";
import type { GlyphKind } from "@/lib/rules";
import { cn } from "@/lib/utils";
import { type NeedItem, NeedsYou, useInbox } from "@/features/notifications/inbox";
import { tradePairs } from "@/features/trade/pair-list";
import { tradeHref } from "@/features/trade/pairs";
import { originOf } from "@/modes/mode-link";
import { useMode } from "@/modes/mode-root";
import { MODE_NAME, chainList } from "@/modes/testnet";
import { type PageContext, useAsk, usePageContext } from "./ask-context";
import { MessageView, spokenOf } from "./message-parts";
import { PlanCard } from "./plan-card";
import { readError, useAgentChat } from "./use-agent-chat";
import { type VoiceAt, useVoice } from "./use-voice";
import { VoiceOrb } from "./voice-orb";

/** The header's Ask: the label from 1025 px, the icon alone under it. */
export function AskButton() {
  const ask = useAsk();
  // read whether the assistant can answer as the page loads (no model call), so the panel knows before it opens:
  // offline, a starter opens what does it by hand instead of being sent to an assistant that isn't there
  useAgentStatus();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant={ask.open ? "secondary" : "ghost"} onClick={ask.toggle} aria-pressed={ask.open} aria-label="Ask Tsuneni" className="h-10 gap-1.5 rounded-[20px] px-2.5 text-base below-451:px-2 from-1025:px-3">
          <MessageSquareTextIcon className="size-5 text-neutral2" />
          <span className="below-1024:hidden">Ask</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>Ask Tsuneni to plan it</TooltipContent>
    </Tooltip>
  );
}

/** A starter: the words it shows (and sends, unless `send` says more), its rule's mark, and the page that does the
 *  same by hand (what it opens while the assistant is offline). */
/** A starter wears the rule it sets up (a rule glyph), or the mark of the place it opens, as the header's menu marks
 *  it (a question about a wallet opens its Positions or Activity). */
type Starter = { text: string; send?: string; href: string } & ({ glyph: GlyphKind } | { icon: LucideIcon });

const pairFor = (page: PageContext) => tradePairs().find((p) => p.chain.key === page.chain && p.pool.id.toLowerCase() === page.poolId?.toLowerCase()) ?? tradePairs()[0];

/** Starters for this page, in today's figures when the pair's price is read ("Sell 0.01 ETH if it falls to 4,255.6").
 *  `owner`: a position's owner when it isn't the wallet connected (its starters then ask rather than set up). */
function startersFor(page: PageContext, market: number | null, owner?: string): Starter[] {
  const pair = pairFor(page);
  const ticket = (side: "buy" | "sell", type: "sl" | "dip" | "both") => (pair ? tradeHref(pair, { tab: "order", side, type }) : "/trade");
  // on the pool's price step, as the ticket seeds it, so a starter's level and the ticket's agree
  const at = (pct: number) => (market && pair ? seedLevel(market, pct, { frame: pair.frame, direction: pct < 0 ? "falls" : "rises", spacing: pair.pool.key.tickSpacing }) : null);
  // the token as the ticket and the card name it (WETH on these pools), not the asset's everyday name
  const B = pair?.frame.base.symbol ?? "ETH";
  const Q = pair?.frame.quote.symbol ?? "USDC";
  if (page.tokenId) {
    const pos = `/positions/v4/${page.chain}/${page.tokenId}`;
    const lately: Starter = { text: "What did its rules do lately?", icon: ActivityIcon, href: `${pos}#${POSITION_ACTIVITY}` };
    // someone else's position: questions (only its owner can sign), and whose it is
    if (owner)
      return [
        { text: "What would keep it in range?", glyph: "keep", href: `${pos}?add=keep` },
        lately,
        { text: "Whose is it, and what else do they hold?", icon: LayersIcon, href: walletTabHref(owner, "positions") },
      ];
    return [
      { text: "Keep this position in range", glyph: "keep", href: `${pos}?add=keep` },
      { text: "Close it if ETH falls 10%", glyph: "exit-falls", href: `${pos}?add=exit` },
      lately,
    ];
  }
  if (page.poolId)
    return [
      { text: at(-5) ? `Sell 0.01 ${B} if it falls to ${at(-5)}` : `Sell 0.01 ${B} if it falls 5%`, glyph: "exit-falls", href: ticket("sell", "sl") },
      { text: at(-5) ? `Buy ${B} with 10 ${Q} if it dips to ${at(-5)}` : `Buy the dip: 10 ${Q} if ${B} falls 5%`, glyph: "order", href: ticket("buy", "dip") },
      { text: at(8) ? `Take profit at ${at(8)} or stop at ${at(-5)}` : "Take profit at +8% or stop at −5%", glyph: "either", href: ticket("sell", "both") },
    ];
  const protect: Starter = { text: at(-5) ? `Protect my ${B}: sell it if it falls to ${at(-5)}` : `Protect my ${B} with a stop loss`, glyph: "exit-falls", href: ticket("sell", "sl") };
  if (page.address)
    return page.mine
      ? [
          { text: "What do I hold, and what's at risk?", icon: LayersIcon, href: walletTabHref(page.address, "positions") },
          { text: "What did my rules do lately?", icon: ActivityIcon, href: walletTabHref(page.address, "activity") },
          protect,
        ]
      : [
          // offline each opens the part of the wallet's page that answers it, or its Copy dialog
          { text: "What does this wallet hold?", icon: LayersIcon, href: walletTabHref(page.address, "positions") },
          { text: "What did its rules do lately?", icon: ActivityIcon, href: walletTabHref(page.address, "activity") },
          { text: "Copy it with 20 USDC", glyph: "copy-swap", href: `/portfolio/${page.address}?copy=1` },
        ];
  return [
    protect,
    { text: at(-5) ? `Buy ${B} with 10 ${Q} if it dips to ${at(-5)}` : `Buy the dip with 10 ${Q}`, glyph: "order", href: ticket("buy", "dip") },
    { text: "Show me the top traders", glyph: "copy-swap", href: "/copy" },
  ];
}

/** The starter a wallet page's own state calls for, with its figure: positions out of range, or near an edge, with
 *  nothing keeping them in range (the inbox's checks). Yours sends the inbox's own words (it plans the fix); someone
 *  else's asks what would fix it, since only its owner can sign. */
function walletStarter(needs: NeedItem[], mine: boolean): Starter | null {
  // out of range first (earning nothing now), then near an edge: the inbox lists edges first
  const n = needs.find((x) => x.ask && x.key.startsWith("out-")) ?? needs.find((x) => x.ask && x.key.startsWith("edge-"));
  if (!n) return null;
  const many = /^(\d+) positions are out of range/.exec(n.title)?.[1];
  const id = /^#(\d+)/.exec(n.title)?.[1];
  const edge = / is ([\d.]+%) from its range edge/.exec(n.title)?.[1];
  // in the page banner's words, from its figure ("6 out of range with no rule"): the tabs count every position out of range
  const who = many ? `${many} out of range` : edge ? `#${id} is ${edge} from its edge` : `#${id} is out of range`;
  const them = many ? "them" : "it";
  const text = `${who} with no rule: ${mine ? `keep ${them} in range` : `what would keep ${them} in range?`}`;
  return { text, send: mine ? n.ask : undefined, glyph: "keep", href: n.href };
}

/** The room left above a turn the list stops at, in px (the list's own gap). */
const TURN_GAP = 16;

/** Where the message list follows to: its bottom, or, when the newest turn brings a plan card, that turn's first line
 *  (a tall card shows from its top, its buttons pinned to the foot), until the reader has scrolled to the end. */
function followTarget(el: HTMLElement, inner: HTMLElement, toEnd: boolean, newest: "linked" | "chat"): number {
  const bottom = el.scrollHeight - el.clientHeight;
  if (toEnd) return bottom;
  const turns = inner.querySelectorAll<HTMLElement>(`:scope > [data-turn="${newest}"]`);
  const turn = turns[turns.length - 1];
  const first = turn?.firstElementChild;
  if (!first || !turn.querySelector('section[aria-label="Plan"]')) return bottom;
  const top = first.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - TURN_GAP;
  return Math.min(bottom, Math.max(0, top));
}

/** Whether the assistant can answer on this mode's deployment (no model call), so offline shows before a send. */
function useAgentStatus() {
  const { mode } = useMode();
  return useQuery({
    queryKey: ["agent-status", mode],
    queryFn: async () => (await (await fetch(`${originOf(mode)}/api/agent`)).json()) as { online: boolean; voice: boolean },
    staleTime: 60_000,
    retry: 1,
  });
}

/** A plan handed over by a link (?plan=, from the AI connector): open it in the panel once, then drop it from the URL
 *  so a reload or a shared address doesn't open it again. */
function usePlanLink() {
  const q = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const { showPlan } = useAsk();
  const raw = q.get(PLAN_PARAM);
  useEffect(() => {
    if (!raw) return;
    const steps = readPlanParam(raw);
    if (steps) showPlan(steps);
    else toast.error("That plan link couldn't be read. Ask Tsuneni can draft it again.");
    const rest = new URLSearchParams(q.toString());
    rest.delete(PLAN_PARAM);
    router.replace(rest.size ? `${path}?${rest}` : path, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per link
  }, [raw]);
}

/** The linked plan, checked here for the connected wallet (or none) by the same check as a draft, with Approve. */
function LinkedPlan({ steps, onClose }: { steps: PlanStep[]; onClose: () => void }) {
  const { mode } = useMode();
  const { address } = useConnectedWallet();
  const [out, setOut] = useState<ApproveOut | undefined>();
  // checked once, for the wallet connected when it opened; the card's own Check for my wallet re-checks after a connect
  const [owner] = useState(address ?? null);
  const q = useQuery({
    queryKey: ["linked-plan", mode, JSON.stringify(steps), owner],
    queryFn: async () => {
      const r = await fetch(`${originOf(mode)}/api/agent/check`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ steps, owner }) });
      const j = (await r.json().catch(() => ({}))) as { plan?: PlanView; error?: string; message?: string; retryIn?: number };
      // the error's own shape (busy with its wait, offline), read back by readError like a chat turn's
      if (!r.ok || !j.plan) throw new Error(JSON.stringify({ error: j.error ?? "network", message: j.message ?? "Couldn't check the plan just now. Try again in a moment.", retryIn: j.retryIn }));
      return j.plan;
    },
    staleTime: Infinity,
    retry: 1,
  });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-neutral2">A plan from a link</p>
        <Button variant="ghost" size="sm" onClick={onClose} className="h-7 px-2 text-xs text-neutral2">
          Dismiss
        </Button>
      </div>
      {q.data ? (
        <PlanCard draft={{ plan: q.data, steps }} output={out} onResolve={setOut} />
      ) : q.isError ? (
        <LinkFallback steps={steps} err={readError(q.error)!} onRetry={() => void q.refetch()} />
      ) : (
        <div className="h-72 animate-pulse rounded-xl bg-surface2" aria-label="Checking the plan" />
      )}
    </div>
  );
}

/** A step in a line and the ticket (or page) that sets it up by hand, for a link whose plan can't be checked now. */
function stepByHand(s: PlanStep): { words: string; chain?: string; href: string } {
  if (s.kind === "copy") return { words: `Copy ${s.leader.slice(0, 6)}…${s.leader.slice(-4)} with ${fmtAmount(s.putIn)} USDC`, href: "/copy" };
  const chain = s.chain === "unichain" ? "Unichain" : "Base";
  if (s.kind === "protect")
    return { words: `${{ keep: "Follow the price", exit: "Close at a price", trailing: "Trailing close", fees: "Collect fees" }[s.rule]} on #${s.tokenId}`, chain, href: `/positions/v4/${s.chain}/${s.tokenId}?add=${s.rule}` };
  const pair = tradePairs().find((p) => p.chain.key === s.chain && (!s.pool || p.pool.id.toLowerCase() === s.pool.toLowerCase())) ?? tradePairs().find((p) => p.chain.key === s.chain) ?? tradePairs()[0]!;
  const B = pair.frame.base.symbol;
  const Q = pair.frame.quote.symbol;
  if (s.kind === "mix") return { words: `Keep ${B} and ${Q} at ${100 - s.quotePct} / ${s.quotePct}`, chain, href: tradeHref(pair, { tab: "mix" }) };
  if (s.kind === "recurring") return { words: `${s.side === "buy" ? "Buy" : "Sell"} ${fmtAmount(s.each)} ${s.side === "buy" ? Q : B} of ${B} every ${s.every}, ${s.times} times`, chain, href: tradeHref(pair, { tab: "recurring", side: s.side }) };
  // the card's own sentence: the verb, what it spends, then when, with the price's unit
  const px = (v?: number) => `${fmtPrice(v ?? 0)} ${Q}`;
  const spend = s.side === "sell" ? (s.all ? `all the ${B}` : `${fmtAmount(s.amount ?? 0)} ${B}`) : `${B} with ${fmtAmount(s.amount ?? 0)} ${Q}`;
  const when =
    s.trailPct != null
      ? s.side === "sell"
        ? `if it drops ${s.trailPct}% from its peak`
        : `once it bounces ${s.trailPct}% from its low`
      : s.type === "both"
        ? `: take profit at ${fmtPrice(s.risesTo ?? 0)} or stop at ${px(s.fallsTo)}`
        : `if it ${s.type === "tp" || s.type === "pump" ? "rises" : s.type === "dip" ? "dips" : "falls"} to ${px(s.at)}`;
  const then = s.thenTakeProfit != null && s.thenStop != null ? `, then protect it (${fmtPrice(s.thenTakeProfit)} / ${fmtPrice(s.thenStop)})` : "";
  return { words: `${s.side === "sell" ? "Sell" : "Buy"} ${spend}${when.startsWith(":") ? "" : " "}${when}${then}`, chain, href: tradeHref(pair, { tab: "order", side: s.side, type: s.type }) };
}

/** A linked plan that can't be checked now (a limit, the network): what it was, step by step, each with its ticket to
 *  set it up by hand (as the offline starters do), and Check again. */
export function LinkFallback({ steps, err, onRetry }: { steps: PlanStep[]; err: NonNullable<ReturnType<typeof readError>>; onRetry: () => void }) {
  const ask = useAsk();
  const docked = useMedia("(min-width: 1025px)");
  return (
    <div className="flex flex-col gap-3 rounded-[12px] bg-surface2 p-3 text-sm">
      <p>
        {err.message}
        {waitWords(err.retryIn)}
      </p>
      <ul className="flex flex-col gap-2">
        {steps.map((s, i) => {
          const h = stepByHand(s);
          // figures keep their units first, so the last plain space falls before the last figure, not inside it
          const words = keepUnits(h.words);
          return (
            <li key={i} className="flex items-center justify-between gap-3 text-xs">
              {/* the chain stays on the sentence's last line, so no line ends on its dot */}
              <span className="text-neutral1 num">
                {h.chain ? (
                  <>
                    {words.slice(0, words.lastIndexOf(" ") + 1)}
                    <span className="whitespace-nowrap">
                      {words.slice(words.lastIndexOf(" ") + 1)} · {h.chain}
                    </span>
                  </>
                ) : (
                  words
                )}
              </span>
              <Link href={h.href} onClick={() => !docked && ask.close()} className="flex shrink-0 items-center gap-0.5 text-neutral2 underline decoration-neutral3 underline-offset-2 hover:text-neutral1">
                Set it up by hand <ArrowUpRightIcon className="size-3" />
              </Link>
            </li>
          );
        })}
      </ul>
      <div>
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Check again
        </Button>
      </div>
    </div>
  );
}

export function AskPanel() {
  const ask = useAsk();
  // beside the page from a 1025 px window: the page takes the layout its own width calls for (globals.css)
  const wide = useMedia("(min-width: 1025px)");
  usePlanLink();
  if (!ask.open) return null;
  const body = <Conversation onClose={ask.close} />;
  if (wide)
    return (
      <aside aria-label="Ask Tsuneni" className="fixed inset-y-0 right-0 z-30 flex w-[var(--ask-w)] flex-col border-l border-surface3 bg-surface1">
        {body}
      </aside>
    );
  return (
    <Sheet open onOpenChange={(o) => !o && ask.close()}>
      <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[440px] max-sm:data-[side=right]:border-l-0" showCloseButton={false}>
        <SheetTitle className="sr-only">Ask Tsuneni</SheetTitle>
        {body}
      </SheetContent>
    </Sheet>
  );
}

function Conversation({ onClose }: { onClose: () => void }) {
  const ask = useAsk();
  const page = usePageContext();
  const [usePage, setUsePage] = useState(true);
  const here = usePage ? page : { path: page.path, label: null };
  // voice: what the voice heard goes into this chat as a message; the turn's answer goes back to the voice
  const chatRef = useRef<ReturnType<typeof useAgentChat> | null>(null);
  const pendingVoice = useRef<{ id: string; after: number } | null>(null);
  const voice = useVoice((heard, delegationId) => {
    const c = chatRef.current;
    if (!c) return;
    // a new question while one is answering: the newer one wins
    if (c.status === "submitted" || c.status === "streaming") void c.stop();
    pendingVoice.current = { id: delegationId, after: c.messages.length };
    c.clearError();
    void c.sendMessage({ text: heard });
  });
  const chat = useAgentChat(here, voice.on);
  useEffect(() => {
    chatRef.current = chat;
  });
  const [text, setText] = useState("");
  // started over: the empty panel says the rules saved from it keep running
  const [cleared, setCleared] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const busy = chat.status === "submitted" || chat.status === "streaming";
  const err = readError(chat.error);
  const status = useAgentStatus().data;
  const offline = status?.online === false;

  // a voice question's turn has ended: its words (two sentences at most) and its facts go back to the voice
  useEffect(() => {
    const p = pendingVoice.current;
    if (!p || chat.status === "submitted" || chat.status === "streaming") return;
    if (chat.error) {
      pendingVoice.current = null;
      void voice.reply(p.id, "I couldn't answer that just now. Try again, or type it.");
      return;
    }
    const last = chat.messages[chat.messages.length - 1];
    if (!last || last.role !== "assistant" || chat.messages.length < p.after + 2) return;
    pendingVoice.current = null;
    const { line, facts } = spokenOf(last);
    void voice.reply(p.id, line, facts);
  }, [chat.status, chat.messages, chat.error, voice]);

  // a first message handed over (Plan it, a starter elsewhere) is sent once the chat is free
  useEffect(() => {
    if (ask.pending && chat.status === "ready") {
      void chat.sendMessage({ text: ask.pending });
      ask.clearPending();
    }
  }, [ask, chat]);
  // The newest content stays in view, also while it grows: a plan card's chart and checks arrive after the card. The
  // list follows its bottom, but a turn that brings a plan shows from its first line (its buttons stay pinned to the
  // panel's foot, see PlanCard), until the reader scrolls to the end; then it follows the end. Scrolling up stops it,
  // and a new turn starts it again.
  const follow = useRef(true);
  const toEnd = useRef(false);
  const newest = useRef<"linked" | "chat">("chat");
  useEffect(() => {
    const el = list.current;
    const inner = content.current;
    if (!el || !inner) return;
    let lastTop = el.scrollTop;
    const onScroll = () => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 32) {
        follow.current = true;
        toEnd.current = true;
      } else if (el.scrollTop < lastTop) follow.current = false;
      lastTop = el.scrollTop;
    };
    const grew = new ResizeObserver(() => {
      if (follow.current) el.scrollTop = Math.max(el.scrollTop, followTarget(el, inner, toEnd.current, newest.current));
    });
    el.addEventListener("scroll", onScroll, { passive: true });
    grew.observe(inner);
    return () => {
      el.removeEventListener("scroll", onScroll);
      grew.disconnect();
    };
  }, []);
  // a new turn: a message sent or answered, or a plan handed over by a link
  useEffect(() => {
    follow.current = true;
    toEnd.current = false;
    newest.current = "chat";
  }, [chat.messages.length]);
  useEffect(() => {
    if (!ask.linked) return;
    follow.current = true;
    toEnd.current = false;
    newest.current = "linked";
  }, [ask.linked]);
  useEffect(() => {
    const el = list.current;
    const inner = content.current;
    if (!el || !inner || !follow.current) return;
    el.scrollTo({ top: Math.max(el.scrollTop, followTarget(el, inner, toEnd.current, newest.current)), behavior: "smooth" });
  }, [chat.messages, chat.status, ask.linked]);
  useEffect(() => {
    box.current?.focus();
  }, []);

  const send = (t: string) => {
    const v = t.trim();
    if (!v || busy) return;
    setCleared(false);
    chat.clearError();
    void chat.sendMessage({ text: v });
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(text);
    } else if (e.key === "Escape") onClose();
  };
  const approve = (toolCallId: string, out: ApproveOut) => void chat.addToolOutput({ tool: "ask_to_approve", toolCallId, output: out });
  const last = chat.messages[chat.messages.length - 1];

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <header className="flex h-[72px] shrink-0 items-center gap-2 border-b border-surface3 px-4">
        <h2 className="text-base font-medium">Ask Tsuneni</h2>
        <div className="ml-auto flex items-center">
          {chat.messages.length > 0 && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Clear the conversation" onClick={() => (chat.clear(), setCleared(true))} disabled={busy}>
                  <Trash2Icon className="size-4 text-neutral2" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Start over</TooltipContent>
            </Tooltip>
          )}
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <XIcon className="size-5 text-neutral2" />
          </Button>
        </div>
      </header>

      {/* the bottom padding sits inside the content: a plan card's pinned buttons stick to the scroll area's padding edge */}
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-4 pt-4" aria-live="polite">
        <div ref={content} className="flex min-h-full flex-col gap-4 pb-4">
          {/* each turn is marked (display: contents, so the layout is the list's own) for the follow above */}
          {ask.linked && (
            <div data-turn="linked" className="contents">
              <LinkedPlan steps={ask.linked} onClose={ask.clearLinked} />
            </div>
          )}
          {chat.messages.length === 0 ? (
            !ask.linked && <AskEmpty page={here} offline={offline} cleared={cleared} onPick={send} onTalk={status?.voice && !offline && !voice.on ? () => void voice.start() : undefined} />
          ) : (
            chat.messages.map((m) => (
              <div key={m.id} data-turn="chat" className="contents">
                <MessageView message={m} all={chat.messages} onApprove={approve} />
              </div>
            ))
          )}
          {chat.status === "submitted" && <p className="text-xs text-neutral2">Thinking…</p>}
          {err && <ErrorRow err={err} onRetry={() => (chat.clearError(), void chat.regenerate())} />}
          {/* an unanswered question (a failed turn from an earlier visit) can be sent again too: regenerate resends it */}
          {!busy && !err && last && (
            <button type="button" onClick={() => void chat.regenerate()} className="flex w-fit items-center gap-1 text-xs text-neutral2 hover:text-neutral1">
              <RotateCcwIcon className="size-3" /> {last.role === "user" ? "Not answered yet · Ask again" : "Ask again"}
            </button>
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-surface3 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {usePage && page.label && (
          <button type="button" onClick={() => setUsePage(false)} className="mb-2 flex max-w-full items-center gap-1 rounded-[8px] bg-surface2 px-2 py-1 text-xs text-neutral2 hover:text-neutral1" aria-label={`Stop using ${page.label} as context`}>
            <span className="truncate">On: {page.label}</span>
            <XIcon className="size-3 shrink-0" />
          </button>
        )}
        {(voice.state.at === "ended" || voice.state.at === "error") && voice.state.note && <VoiceNote note={voice.state.note} onDismiss={voice.dismiss} onAgain={() => void voice.start()} />}
        {voice.on ? (
          <VoiceBar
            at={voice.state.at}
            heard={voice.heard}
            saying={voice.saying}
            left={voice.left}
            muted={voice.muted}
            level={voice.level}
            onEnd={voice.stop}
            onMute={voice.mute}
            onType={() => {
              voice.stop();
              requestAnimationFrame(() => box.current?.focus());
            }}
          />
        ) : (
        <form
          className="flex items-end gap-2 rounded-[16px] border border-surface3 bg-surface2 p-2 focus-within:border-neutral3"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          <textarea
            ref={box}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            rows={1}
            placeholder={offline ? "The assistant is offline right now" : "Say what should happen…"}
            disabled={offline}
            aria-label="Ask Tsuneni"
            className={cn("max-h-36 min-h-9 flex-1 resize-none bg-transparent px-1 py-2 text-base outline-none [field-sizing:content] min-[1025px]:text-sm", offline ? "placeholder:text-neutral2" : "placeholder:text-neutral3")}
          />
          {/* the mic: GPT-Live, when this deployment has voice */}
          {status?.voice && !busy && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon-lg" aria-label="Talk instead" className="rounded-[12px]" onClick={() => void voice.start()}>
                  <MicIcon className="size-4 text-neutral2" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Talk instead (up to 5 minutes)</TooltipContent>
            </Tooltip>
          )}
          {busy ? (
            <Button type="button" variant="secondary" size="icon-lg" aria-label="Stop" className="rounded-[12px]" onClick={() => void chat.stop()}>
              <SquareIcon className="size-3.5 fill-current" />
            </Button>
          ) : (
            <Button type="submit" variant="signal" size="icon-lg" aria-label="Send" className="rounded-[12px]" disabled={!text.trim() || offline}>
              <ArrowUpIcon className="size-4" />
            </Button>
          )}
        </form>
        )}
        <p className="mt-1.5 px-1 text-[11px] text-neutral2">It plans; your wallet approves. {MODE_NAME}.</p>
      </div>
    </div>
  );
}

const VOICE_WORDS: Record<VoiceAt, string> = { off: "", mic: "Asking for the microphone", connecting: "Connecting", listening: "Listening", thinking: "Working it out", speaking: "Speaking", ended: "", error: "" };

/** A caption's latest words: the end of what was said, from a word's start, so the line shows what's being said now. */
const tail = (t: string, n: number) => (t.length > n ? `…${t.slice(-n).replace(/^\S*\s/, "")}` : t);

/** Voice, live, in the composer's place: the orb (its face says what it's doing), the word and the minutes left, then
 *  Mute, Type (back to the keyboard) and End; under them a caption for each side, yours and its own, the one talking
 *  now given two lines. The conversation and the plan card build above it as it talks. */
export function VoiceBar({
  at,
  heard,
  saying = "",
  left,
  muted = false,
  level,
  onEnd,
  onMute,
  onType,
}: {
  at: VoiceAt;
  heard: string;
  saying?: string;
  left: number;
  muted?: boolean;
  level?: () => number;
  onEnd: () => void;
  onMute?: () => void;
  onType?: () => void;
}) {
  const listening = at === "listening";
  const word = muted && listening ? "Muted" : VOICE_WORDS[at];
  // whose words are live: the voice's while it speaks, yours otherwise
  const its = at === "speaking" && !!saying;
  const hint = listening && !muted && !heard && !saying ? "Say what should happen when the price moves" : "";
  return (
    <div className="flex flex-col gap-1.5 rounded-[16px] border border-accent1/50 bg-surface2 p-2 pl-2.5" role="status" aria-live="polite">
      <div className="flex items-center gap-2.5">
        <VoiceOrb at={at} muted={muted} level={level} size={36} />
        <span className="flex min-w-0 flex-1 items-baseline gap-2 text-sm font-medium">
          <span className="truncate">{word}</span>
          {left > 0 && <span className="num shrink-0 text-xs font-normal text-neutral2">{`${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} left`}</span>}
        </span>
        {onMute && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" variant="ghost" size="icon" aria-label={muted ? "Unmute" : "Mute"} aria-pressed={muted} className="rounded-[10px]" onClick={onMute}>
                {muted ? <MicOffIcon className="size-4 text-critical" /> : <MicIcon className="size-4 text-neutral2" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{muted ? "Unmute" : "Mute: it stops hearing you"}</TooltipContent>
          </Tooltip>
        )}
        {onType && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" variant="ghost" size="icon" aria-label="Type instead" className="rounded-[10px]" onClick={onType}>
                <KeyboardIcon className="size-4 text-neutral2" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Type instead (ends voice)</TooltipContent>
          </Tooltip>
        )}
        <Button type="button" variant="secondary" size="sm" onClick={onEnd}>
          End
        </Button>
      </div>
      {(heard || saying || hint) && (
        <div className="flex flex-col gap-0.5 pr-1 pb-0.5 pl-[46px] text-xs leading-4">
          {hint && <span className="text-neutral2">{hint}</span>}
          {heard && (
            <span className={cn("text-neutral1", its ? "line-clamp-1" : "line-clamp-2")}>
              <span className="text-neutral2">You </span>
              {tail(heard, its ? 48 : 95)}
            </span>
          )}
          {saying && (
            <span className={cn("text-neutral1", its ? "line-clamp-2" : "line-clamp-1")}>
              <span className="text-accent1-ink">Tsuneni </span>
              {tail(saying, its ? 95 : 48)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** "3 h 12 min" (or "45 min") from `now` to the next 00:00 UTC. */
function untilUtcMidnight(now: number) {
  const d = new Date(now);
  const min = Math.max(1, Math.ceil((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - now) / 60_000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
}

/** Why voice stopped or couldn't start, with what still works; dismissable. */
export function VoiceNote({ note, onDismiss, onAgain }: { note: string; onDismiss: () => void; onAgain?: () => void }) {
  // the day's minutes come back at 00:00 UTC: said as a wait, like every other limit ("in 3 h 12 min")
  const now = useNow();
  const wait = note === VOICE_NOTE.today && now > 0 ? untilUtcMidnight(now) : null;
  return (
    <p role="status" className="mb-2 flex items-start gap-2 rounded-[12px] bg-surface2 px-3 py-2 text-xs text-neutral1">
      <MicOffIcon className="mt-px size-3.5 shrink-0 text-neutral2" />
      <span className="flex-1">{keepUnits(wait ? note.replace("Typing still works.", `Voice opens again in ${wait}; typing still works.`) : note)}</span>
      {onAgain && VOICE_AGAIN.includes(note) && (
        <button type="button" onClick={onAgain} className="shrink-0 font-medium text-accent1 hover:underline">
          Start again
        </button>
      )}
      <button type="button" aria-label="Dismiss" onClick={onDismiss} className="text-neutral2 hover:text-neutral1">
        <XIcon className="size-3.5" />
      </button>
    </p>
  );
}

/** What needs this wallet now (the drawer's own list), each with Plan it. */
function Suggestions({ address }: { address: string }) {
  const inbox = useInbox(address);
  if (!inbox.needs.some((n) => n.ask)) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs text-neutral2">Needs you</p>
      <NeedsYou needs={inbox.needs.filter((n) => n.ask)} limit={3} />
    </div>
  );
}

export function AskEmpty({ page, offline, cleared, onPick, onTalk }: { page: PageContext; offline: boolean; cleared?: boolean; onPick: (t: string) => void; onTalk?: () => void }) {
  const { address } = useConnectedWallet();
  const pair = pairFor(page);
  const slot = usePoolPrice(pair?.chain.id ?? 0, pair?.pool.id as `0x${string}` | undefined);
  const market = pair && slot.data ? priceAt(pair.frame, Number(slot.data.tick)) : null;
  const starters = startersFor(page, market);
  return (
    <div className="flex flex-1 flex-col gap-5 pt-4">
      {cleared && (
        <p role="status" className="rounded-[12px] bg-surface2 px-3 py-2 text-xs text-neutral2">
          Started over. Rules you saved from here keep running.
        </p>
      )}
      <div className="flex flex-col items-start gap-3">
        <Seal size={40} />
        <h3 className="text-xl leading-7 font-medium text-balance">When the price moves, what should happen?</h3>
        {onTalk && (
          // say it instead of typing it: the orb that will listen, smiling, as the way in
          <button
            type="button"
            onClick={onTalk}
            className="group flex items-center gap-2 rounded-full border border-surface3 py-1 pr-3.5 pl-1 text-sm text-neutral1 outline-none hover:border-accent1/50 hover:bg-surface1-hovered focus-visible:outline-1 focus-visible:outline-neutral2"
          >
            <VoiceOrb at="off" size={26} className="transition-transform group-hover:scale-110" />
            Talk instead
            <span className="text-xs text-neutral2">up to 5 min</span>
          </button>
        )}
      </div>
      {!offline && address && <Suggestions address={address} />}
      {page.address && !(page.mine && !offline) ? (
        // yours online already lists what needs you above, each with Plan it
        <WalletStarters address={page.address} mine={!!page.mine} base={starters} offline={offline} onPick={onPick} />
      ) : page.tokenId ? (
        <PositionStarters page={page} market={market} offline={offline} onPick={onPick} />
      ) : (
        <StarterBlock starters={starters} offline={offline} onPick={onPick} />
      )}
    </div>
  );
}

/** What the offline starters open, said once above them, from the starters themselves: a question opens the part of
 *  a page that answers it, a set-up opens its ticket filled in. */
function offlineLine(starters: Starter[]): string {
  const asks = starters.filter((s) => s.text.endsWith("?")).length;
  if (asks === starters.length) return "Each of these opens where you can see it.";
  if (!asks) return "Each of these opens its ticket filled in, to set it up yourself.";
  return "Each of these opens where you can see it, or set it up yourself.";
}

/** The starters under "Try", or, while the assistant is offline, under a line saying so and what they open. */
function StarterBlock({ starters, offline, onPick }: { starters: Starter[]; offline: boolean; onPick: (t: string) => void }) {
  return (
    <>
      {offline && (
        <p className="rounded-[12px] bg-surface2 px-3 py-2.5 text-sm">
          The assistant is offline right now. <span className="text-neutral2">{offlineLine(starters)}</span>
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        {!offline && <p className="text-xs text-neutral2">Try</p>}
        <StarterList starters={starters} offline={offline} onPick={onPick} />
      </div>
    </>
  );
}

/** A position page's starters: set-ups on yours (and until its owner is read), questions on someone else's, as the page
 *  marks it "view only". The owner comes from the page's own read of the position (the same query, no second call). */
function PositionStarters({ page, market, offline, onPick }: { page: PageContext; market: number | null; offline: boolean; onPick: (t: string) => void }) {
  const { address: me } = useConnectedWallet();
  const chain = chainList.find((c) => c.key === page.chain);
  const live = useLivePosition(chain?.id ?? 0, page.tokenId!);
  const owner = live.data?.owner;
  const theirs = owner && owner.toLowerCase() !== me?.toLowerCase() ? owner : undefined;
  return <StarterBlock starters={startersFor(page, market, theirs)} offline={offline} onPick={onPick} />;
}

/** A wallet page's starters, led by the one its own state calls for. */
function WalletStarters({ address, mine, base, offline, onPick }: { address: string; mine: boolean; base: Starter[]; offline: boolean; onPick: (t: string) => void }) {
  const inbox = useInbox(address);
  const lead = walletStarter(inbox.needs, mine);
  return <StarterBlock starters={lead ? [lead, ...base.slice(0, 2)] : base} offline={offline} onPick={onPick} />;
}

function StarterList({ starters, offline, onPick }: { starters: Starter[]; offline: boolean; onPick: (t: string) => void }) {
  // a starter's ticket opens under the panel: as a sheet (under a 1025 px window) the panel steps aside for it
  const ask = useAsk();
  const docked = useMedia("(min-width: 1025px)");
  return (
    <>
      {starters.map((s) => {
        const body = (
          <>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface2">
              {"icon" in s ? <s.icon className="size-[18px] text-neutral2" aria-hidden /> : <RuleGlyph kind={s.glyph} size={20} weight={1.9} />}
            </span>
            {/* the last word stays with its figure ("dips to 4,255.6") */}
            <span className="flex-1">{keepUnits(s.text).replace(/ (\S+)$/, "\u00a0$1")}</span>
            <ChevronRightIcon className="size-4 shrink-0 text-neutral2" aria-hidden />
          </>
        );
        const cls = "flex items-center gap-3 rounded-[12px] border border-surface3 px-2.5 py-2 text-left text-sm hover:bg-surface1-hovered";
        return offline ? (
          <Link
            key={s.text}
            href={s.href}
            className={cls}
            onClick={(e) => {
              if (!docked) ask.close();
              // its place is on the page already open: scroll there (the same address alone would do nothing)
              const to = new URL(s.href, window.location.href);
              if (to.hash && to.pathname === window.location.pathname && to.search === window.location.search && landNow(to.hash.slice(1))) e.preventDefault();
            }}
          >
            {body}
          </Link>
        ) : (
          <button key={s.text} type="button" onClick={() => onPick(s.send ?? s.text)} className={cls}>
            {body}
          </button>
        );
      })}
    </>
  );
}

export function ErrorRow({ err, onRetry }: { err: NonNullable<ReturnType<typeof readError>>; onRetry: () => void }) {
  if (err.error === "offline" || err.error === "cap")
    return (
      <div className="flex flex-col gap-2 rounded-[12px] bg-surface2 p-3 text-sm">
        <p>{err.message}</p>
        <p className="text-xs text-neutral2">Everything it plans, you can set up yourself:</p>
        <div className="flex gap-2">
          {[
            ["Trade", "/trade"],
            ["Pool", "/explore/pools"],
            ["Copy", "/copy"],
          ].map(([l, h]) => (
            <Button key={h} asChild variant="secondary" size="sm">
              <Link href={h!}>{l}</Link>
            </Button>
          ))}
        </div>
      </div>
    );
  return (
    <div className={cn("flex items-center gap-2 rounded-[12px] bg-surface2 p-3 text-sm")}>
      <p className="flex-1">
        {err.message}
        {waitWords(err.retryIn)}
      </p>
      {err.error !== "busy" && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
