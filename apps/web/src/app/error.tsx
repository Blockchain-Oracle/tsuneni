"use client";
// A page that broke (S09 500): the loop's picture with only its page leg failed, inside the shell, with the way on. After
// a new deployment, an open tab can ask for code the new build no longer has (a missing chunk): that reloads itself,
// once, and the loop runs while it does.

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { OffRange } from "@/features/errors/off-range";
import { isStaleBuild, useReloadOnStaleBuild } from "@/lib/stale-build";

export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useReloadOnStaleBuild(error);
  const stale = isStaleBuild(error);
  return (
    <OffRange
      broke={!stale}
      label={stale ? "New version" : `Error${error.digest ? ` · ${error.digest}` : ""}`}
      title={stale ? "Tsuneni was just updated" : "This page broke"}
      line={stale ? "Reloading to the new version…" : "Only the page. Your positions, rules and the Watcher are untouched."}
      actions={
        <>
          <Button onClick={() => (stale ? window.location.reload() : reset())}>{stale ? "Reload now" : "Try again"}</Button>
          <Button variant="ghost" asChild>
            <Link href="/status">Status</Link>
          </Button>
        </>
      }
    />
  );
}
