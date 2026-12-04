"use client";
// The one place a cut detail lives: a popup that opens on hover with a mouse and on a tap on a phone (a hover-only
// tooltip never opens on touch, so the detail would be lost there). InfoTip is the (i) form; TapTip wraps any text.

import { InfoIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export function TapTip({ label, tip, children, className }: { label?: string; tip: React.ReactNode; children: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  // opened by a mouse's hover: its click keeps it open (else hover-then-click would shut what the hover just showed)
  const hovered = useRef(false);
  const mouse = (e: React.PointerEvent) => e.pointerType === "mouse";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onPointerEnter={(e) => mouse(e) && ((hovered.current = true), setOpen(true))}
          onPointerLeave={(e) => mouse(e) && ((hovered.current = false), setOpen(false))}
          onClick={(e) => hovered.current && open && e.preventDefault()}
          className={cn("rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}
        >
          {children}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" collisionPadding={12} className="w-auto max-w-[280px] text-xs leading-relaxed text-ink-2" onOpenAutoFocus={(e) => e.preventDefault()}>
        {tip}
      </PopoverContent>
    </Popover>
  );
}

export function InfoTip({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <TapTip label={label} tip={children} className={cn("inline-flex shrink-0 align-[-2px] text-ink-3 hover:text-foreground", className)}>
      <InfoIcon className="size-3.5" />
    </TapTip>
  );
}
