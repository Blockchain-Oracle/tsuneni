"use client";
// Testnet mode, in place (D2): one switch in Settings, a confirmation before turning it on, a green wrench pill in the
// header while it's on, and a banner at the top of the account drawer. Turning it off goes straight back to Mainnet.

import { WrenchIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useMode } from "@/modes/mode-root";

// One confirm for the whole app, mounted in the header: it outlives the menu or drawer row that asked for it, so the
// "…" menu can close as the confirm opens instead of floating over its scrim.
let asking = false;
const watchers = new Set<() => void>();
const setAsking = (v: boolean) => {
  asking = v;
  watchers.forEach((w) => w());
};
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};

/** The Settings row: "Testnet mode" with its switch; turning it on asks first (`onAsk` lets a menu close itself). */
export function TestnetModeSwitch({ className, onAsk }: { className?: string; onAsk?: () => void }) {
  const { mode, switchTo } = useMode();
  const on = mode === "testnet";
  return (
    <label className={cn("flex cursor-pointer items-center justify-between gap-4", className)}>
      <WrenchIcon className="size-6 shrink-0 text-neutral2" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-base">Testnet mode</span>
        <span className="block text-sm text-neutral2">Test funds on Base Sepolia and Unichain Sepolia</span>
      </span>
      <Switch
        checked={on}
        onCheckedChange={(v) => {
          if (!v) return switchTo("mainnet");
          onAsk?.();
          setAsking(true);
        }}
        aria-label="Testnet mode"
      />
    </label>
  );
}

/** Mounted once, in the header. */
export function TestnetModeConfirmHost() {
  const open = useSyncExternalStore(watch, () => asking, () => false);
  const { switchTo } = useMode();
  return (
    <TestnetModeConfirm
      open={open}
      onCancel={() => setAsking(false)}
      onConfirm={() => {
        setAsking(false);
        switchTo("testnet");
      }}
    />
  );
}

export function TestnetModeConfirm({ open, onCancel, onConfirm }: { open: boolean; onCancel: () => void; onConfirm: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader className="items-center text-center sm:items-center sm:text-center">
          <span className="mb-2 flex size-12 items-center justify-center rounded-md border border-dashed border-success bg-success-secondary text-success">
            <WrenchIcon className="size-6" />
          </span>
          <DialogTitle>Turn on Testnet mode?</DialogTitle>
          <DialogDescription>
            Pools, positions and rules on Base Sepolia and Unichain Sepolia, with test funds that aren&apos;t real money. Test pools set their own prices, so ETH reads differently from the market. Your Mainnet positions keep running.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-col gap-2 sm:flex-col sm:gap-2 [&>[data-slot=button]]:h-12 [&>[data-slot=button]]:flex-none">
          <Button variant="signal" size="xl" onClick={onConfirm} className="w-full">
            Turn on Testnet mode
          </Button>
          <Button variant="ghost" size="xl" onClick={onCancel} className="w-full">
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The header's mark while Testnet mode is on: a green wrench; it opens Settings. */
export function TestnetPill({ onOpen }: { onOpen: () => void }) {
  const { mode } = useMode();
  if (mode !== "testnet") return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onOpen}
          aria-label="Testnet mode is on. Open Settings to turn it off."
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-[8px] border border-dashed border-success bg-success-secondary text-success outline-none hover:brightness-95 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-neutral2"
        >
          <WrenchIcon className="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="end">
        You&apos;re in Testnet mode. Switch to Mainnet in Settings.
      </TooltipContent>
    </Tooltip>
  );
}

/** The drawer's banner while Testnet mode is on: a strip across the drawer's top, as the reference draws it (centred,
 *  on the success tint, a dashed line under it). Light text is the deeper green, for contrast on the tint. */
export function TestnetBanner({ onOpen, className }: { onOpen: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex h-11 w-[calc(100%+2rem)] items-center justify-center gap-2 border-b border-dashed border-surface3 bg-success-secondary p-3 text-sm text-success-hovered outline-none hover:brightness-95 focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-neutral2 dark:text-success",
        className,
      )}
    >
      <WrenchIcon className="size-5 shrink-0" /> You&apos;re in Testnet mode
    </button>
  );
}
