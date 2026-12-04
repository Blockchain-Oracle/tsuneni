"use client";
// What will happen, one line per outcome, in numbers: "If ETH falls to 4,100 · you get ≈ 2,050 USDC". A ticket's
// last read before its button; Both shows one line for each side.
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";
import { InfoTip } from "@/components/marks/info-tip";
import { cn } from "@/lib/utils";

export type OutcomeLine = { when: string; then: string; tone?: "up" | "down" };

export function Outcome({ lines, note }: { lines: OutcomeLine[]; note?: string }) {
  if (!lines.length) return null;
  return (
    <div className="flex flex-col gap-1.5 px-1 text-sm" aria-label="What will happen">
      {lines.map((l) => (
        <div key={l.when} className="flex items-baseline justify-between gap-4">
          <span className="text-neutral2">{l.when}</span>
          <span className={cn("num text-right", l.tone === "up" ? "text-success" : l.tone === "down" ? "text-critical" : "text-neutral1")}>{l.then}</span>
        </div>
      ))}
      {note && <p className="text-xs text-neutral2">{note}</p>}
    </div>
  );
}

export type DetailRow = { label: string; value: React.ReactNode; tip?: string };

/** The fine print, folded: fills, the gas budget, the network fee, Permit2, how long it lasts. Open shows rows. */
export function Details({ rows, summary, children, defaultOpen = false }: { rows: DetailRow[]; summary?: React.ReactNode; children?: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="flex flex-col px-1 text-sm">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center justify-between gap-3 py-1 text-neutral2 outline-none hover:text-neutral1 focus-visible:text-neutral1"
      >
        <span>{summary ?? "Details"}</span>
        <ChevronDownIcon className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <dl className="mt-2 flex flex-col gap-2">
          {rows.map((r) => (
            <div key={r.label} className="flex items-baseline justify-between gap-4">
              <dt className="flex shrink-0 items-center gap-1 text-neutral2">
                {r.label}
                {r.tip && <InfoTip label={r.label}>{r.tip}</InfoTip>}
              </dt>
              <dd className="num text-right text-neutral1">{r.value}</dd>
            </div>
          ))}
          {children}
        </dl>
      )}
    </div>
  );
}
