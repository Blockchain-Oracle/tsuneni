"use client";
// Pages for every long list (transactions, positions, activity): a fixed number of rows, so a list never runs the
// page on, with "1–10 of 50+" and ‹ › under it, as an exchange's order history pages. A list that loads from the
// index in chunks (useInfiniteQuery) passes `more`: the next chunk loads when you reach the last page you have.
// New rows still arrive at the top of page 1 as the list refetches.

import { ChevronLeftIcon, ChevronRightIcon, LoaderCircleIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** `next` should be stable (pass useInfiniteQuery's fetchNextPage itself). */
type More = { has: boolean; loading: boolean; next: () => unknown };

/** One page of `rows`. `resetOn` (a filter, a search) sends the list back to page 1 when it changes. */
export function usePaged<T>(rows: T[], size: number, opts: { more?: More; resetOn?: string } = {}) {
  const key = opts.resetOn ?? "";
  const [state, setState] = useState({ key, page: 0 });
  const pages = Math.max(1, Math.ceil(rows.length / size));
  // a page past what's loaded waits on its chunk: until it lands, the last loaded page stays on screen
  const page = Math.min(state.key === key ? state.page : 0, pages - 1);
  const more = opts.more;
  const onLast = page >= pages - 1;
  // fetch ahead: reaching the last loaded page asks for the next chunk, so ‹ › rarely waits
  const want = !!more?.has && !more.loading && page >= pages - 2;
  const fetchNext = more?.next;
  useEffect(() => {
    if (want) fetchNext?.();
  }, [want, fetchNext]);
  return {
    rows: rows.slice(page * size, page * size + size),
    page,
    pages,
    from: rows.length ? page * size + 1 : 0,
    to: Math.min(rows.length, page * size + size),
    total: rows.length,
    hasMore: !!more?.has,
    loading: onLast && !!more?.loading && state.page > page,
    canPrev: page > 0,
    canNext: !onLast || !!more?.has,
    prev: () => setState({ key, page: Math.max(0, page - 1) }),
    next: () => setState({ key, page: page + 1 }),
    first: () => setState({ key, page: 0 }),
  };
}

export type Paged = ReturnType<typeof usePaged>;

/** "1–10 of 50+" and the two arrows. Hidden while everything fits on one page. */
export function Pager({ p, className, noun }: { p: Paged; className?: string; noun?: string }) {
  if (p.pages <= 1 && !p.hasMore) return null;
  return (
    <nav aria-label="Pages" className={cn("flex items-center justify-end gap-3 text-sm text-neutral2", className)}>
      <span className="num" aria-live="polite">
        {p.from}–{p.to} of {p.total}
        {p.hasMore ? "+" : ""}
        {noun ? ` ${noun}` : ""}
      </span>
      <span className="flex items-center gap-1">
        <PageButton label="Previous page" disabled={!p.canPrev} onClick={p.prev}>
          <ChevronLeftIcon className="size-4" />
        </PageButton>
        <PageButton label="Next page" disabled={!p.canNext || p.loading} onClick={p.next}>
          {p.loading ? <LoaderCircleIcon className="size-4 animate-spin" /> : <ChevronRightIcon className="size-4" />}
        </PageButton>
      </span>
    </nav>
  );
}

function PageButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-8 items-center justify-center rounded-full border border-surface3 text-neutral1 outline-none hover:bg-surface2 focus-visible:outline-1 focus-visible:outline-neutral2 disabled:border-transparent disabled:text-neutral3 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}
