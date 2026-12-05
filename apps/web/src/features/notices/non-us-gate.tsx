"use client";
// The one question before a first write on Robinhood Chain (lib/non-us.ts): confirm, then the write carries on.
import Image from "next/image";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { nonUsStore } from "@/lib/non-us";

export function NonUsGate() {
  const ask = useSyncExternalStore(nonUsStore.subscribe, nonUsStore.get, () => null);
  const [ticked, setTicked] = useState(false);
  return (
    <Dialog
      open={!!ask}
      onOpenChange={(o) => {
        if (!o) {
          setTicked(false);
          nonUsStore.answer(false);
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Image src="/logos/robinhood.png" alt="" width={24} height={24} className="rounded-md" />
            <DialogTitle>Not for US persons</DialogTitle>
          </div>
          <DialogDescription>
            Robinhood&apos;s stock tokens on {ask?.chain ?? "Robinhood Chain"} aren&apos;t offered to US persons, and are restricted in Canada, the UK, Switzerland and the UAE.
          </DialogDescription>
        </DialogHeader>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-surface2 p-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--accent1)]" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
          <span>I&apos;m not a US person, and these tokens are allowed where I live.</span>
        </label>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              setTicked(false);
              nonUsStore.answer(false);
            }}
          >
            Cancel
          </Button>
          <Button
            disabled={!ticked}
            onClick={() => {
              setTicked(false);
              nonUsStore.answer(true);
            }}
          >
            Confirm
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
