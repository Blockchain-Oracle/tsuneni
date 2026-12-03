"use client";
// "Last looked" at what your rules did, per wallet, in this browser's storage: the bell's unread count and the
// Portfolio's "while you were away" line read the same value. Through useSyncExternalStore, so the server render
// (and the first client one) shows no count rather than a wrong one.
import { useSyncExternalStore } from "react";
import type { ActionRow } from "@/lib/indexer";

const SEEN = (address: string) => `tsuneni.seen.${address.toLowerCase()}`;

const seenListeners = new Set<() => void>();
function subscribeSeen(cb: () => void) {
  seenListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    seenListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
export function useSeen(address: string): [number, (t: number) => void] {
  const key = SEEN(address);
  const seen = useSyncExternalStore(
    subscribeSeen,
    () => Number(localStorage.getItem(key) ?? 0),
    () => Number.MAX_SAFE_INTEGER,
  );
  const mark = (t: number) => {
    localStorage.setItem(key, String(t));
    seenListeners.forEach((l) => l());
  };
  return [seen, mark];
}

/** What the person sees in the bell and the "while you were away" line: rule actions, Act now and arrivals. */
export const isNotable = (a: ActionRow) => a.kind === "reactive" || a.kind === "owner-run" || a.kind === "arrival";
