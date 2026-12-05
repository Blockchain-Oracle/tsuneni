"use client";
// Hover any of our words and it explains itself in numbers. ActionHover wraps an action's word ("Re-ranged", "Sold",
// "Not filled"): what moved the price, what it did, what came back, how long the loop took, and its three
// transactions (the swap, Reactive's reaction, the action). RuleHover wraps a rule's name ("Stop loss"): what it does
// and its levels. A mouse opens them on hover; a tap opens them on a phone (a hover-only card never opens on touch).
import { ArrowUpRightIcon } from "lucide-react";
import { useRef, useState } from "react";
import { legNames } from "@/components/marks/stopwatch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ago, shortHash } from "@/lib/format";
import type { ActionRow, RuleRow } from "@/lib/indexer";
import { describe, outcome, ruleFrame } from "@/lib/rules";
import { cn } from "@/lib/utils";
import { actionStory, actionVerb, chargedLine, jobName, loopTime } from "@/lib/words";
import { chainById, configFor, explorerTx, modeOfChain } from "@/modes/testnet";

/** Opens on a mouse's hover and on a tap; a click after a hover keeps it open. */
export function HoverPop({ trigger, children, label, className }: { trigger: React.ReactNode; children: React.ReactNode; label: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const hovered = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mouse = (e: React.PointerEvent) => e.pointerType === "mouse";
  const later = (f: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(f, ms);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onPointerEnter={(e) => mouse(e) && ((hovered.current = true), later(() => setOpen(true), 150))}
          onPointerLeave={(e) => mouse(e) && ((hovered.current = false), later(() => setOpen(false), 120))}
          onClick={(e) => hovered.current && open && e.preventDefault()}
          className={cn("cursor-help rounded-sm underline decoration-neutral3 decoration-dotted underline-offset-4 outline-none hover:decoration-neutral2 focus-visible:ring-2 focus-visible:ring-ring", className)}
        >
          {trigger}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        className="w-80 gap-3"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onPointerEnter={(e) => mouse(e) && later(() => setOpen(true), 0)}
        onPointerLeave={(e) => mouse(e) && later(() => setOpen(false), 120)}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

function Leg({ name, chainId, hash }: { name: string; chainId: number | null | undefined; hash: string | null | undefined }) {
  const chain = chainId != null ? chainById(chainId) : undefined;
  return (
    <li className="flex items-center justify-between gap-3">
      <span className="text-neutral2">
        {name}
        {chain ? ` · ${chain.name}` : ""}
      </span>
      {hash && chainId != null ? (
        <a href={explorerTx(chainId, hash)} target="_blank" rel="noreferrer" className="num inline-flex items-center gap-0.5 text-accent1-ink hover:underline">
          {shortHash(hash)}
          <ArrowUpRightIcon className="size-3.5" aria-hidden />
        </a>
      ) : (
        <span className="text-neutral3">waiting</span>
      )}
    </li>
  );
}

/** An action's word with its story on hover. `children` overrides the word shown (default: the verb). */
export function ActionHover({ action: a, rule, children, className }: { action: ActionRow; rule?: RuleRow; children?: React.ReactNode; className?: string }) {
  // the reaction runs on the Reactive chain of the action's own mode (Lasna for a Testnet chain)
  const reactiveId = configFor(modeOfChain(a.chainId)).reactive.id;
  const o = outcome(a.status, a.kind, a.swappedIn);
  const verb = o === "done" || o === "unknown" ? actionVerb(a, rule) : a.status === 0 ? "Not filled" : o === "skipped" ? "Skipped" : "Failed";
  const took = loopTime(a);
  const p = a.proof;
  const names = legNames(p?.originKind);
  const charged = chargedLine(a);
  const when = a.callbackTimeMs ? ago(Number(a.callbackTimeMs)) : null;
  return (
    <HoverPop label={`${verb}: details`} trigger={children ?? verb} className={className}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-base font-[535] text-neutral1">{verb}</p>
        {when && <span className="text-xs text-neutral2">{when}</span>}
      </div>
      <p className="text-sm leading-relaxed text-neutral1">{actionStory(a, rule)}</p>
      {rule && <p className="text-xs text-neutral2">{jobName(rule)} · {describe(rule, ruleFrame(rule))}</p>}
      {a.kind === "reactive" && (
        <>
          <div className="flex items-baseline justify-between border-t border-surface3 pt-3">
            <span className="text-neutral2">Swap to action</span>
            <span className="num text-base font-[535] text-neutral1">{took ?? "—"}</span>
          </div>
          <ol className="flex flex-col gap-1.5 text-sm">
            <Leg name={names[0]![0]!.toUpperCase() + names[0]!.slice(1)} chainId={p?.originChainId} hash={p?.originTx} />
            <Leg name="Reaction" chainId={reactiveId} hash={p?.reactiveTx} />
            <Leg name="Action" chainId={a.chainId} hash={a.callbackTx} />
          </ol>
        </>
      )}
      {charged && <p className="text-xs text-neutral2">Paid {charged}</p>}
    </HoverPop>
  );
}

/** A rule's name with what it does on hover. */
export function RuleHover({ rule, children, className }: { rule: RuleRow; children?: React.ReactNode; className?: string }) {
  const frame = ruleFrame(rule);
  const name = jobName(rule, frame);
  return (
    <HoverPop label={`${name}: what it does`} trigger={children ?? name} className={className}>
      <p className="text-base font-[535] text-neutral1">{name}</p>
      <p className="text-sm leading-relaxed text-neutral1">{describe(rule, frame)}</p>
      <p className="text-xs text-neutral2">
        It runs on Reactive Network about a second after the swap that crosses its level, from your wallet. Nothing leaves your wallet until then.
      </p>
    </HoverPop>
  );
}
