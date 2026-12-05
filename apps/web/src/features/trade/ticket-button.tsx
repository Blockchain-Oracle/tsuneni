"use client";
// The ticket's one button and what follows it. No wallet: Connect wallet (the way-in also offers a test wallet on Testnet). While saving it
// names the step (approving, signing, saving, confirming). Saved: the order's line, its transaction, and Fix when the
// wallet's permission didn't take. Failed: the reason in plain words and Try again.
import { ArrowUpRightIcon, CheckCircle2Icon, Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useWayIn } from "@/features/try/way-in";
import { shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type ChainConfig, explorerTx } from "@/modes/testnet";
import { busyPhase, type SavePhase } from "./save";

export function TicketButton({
  phase,
  connected,
  ready,
  label,
  blocked,
  tone = "neutral",
  testWallet,
  action,
  onRun,
}: {
  phase: SavePhase;
  connected: boolean;
  /** everything typed is usable and the reads it waits on are in */
  ready: boolean;
  /** "Sell 0.5 ETH at 4,255" */
  label: string;
  /** why it can't be placed at all here, shown on the button (e.g. Mainnet can't sell native ETH) */
  blocked?: string | null;
  tone?: "buy" | "sell" | "neutral";
  testWallet: boolean;
  /** what the wallet is for, said in the way-in dialog ("place an order") */
  action: string;
  onRun: () => void;
}) {
  const wayIn = useWayIn();
  const busy = busyPhase(phase);
  const text = busy
    ? phase.at === "approving"
      ? `Approving ${phase.symbol} for Permit2…`
      : phase.at === "signing"
        ? testWallet
          ? "Signing with your test wallet…"
          : "Sign in your wallet"
        : phase.at === "saving"
          ? "Saving…"
          : phase.at === "fixing"
            ? "Fixing the permission…"
            : "Confirming…"
    : blocked
      ? blocked
      : !connected
        ? "Connect wallet"
        : phase.at === "error"
          ? "Try again"
          : label;
  // the bright dark-mode green and rose carry a dark label (white on them reads 2.2:1 and 3.2:1)
  const colour = tone === "buy" ? "bg-success text-white hover:bg-success/90 dark:text-surface1" : tone === "sell" ? "bg-critical text-white hover:bg-critical/90 dark:text-surface1" : "";
  // no wallet: the soft brand tint, as the reference's swap card asks for one; can't be placed here: a quiet grey
  const variant = blocked ? "secondary" : !connected ? "signal-soft" : tone === "neutral" ? "signal" : "default";
  return (
    <TicketBar>
      {phase.at === "error" && (
        <Alert variant="destructive">
          <AlertDescription>{phase.text}</AlertDescription>
        </Alert>
      )}
      <Button
        variant={variant}
        // the label says the whole order ("Buy ETH with 0.464395 USDC (100%) if it falls to 1,301.20"): it wraps onto
        // balanced lines and steps down a size when long, never clipped at the button's edges
        className={cn(
          "h-auto min-h-14 w-full rounded-[20px] px-5 py-2.5 font-[535] leading-snug whitespace-normal text-balance",
          text.length > 34 ? "text-base" : "text-lg",
          connected && !blocked && colour,
        )}
        disabled={busy || !!blocked || (connected && !ready)}
        onClick={() => (!connected ? wayIn.open({ action }) : onRun())}
      >
        {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
        {text}
      </Button>
    </TicketBar>
  );
}

/**
 * The ticket's bottom bar. It rides the screen's bottom edge while the ticket is in view, so a ticket taller than the
 * screen never hides its button, and stays at the ticket's end once you scroll past (the chart and lists below aren't
 * the ticket's). Under 640 px the ticket has no frame, so the bar spans the screen like a phone's own bottom bar.
 */
export function TicketBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-col gap-3 rounded-b-[24px] bg-surface1 px-4 pt-3 pb-4 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-4 before:bg-linear-to-t before:from-surface1 before:to-transparent before:content-[''] below-640:mb-0 below-640:rounded-none below-640:pb-[calc(12px+env(safe-area-inset-bottom))]">
      {children}
    </div>
  );
}

/** After a save: what was saved, its transaction, and Fix when the permission read back short. */
export function Saved({ chain, phase, title, line, onFix, onAnother }: { chain: ChainConfig; phase: Extract<SavePhase, { at: "done" }> | Extract<SavePhase, { at: "fixing" }>; title: string; line: string; onFix: () => void; onAnother: () => void }) {
  const done = phase.at === "done" ? phase : null;
  const short = done?.short ?? [];
  return (
    <div className="flex flex-col gap-4" role="status">
      <div className="flex flex-col gap-2 rounded-xl bg-success/10 p-4">
        <p className="flex items-center gap-2 text-base font-[535] text-success">
          <CheckCircle2Icon className="size-5" aria-hidden /> {title}
        </p>
        <p className="text-sm text-neutral1">{line}</p>
        {done && (
          <a href={explorerTx(chain.id, done.hash)} target="_blank" rel="noreferrer" className="inline-flex w-fit items-center gap-0.5 text-sm text-accent1-ink hover:underline">
            <span className="num">{shortHash(done.hash)}</span> on {chain.name}&apos;s explorer <ArrowUpRightIcon className="size-3.5" aria-hidden />
          </a>
        )}
      </div>
      {short.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col gap-3">
            <span className="flex items-start gap-2">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              Your wallet&apos;s permission for {short.map((s) => s.token.symbol).join(" and ")} didn&apos;t take, so this order would skip when it fires. One more transaction fixes it.
            </span>
            <Button size="sm" variant="outline" className="w-fit" onClick={onFix}>
              Fix it
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {phase.at === "fixing" ? (
        <Button disabled className="h-12 rounded-[20px]">
          <Loader2Icon className="animate-spin" data-icon="inline-start" /> Fixing the permission…
        </Button>
      ) : (
        <Button variant="secondary" className="h-12 rounded-[20px] text-base" onClick={onAnother}>
          Place another
        </Button>
      )}
    </div>
  );
}
