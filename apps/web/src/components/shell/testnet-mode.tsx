"use client";
// Testnet mode, in place (D2): one switch in Settings, a confirmation before turning it on, a green wrench pill in the
// header while it's on, and a banner at the top of the account drawer. Turning it off goes straight back to Mainnet.

import { WrenchIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useMode } from "@/modes/mode-root";

/** The Settings row: "Testnet mode" with its switch; turning it on asks first. */
export function TestnetModeSwitch({ className }: { className?: string }) {
  const { mode, switchTo } = useMode();
  const [asking, setAsking] = useState(false);
  const on = mode === "testnet";
  return (
    <>
      <label className={cn("flex cursor-pointer items-center justify-between gap-4", className)}>
        <span className="min-w-0">
          <span className="block text-base">Testnet mode</span>
          <span className="block text-sm text-neutral2">Test funds on Base Sepolia and Unichain Sepolia</span>
        </span>
        <Switch checked={on} onCheckedChange={(v) => (v ? setAsking(true) : switchTo("mainnet"))} aria-label="Testnet mode" />
      </label>
      <TestnetModeConfirm
        open={asking}
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          switchTo("testnet");
        }}
      />
    </>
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
            Pools, positions and rules on Base Sepolia and Unichain Sepolia, with test funds. Nothing here is real money, and you can try it with a test wallet. Your Mainnet positions keep running.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="sm:flex-col sm:gap-2">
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
        You&apos;re in Testnet mode. Turn it off in Settings.
      </TooltipContent>
    </Tooltip>
  );
}

/** The drawer's banner while Testnet mode is on. */
export function TestnetBanner({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-2 rounded-md border border-dashed border-success bg-success-secondary px-3 py-2 text-left text-sm font-medium text-success outline-none hover:brightness-95 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-neutral2"
    >
      <WrenchIcon className="size-4 shrink-0" /> You&apos;re in Testnet mode
    </button>
  );
}
