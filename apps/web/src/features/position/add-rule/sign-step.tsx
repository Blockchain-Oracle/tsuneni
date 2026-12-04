"use client";
// Add rule's last step and its result, as plain views of a state: the dialog drives them, and the /dev gallery
// renders every state from the same code.
import { TapTip } from "@/components/marks/info-tip";
import { Unit } from "@/components/marks/token-pair";
import { CheckIcon, ExternalLinkIcon, EyeIcon, Loader2Icon, XIcon } from "lucide-react";
import Link from "next/link";
import type { Hex } from "viem";
import { formatEther } from "viem";
import { LiveDot } from "@/components/marks/status-chip";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { amount as fmt, shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type ChainId, explorerTx, MODE_NAME } from "@/modes/testnet";

export type Phase =
  | { at: "idle" }
  | { at: "switching" }
  | { at: "allowing"; hash?: Hex }
  | { at: "approving" }
  | { at: "signing" }
  | { at: "saving"; hash?: Hex }
  | { at: "saved"; hash: Hex; ruleId: bigint | null; note?: string }
  | { at: "error"; text: string };

/** Who is looking: no wallet yet, the position's owner, or someone else. */
export type Viewer = "none" | "owner" | "other";

export function StepDot({ state, n }: { state: "todo" | "active" | "done" | "failed"; n: number }) {
  return (
    <span
      className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium ${state === "done" ? "bg-signal-fill text-signal-foreground" : state === "active" ? "bg-signal-soft text-signal-ink" : state === "failed" ? "bg-down-soft text-down" : "border text-ink-3"}`}
    >
      {state === "done" ? <CheckIcon className="size-3.5" /> : state === "active" ? <Loader2Icon className="size-3.5 animate-spin" /> : state === "failed" ? <XIcon className="size-3.5" /> : n}
    </span>
  );
}

type SignProps = {
  words: string;
  chainName: string;
  chainId: ChainId;
  tokenId: string;
  owner: string;
  ownerIsDemo: boolean;
  viewer: Viewer;
  /** where "Use one of yours" goes, for a connected viewer who isn't the owner */
  homeHref?: string;
  value: bigint;
  needsAllow: boolean;
  phase: Phase;
  /** a chained next step, saved with the rule: its words, the token it sells and how much at most */
  then?: { words: string; symbol: string; spend: string; needsApprove: boolean };
  /** what saving costs now, in wei (null: can't estimate yet, e.g. before an approval) */
  fee?: bigint | null;
  /** how long it stays active, in words */
  active?: string;
};

// the order the steps run in, so each dot knows whether it's done, running or still to come
const ORDER: Phase["at"][] = ["switching", "allowing", "approving", "signing", "saving"];
const dot = (phase: Phase, at: Phase["at"]): "todo" | "active" | "done" => {
  const now = ORDER.indexOf(phase.at);
  const mine = ORDER.indexOf(at);
  return now === mine ? "active" : now > mine ? "done" : "todo";
};

/** The read-back: what is signed, where, who it belongs to, and the one or two transactions it takes. */
export function SignStep(p: SignProps) {
  const { phase } = p;
  return (
    <div className="flex flex-col gap-4">
      {p.viewer !== "owner" && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md bg-muted px-3 py-2 text-sm">
          <span className="inline-flex items-center gap-1.5">
            <EyeIcon className="size-3.5 shrink-0 text-ink-3" />
            {p.ownerIsDemo ? "The demo wallet's position · read only" : `${shortHash(p.owner)}'s position · only its owner can sign`}
          </span>
          {p.homeHref && (
            <Link href={p.homeHref} className="text-signal-ink hover:underline">
              Use one of yours
            </Link>
          )}
        </div>
      )}
      <div className="rounded-lg border p-4">
        <div className="label-micro">{p.viewer === "owner" ? "You're signing" : "The owner would sign"}</div>
        <p className="mt-1 text-sm font-medium">{p.words}</p>
        {p.then && (
          <p className="mt-1 text-sm">
            <span className="text-ink-3">Then · </span>
            {p.then.words} <span className="text-ink-3 num">(up to {p.then.spend} <Unit symbol={p.then.symbol} size={13} />; it waits until the exit is done)</span>
          </p>
        )}
        <p className="mt-1 text-xs text-ink-3">
          {MODE_NAME} · on {p.chainName} · position #{p.tokenId} stays in {p.viewer === "owner" ? "your" : "the owner's"} wallet
          {p.value > 0n ? <> · adds {fmt(Number(formatEther(p.value)), 4)} <Unit symbol="ETH" size={11} /> to the gas budget</> : ""}
        </p>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-xs">
          <dt className="text-ink-3">Network fee</dt>
          <dd className="num">{p.fee != null ? <>≈ {fmt(Number(formatEther(p.fee)), 3)} <Unit symbol="ETH" size={11} />, from your wallet</> : "estimated when you sign"}</dd>
          {p.active && (
            <>
              <dt className="text-ink-3">Active</dt>
              <dd>{p.active}</dd>
            </>
          )}
        </dl>
      </div>
      <ol className="flex flex-col gap-2 text-sm">
        {[
          p.needsAllow && { at: "allowing" as const, text: <>Allow Tsuneni on {p.chainName}</>, hint: "Lets the Executor act on the owner's positions on this chain. Once per chain; revoke it any time in Settings." },
          p.then?.needsApprove && { at: "approving" as const, text: <>Let Permit2 move {p.then.symbol}</>, hint: "Once per token. It moves nothing yet." },
          p.then && { at: "signing" as const, text: <>Sign a limit: up to {p.then.spend} <Unit symbol={p.then.symbol} size={13} /></>, hint: "For the next step, valid 90 days. A signature, no gas." },
          { at: "saving" as const, text: <>Save {p.then ? "both steps" : "the rule"} on {p.chainName}</>, hint: undefined },
        ]
          .filter((x) => !!x)
          .map((x, i) => (
            <li key={x.at} className="flex items-center gap-3">
              <StepDot state={dot(phase, x.at)} n={i + 1} />
              {x.hint ? (
                <TapTip tip={x.hint} className="cursor-help text-left underline decoration-dotted decoration-ink-3 underline-offset-4">
                  {x.text}
                </TapTip>
              ) : (
                <span>{x.text}</span>
              )}
            </li>
          ))}
      </ol>
      {phase.at === "error" && (
        <Alert variant="destructive">
          <AlertDescription>{phase.text}</AlertDescription>
        </Alert>
      )}
      {(phase.at === "allowing" || phase.at === "saving") && phase.hash && (
        <p className="flex items-center gap-2 text-xs text-ink-2">
          <Loader2Icon className="size-3.5 animate-spin" /> Confirming ·
          <a href={explorerTx(p.chainId, phase.hash)} target="_blank" rel="noreferrer" className="font-mono text-signal-ink">
            {shortHash(phase.hash)}
          </a>
        </p>
      )}
    </div>
  );
}

