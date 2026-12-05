"use client";
// A page's main actions, fixed to the bottom of the screen at 1024 px and below (B9): a pool's Swap · Add liquidity,
// a position's actions. Not a tab bar: the places live in the logo's menu. It slides away while the page scrolls down
// and comes back on the way up, and a spacer keeps the page's last row clear of it. Above 1024 px it renders nothing;
// the page shows the same actions in place.
import { type ReactNode, useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const MAX = 100; // the bar's height cap: hidden means translated a full cap (plus the safe area) out of view

export function MobileBar({ children, className }: { children: ReactNode; className?: string }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const on = () => {
      const y = window.scrollY;
      // a few pixels of slack, so a resting thumb doesn't flicker it
      if (Math.abs(y - last) < 6) return;
      setHidden(y > last && y > 80);
      last = y;
    };
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <>
      <div aria-hidden className="h-[calc(72px+env(safe-area-inset-bottom))] from-1025:hidden" />
      <div
        className={cn(
          "fixed bottom-0 left-0 right-(--ask-pad) z-30 flex max-h-[calc(100px+env(safe-area-inset-bottom))] items-center gap-2 border-t border-surface3 bg-surface1 px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] transition-transform duration-500 ease-[cubic-bezier(0.25,0.1,0.25,1)] from-1025:hidden [&>*]:flex-1",
          className,
        )}
        style={{ transform: hidden ? `translateY(calc(${MAX}px + env(safe-area-inset-bottom)))` : undefined }}
      >
        {children}
      </div>
    </>
  );
}
