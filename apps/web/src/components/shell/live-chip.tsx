"use client";
// "Live · 1.6 s" beside the network pill: the rules are being watched right now, and the last one acted that long after
// its swap. Its dot is the health of the index and the Watcher (the same word as the logo menu's). Hover (or tap) opens
// the last action in words and numbers, how many there were today, and the ways to every action and to Status. A phone
// keeps the dot and the seconds.

import { useQuery } from "@tanstack/react-query";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { LiveDot } from "@/components/marks/status-chip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { actionLine, shortTime } from "@/features/notifications/inbox";
import { knownPools } from "@/features/pools/pool-stats";
import { useNow } from "@/hooks/use-now";
import { latency } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import { cn } from "@/lib/utils";
import { chainById, MODE_NAME } from "@/modes/testnet";
import { useHealth } from "./company-menu";

export function LiveChip({ className }: { className?: string }) {
  const head = useQuery({ queryKey: ["activity-head"], queryFn: () => indexer.activity({ limit: 1 }), refetchInterval: 15_000, staleTime: 10_000 });
  const health = useHealth();
  const now = useNow();
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const later = (f: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(f, ms);
  };
  const mouse = (e: React.PointerEvent) => e.pointerType === "mouse";

  const a = head.data?.rows[0];
  const stats = head.data?.stats;
  const ms = a?.proof?.latencyMs ? Number(a.proof.latencyMs) : null;
  const took = ms != null ? latency(ms, a?.proof?.precision) : null;
  const l = a ? actionLine(a, a.rule ?? undefined) : null;
  const chain = a ? chainById(a.chainId) : undefined;
  const poolId = (a?.rule?.actionPool ?? a?.rule?.triggerPool)?.toLowerCase();
  const pool = chain && poolId ? knownPools(chain).find((p) => p.id.toLowerCase() === poolId) : undefined;
  // the dot: green while all is live, amber while catching up or low on fuel, red when stopped, grey while checking
  const tone = health.tone;
  const word = health.tone === "down" ? "Stopped" : "Live";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${word} on ${MODE_NAME}${took ? `, the last rule acted ${took} after its swap` : ""}. Details`}
          onPointerEnter={(e) => mouse(e) && later(() => setOpen(true), 150)}
          onPointerLeave={(e) => mouse(e) && later(() => setOpen(false), 150)}
          className={cn(
            "flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-surface3 px-2.5 text-sm whitespace-nowrap text-neutral1 outline-none hover:bg-surface1-hovered focus-visible:outline-1 focus-visible:outline-neutral2 data-[state=open]:bg-surface1-hovered below-1025:px-2",
            className,
          )}
        >
          <LiveDot tone={tone} />
          <span className="below-1025:hidden">{word}</span>
          {took && (
            <span className="num text-neutral2">
              <span className="below-1025:hidden">· </span>
              {took}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={10}
        collisionPadding={12}
        className="w-80 gap-3 p-4"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onPointerEnter={(e) => mouse(e) && later(() => setOpen(true), 0)}
        onPointerLeave={(e) => mouse(e) && later(() => setOpen(false), 150)}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-sm font-[535]">
            <LiveDot tone={tone} />
            {word} on {MODE_NAME}
          </span>
          <span className="text-xs text-neutral2">{health.text}</span>
        </div>

        {a && l ? (
          <div className="flex flex-col gap-2 border-t border-surface3 pt-3">
            <span className="text-xs text-neutral2">Last action{a.callbackTimeMs && now ? ` · ${shortTime(Number(a.callbackTimeMs), now)}${shortTime(Number(a.callbackTimeMs), now) === "now" ? "" : " ago"}` : ""}</span>
            <span className="flex items-start gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface2">
                <RuleGlyph kind={l.glyph} size={20} weight={1.9} />
              </span>
              <span className="min-w-0 text-sm leading-5">
                <span className={cn("font-[535]", l.tone)}>{l.verb}</span> <span className="text-neutral1">{pool?.label ?? l.rule}</span>
                <span className="block text-neutral2">{l.caption}</span>
              </span>
            </span>
            {took && (
              <p className="text-sm text-neutral1">
                <span className="num font-[535] text-success">{took}</span> from the swap to the callback
              </p>
            )}
          </div>
        ) : (
          <p className="border-t border-surface3 pt-3 text-sm text-neutral2">
            {head.isPending
              ? "Reading the latest action…"
              : head.isError
                ? "The index isn't answering right now."
                : stats?.rulesWatching
                  ? `No rule has acted on ${MODE_NAME} yet. ${stats.rulesWatching} ${stats.rulesWatching === 1 ? "rule is" : "rules are"} watching.`
                  : `No rule has acted on ${MODE_NAME} yet.`}
          </p>
        )}

        {stats && (
          <dl className="num grid grid-cols-3 gap-2 border-t border-surface3 pt-3 text-center">
            <div>
              <dt className="text-xs text-neutral2">Today</dt>
              <dd className="text-sm">{stats.actionsToday.toLocaleString("en-US")}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral2">Median, all</dt>
              <dd className="text-sm">{stats.medianMs != null ? latency(stats.medianMs, "ms") : "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral2">Watching</dt>
              <dd className="text-sm">{stats.rulesWatching.toLocaleString("en-US")}</dd>
            </div>
          </dl>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-surface3 pt-3 text-sm">
          <Link href="/explore/activity" onClick={() => setOpen(false)} className="inline-flex items-center gap-1 text-accent1-ink hover:underline">
            See every action <ArrowRightIcon className="size-3.5" />
          </Link>
          <Link href="/status" onClick={() => setOpen(false)} className="text-neutral2 hover:text-neutral1">
            Status
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