/** The sign button's words for each state; null when the viewer can't sign (the caller shows Connect or read only). */
export function signLabel(phase: Phase, wrongChain: boolean, needsAllow: boolean, chainName: string): string {
  if (phase.at === "switching") return `Switching to ${chainName}`;
  if (phase.at === "allowing") return "Allow in your wallet";
  if (phase.at === "approving") return "Approve in your wallet";
  if (phase.at === "signing") return "Sign in your wallet";
  if (phase.at === "saving") return phase.hash ? "Saving…" : "Confirm in your wallet";
  if (wrongChain) return `Switch to ${chainName} and sign`;
  return needsAllow ? "Allow and save" : "Save rule";
}

type SavedProps = {
  chainName: string;
  chainId: ChainId;
  hash: Hex;
  watching: boolean;
  /** a price trigger's pool ("Unichain Sepolia's WETH/USDC 0.25% pool"); default "this pool" */
  watchedPool?: string;
  /** the next step saved with it, in the card's words */
  then?: string;
  elapsedS: number;
  /** no mirror after 60 s: offer to send the rule to the Watcher again */
  slow: boolean;
  resent: "idle" | "sending" | "sent" | "failed";
  onResend?: () => void;
};

/** After saving: "Saved · waiting for the Watcher" until its mirror arrives, then "Watching"; Resend after 60 s. */
export function SavedView(p: SavedProps) {
  return (
    <div className="flex flex-col gap-3 py-2">
      <div className={`flex items-center gap-3 rounded-lg p-4 ${p.watching ? "bg-signal-soft" : "bg-wait-soft"}`}>
        {p.watching ? <LiveDot /> : <Loader2Icon className="size-4 animate-spin text-wait" />}
        <div>
          <p className="text-sm font-medium">{p.watching ? "Watching" : `Saved on ${p.chainName} · waiting for the Watcher to pick it up`}</p>
          <p className="text-xs text-ink-2">{p.watching ? `It runs on its own from here, on every swap of ${p.watchedPool ?? "this pool"}.` : `${p.elapsedS} s · it usually takes a few seconds`}</p>
        </div>
      </div>
      {p.then && (
        <p className="text-sm text-ink-2">
          <span className="font-medium text-foreground">Then · </span>
          {p.then} · starts when this one acts
        </p>
      )}
      <a href={explorerTx(p.chainId, p.hash)} target="_blank" rel="noreferrer" className="inline-flex w-fit items-center gap-1 font-mono text-xs text-signal-ink hover:underline">
        Saved in {shortHash(p.hash)} <ExternalLinkIcon className="size-3" />
      </a>
      {p.slow && (
        <div className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">
          <span>Not picked up yet. Send it to the Watcher again?</span>
          <Button size="sm" variant="outline" disabled={p.resent === "sending" || p.resent === "sent"} onClick={p.onResend}>
            {p.resent === "sending" ? "Sending…" : p.resent === "sent" ? "Sent" : p.resent === "failed" ? "Try again" : "Resend"}
          </Button>
        </div>
      )}
    </div>
  );
}
