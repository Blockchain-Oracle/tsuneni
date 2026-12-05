"use client";
import { useSyncExternalStore } from "react";

/** A CSS media query as React state (false on the server): the window's, for what is about the window itself. */
export function useMedia(query: string) {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

// The page's own width: the body's content box, which the Ask panel narrows when it stands beside the page. The
// layout's breakpoints read the same width (container queries on body, globals.css), so script and styles agree.
let pageWidth = 0;
const listeners = new Set<() => void>();
let observer: ResizeObserver | null = null;

function subscribePage(cb: () => void) {
  listeners.add(cb);
  if (!observer) {
    observer = new ResizeObserver(([entry]) => {
      pageWidth = entry!.contentRect.width;
      listeners.forEach((f) => f());
    });
    observer.observe(document.body);
  }
  return () => listeners.delete(cb);
}

function readPage() {
  if (!pageWidth) {
    const s = getComputedStyle(document.body);
    pageWidth = document.body.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
  }
  return pageWidth;
}

/** `useMedia` for one width, `(min-width: Npx)` or `(max-width: Npx)`, read against the page's width, not the window's. */
export function usePageMedia(query: `(${"min" | "max"}-width: ${number}px)`) {
  const [, side, n] = /\((min|max)-width: (\d+)px\)/.exec(query)!;
  const at = Number(n);
  return useSyncExternalStore(
    subscribePage,
    () => (side === "min" ? readPage() >= at : readPage() <= at),
    () => false,
  );
}
