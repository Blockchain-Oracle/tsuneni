"use client";
// A page that broke (S09 500): in the product's look, inside the shell, with the way on. After a new deployment, an
// open tab can ask for code the new build no longer has (a missing chunk): that reloads itself, once.

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { isStaleBuild, useReloadOnStaleBuild } from "@/lib/stale-build";

export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useReloadOnStaleBuild(error);
  const stale = isStaleBuild(error);
  return (
    <Empty className="py-24">
      <EmptyHeader>
        <span className="label-micro num">{stale ? "New version" : "Error"}</span>
        <EmptyTitle className="text-xl">{stale ? "Tsuneni was just updated" : "This page broke"}</EmptyTitle>
        <EmptyDescription>
          {stale
            ? "Reloading to the new version…"
            : "Nothing on-chain changed: your positions and rules are where they were, and the Watcher keeps running. Try the page again."}
          {error.digest && <span className="mt-1 block font-mono text-xs text-ink-3">{error.digest}</span>}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row justify-center gap-2">
        <Button onClick={() => (stale ? window.location.reload() : reset())}>Try again</Button>
        <Button variant="ghost" asChild>
          <Link href="/status">Status</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}
