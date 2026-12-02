"use client";
import { useSyncExternalStore } from "react";

/** false on the server and the first client render, true after hydration (for client-only values like the theme). */
export function useMounted() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}
