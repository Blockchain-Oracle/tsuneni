"use client";
// The one place a cut detail lives: an (i) that opens on hover with a mouse and on a tap on a phone (a hover-only
// tooltip never opens on touch, so the detail would be lost there).

import { InfoIcon } from "lucide-react";
import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export function InfoTip({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const mouse = (e: React.PointerEvent) => e.pointerType === "mouse";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onPointerEnter={(e) => mouse(e) && setOpen(true)}
          onPointerLeave={(e) => mouse(e) && setOpen(false)}
          className={cn("inline-flex shrink-0 rounded-sm align-[-2px] text-ink-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", className)}
        >
          <InfoIcon className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-auto max-w-[280px] text-xs leading-relaxed text-ink-2" onOpenAutoFocus={(e) => e.preventDefault()}>
        {children}
      </PopoverContent>
    </Popover>
  );
}
