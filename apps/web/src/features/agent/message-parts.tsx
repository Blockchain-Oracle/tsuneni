"use client";
// One message of the conversation, part by part: the person's words; the agent's words (short, with links); each tool
// as one quiet line that opens to what it read; and ask_to_approve as the plan card. Figures live in the lines and
// the card, which come from the tools, never from the model's sentence.
import type { UIMessage } from "ai";
import { CheckIcon, ChevronDownIcon, CircleAlertIcon, Loader2Icon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import type { PlanView } from "@/agent/plan";
import type { PlanStep } from "@/agent/steps";
import type { ApproveOut, PlanOut, ReadOut } from "@/agent/tools";
import { cn } from "@/lib/utils";
import { PlanCard } from "./plan-card";

const RUNNING: Record<string, string> = {
  wallet: "Reading the wallet",
  position: "Reading the position",
  pool: "Reading today's prices",
  activity: "Reading what the rules did",
  traders: "Reading the Copy board",
  latency: "Reading the measured latency",
  draft_plan: "Checking the plan against today's prices and the last 30 days",
};

type ToolPart = { type: string; toolCallId: string; state: string; input?: unknown; output?: unknown; errorText?: string };
const isTool = (p: UIMessage["parts"][number]): p is UIMessage["parts"][number] & ToolPart => p.type.startsWith("tool-");

/** The newest draft_plan in the conversation whose plan has this id, with the steps it was asked to check. */
export function findDraft(messages: UIMessage[], planId: string): { plan: PlanView; steps: PlanStep[] } | null {
  for (let i = messages.length - 1; i >= 0; i--)
    for (const p of [...messages[i]!.parts].reverse()) {
      if (!isTool(p) || p.type !== "tool-draft_plan" || p.state !== "output-available") continue;
      const out = p.output as PlanOut;
      if (out.plan?.id === planId) return { plan: out.plan, steps: (p.input as { steps: PlanStep[] }).steps };
    }
  return null;
}

/** What the voice says for one answer: its first two sentences, plain (no bold, links as their words), and a pointer
 *  to the card when there is one; with, silently, each tool's summary and the plan's steps in numbers as its facts. */
export function spokenOf(m: UIMessage): { line: string; facts: string } {
  const text = m.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join(" ")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const facts = m.parts
    .filter(isTool)
    .filter((p) => p.state === "output-available" && p.type !== "tool-ask_to_approve")
    .map((p) => {
      const o = p.output as PlanOut | ReadOut;
      const plan = "plan" in o && o.plan ? ` Steps: ${o.plan.steps.map((s) => [s.words, ...s.outcome.map((x) => `${x.when}: ${x.then}`), ...s.problems].join(". ")).join(" | ")}` : "";
      return `${o.summary}${plan}`;
    })
    .join("\n");
  const card = m.parts.some((p) => p.type === "tool-ask_to_approve");
  const first = text.split(/(?<=[.!?])\s+/).slice(0, 2).join(" ");
  return { line: `${first || (card ? "Here's the plan." : "Done.")}${card ? " It's on screen; Approve on the card opens your wallet." : ""}`, facts };
}

/** The agent's words: paragraphs, **bold** and links (the app's own open here; others in a new tab). */
function Words({ text }: { text: string }) {
  return (
    <>
      {text
        .trim()
        .split(/\n{2,}/)
        .map((para, i) => (
          <p key={i} className="whitespace-pre-wrap">
            {inline(para)}
          </p>
        ))}
    </>
  );
}
function inline(s: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)|(https?:\/\/[^\s)]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    if (m[1]) out.push(<strong key={m.index} className="font-medium">{m[1]}</strong>);
    else {
      const href = m[3] ?? m[4]!;
      const label = m[2] ?? href.replace(/^https?:\/\//, "");
      const local = href.startsWith("/") || (typeof window !== "undefined" && href.startsWith(window.location.origin));
      out.push(
        local ? (
          <Link key={m.index} href={href.replace(typeof window !== "undefined" ? window.location.origin : "", "") || "/"} className="text-accent1-ink underline-offset-2 hover:underline">
            {label}
          </Link>
        ) : (
          <a key={m.index} href={href} target="_blank" rel="noreferrer" className="break-all text-accent1-ink underline-offset-2 hover:underline">
            {label}
          </a>
        ),
      );
    }
    last = re.lastIndex;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

function ToolLine({ part }: { part: ToolPart }) {
  const [open, setOpen] = useState(false);
  const name = part.type.slice(5);
  const out = part.output as ReadOut | PlanOut | undefined;
  if (part.state === "input-streaming" || part.state === "input-available")
    return (
      <p className="flex items-center gap-1.5 text-xs text-neutral2" role="status">
        <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
        {RUNNING[name] ?? "Working"}
      </p>
    );
  if (part.state === "output-error" || !out)
    return (
      <p className="flex items-center gap-1.5 text-xs text-critical">
        <CircleAlertIcon className="size-3.5" aria-hidden />
        Couldn&apos;t read that just now
      </p>
    );
  return (
    <div className="flex flex-col gap-1">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-fit items-center gap-1.5 text-left text-xs text-neutral2 hover:text-neutral1">
        {out.ok ? <CheckIcon className="size-3.5 shrink-0 text-neutral3" aria-hidden /> : <CircleAlertIcon className="size-3.5 shrink-0 text-warning" aria-hidden />}
        {out.summary}
        <ChevronDownIcon className={cn("size-3 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && <pre className="max-h-56 overflow-auto rounded-[12px] bg-surface2 p-2 font-sans text-[11px] leading-4 whitespace-pre-wrap text-neutral2">{out.text}</pre>}
    </div>
  );
}

export function MessageView({ message, all, onApprove }: { message: UIMessage; all: UIMessage[]; onApprove: (toolCallId: string, out: ApproveOut) => void }) {
  if (message.role === "user")
    return (
      <div className="ml-8 self-end rounded-[16px] rounded-br-[6px] bg-surface2 px-3 py-2 text-sm">
        {message.parts.map((p, i) => (p.type === "text" ? <p key={i} className="whitespace-pre-wrap">{p.text}</p> : null))}
      </div>
    );
  return (
    <div className="flex flex-col gap-2 text-sm leading-5">
      {message.parts.map((p, i) => {
        if (p.type === "text") return p.text.trim() ? <div key={i} className="flex flex-col gap-2"><Words text={p.text} /></div> : null;
        if (!isTool(p)) return null;
        if (p.type === "tool-ask_to_approve") {
          if (p.state === "input-streaming") return null;
          const planId = (p.input as { planId?: string } | undefined)?.planId ?? "";
          return <PlanCard key={p.toolCallId} draft={findDraft(all, planId)} output={p.state === "output-available" ? (p.output as ApproveOut) : undefined} onResolve={(out) => onApprove(p.toolCallId, out)} />;
        }
        return <ToolLine key={p.toolCallId} part={p} />;
      })}
    </div>
  );
}
