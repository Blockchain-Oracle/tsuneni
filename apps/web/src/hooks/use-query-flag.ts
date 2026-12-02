"use client";
// A dialog opened by a URL flag (`?open=1`, `?move=1`): the URL is the state, so a link from anywhere opens it, a
// reload keeps it, and closing it clears the flag. It updates the URL with the History API, which the App Router
// syncs into useSearchParams: a same-page change of query never races the dialog that triggered it.
import { usePathname, useSearchParams } from "next/navigation";

export function useQueryFlag(name: string): [boolean, (on: boolean) => void] {
  const params = useSearchParams();
  const pathname = usePathname();
  const on = params.get(name) === "1";
  const set = (next: boolean) => {
    const q = new URLSearchParams(window.location.search);
    if (next) q.set(name, "1");
    else q.delete(name);
    const s = q.toString();
    window.history.replaceState(null, "", s ? `${pathname}?${s}` : pathname);
  };
  return [on, set];
}

/** Go to a query on this page (the proof sheet's `?action=`), as a history entry, from inside a closing dialog. */
export function pushQuery(pathname: string, query: string) {
  window.history.pushState(null, "", `${pathname}?${query}`);
}
