"use client";
// After a new deployment, an open tab can ask for code the new build no longer has (a missing chunk). The error pages
// reload once for it instead of showing a failure.
import { useEffect } from "react";

const CHUNK = /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i;

export function isStaleBuild(error: Error) {
  return CHUNK.test(`${error.name} ${error.message}`);
}

/** Reload once for a stale build (a flag in this tab stops a loop if the reload doesn't help). */
export function useReloadOnStaleBuild(error: Error) {
  useEffect(() => {
    if (!isStaleBuild(error)) return;
    const key = "tsuneni.reloaded-for-build";
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    window.location.reload();
  }, [error]);
}

