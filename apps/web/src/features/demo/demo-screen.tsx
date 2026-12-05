"use client";
// /demo, the address judges are given for the video. The film first, on a stage with its chapters (the narrated film from
// YouTube's no-cookie player once it's up, else the captioned walk-through from real screens of this app); a moment can
// be shared as /demo?t=<seconds>. Under it, the live numbers, the latest rules that acted with their three transactions
// (the proof the film shows, newest first, each opening its proof sheet), then how to do it yourself and every other way in.

import { useQuery } from "@tanstack/react-query";
import { ArrowRightIcon, ArrowUpRightIcon, BookOpenIcon, CheckIcon, FlaskConicalIcon, LinkIcon, MessageSquareTextIcon, PlayIcon, PresentationIcon, WalletIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { GithubMark, TelegramMark } from "@/components/marks/brand-marks";
import { DotParts } from "@/components/marks/dot-parts";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { legNames } from "@/components/marks/stopwatch";
import { ChainBadge } from "@/components/marks/token-pair";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAsk } from "@/features/agent/ask-context";
import { actionLine, shortTime } from "@/features/notifications/inbox";
import { knownPools } from "@/features/pools/pool-stats";
import { REPO } from "@/features/tour/tour";
import { useWayIn } from "@/features/try/way-in";
import { usePageMedia } from "@/hooks/use-media";
import { useNow } from "@/hooks/use-now";
import { keepUnits, latency } from "@/lib/format";
import type { ActivityPage, ActivityRow, LatencyData } from "@/lib/indexer";
import { cn } from "@/lib/utils";
import { ModeLink } from "@/modes/mode-link";
import { anyChainById, DOCS_URL, IS_TESTNET, OTHER_MODE_URL, testnet, testnetConfig } from "@/modes/testnet";
import { type Chapter, clock, embedUrl, FILM, seconds, WALKTHROUGH, watchUrl } from "./film";

export function DemoScreen({ youtube }: { youtube: string | null }) {
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col pb-10">
      <Hero />
      <Stage youtube={youtube} />
      <Pitch className="mt-8 lg:hidden" />
      <Numbers />
      <Proof />
      <YourTurn />
      <WaysIn />
    </div>
  );
}

/* ── The head ──────────────────────────────────────────────────────────────────────────────────────────────────── */

// under 1024 px the video comes straight after the headline, and the words and buttons follow it: on a phone the film
// is on the first screen
function Hero() {
  return (
    <header className="grid grid-cols-[minmax(0,1fr)] gap-6 pt-2 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-16 lg:pt-4">
      <div>
        <p className="label-micro flex flex-wrap items-center gap-x-2 gap-y-1">
          <Image src="/logos/reactive-mark.svg" alt="" width={12} height={12} className="size-3" />
          Reactive Omni Buildathon
          <span aria-hidden>·</span>
          Every Second Counts
        </p>
        <h1 className="display mt-4 text-[34px] md:mt-5 md:text-[52px]">
          Watch a rule act in about <span className="whitespace-nowrap">a second.</span>
        </h1>
      </div>
      <Pitch className="max-lg:hidden lg:pb-1.5" />
    </header>
  );
}

function Pitch({ className }: { className?: string }) {
  const wayIn = useWayIn();
  return (
    <div className={className}>
      <p className="max-w-[44ch] text-base text-pretty text-ink-2 md:text-lg">
        Your rule on a Uniswap position acts about a second after the swap that crosses it. No bot, and the position never leaves your wallet.
      </p>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-center">
        {IS_TESTNET ? (
          <Button variant="signal" size="xl" className="col-span-2" onClick={() => wayIn.open()}>
            <FlaskConicalIcon data-icon="inline-start" /> Try it on Testnet
          </Button>
        ) : (
          <Button variant="signal" size="xl" className="col-span-2" asChild>
            <ModeLink to="testnet" href="/demo">
              <FlaskConicalIcon data-icon="inline-start" /> Try it on Testnet
            </ModeLink>
          </Button>
        )}
        <Button variant="outline" size="xl" asChild>
          <a href={DOCS_URL}>
            <BookOpenIcon data-icon="inline-start" /> Docs
          </a>
        </Button>
        <Button variant="outline" size="xl" asChild>
          <a href={REPO} target="_blank" rel="noreferrer">
            <GithubMark size={16} /> Code
          </a>
        </Button>
      </div>
    </div>
  );
}

/* ── The film ──────────────────────────────────────────────────────────────────────────────────────────────────── */

/** A shared moment (`?t=78`) is honoured only as whole seconds inside the film. */
function askedMoment(end: number | null): number | null {
  const raw = new URLSearchParams(window.location.search).get("t");
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return end === null || n < end ? n : null;
}

function Stage({ youtube }: { youtube: string | null }) {
  const film = !!youtube;
  const chapters: Chapter[] = film ? FILM.chapters : [...WALKTHROUGH.chapters];
  const length = film ? FILM.length : WALKTHROUGH.length;
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  // the film's start (a chapter or a shared moment re-mounts the player there); the walk-through seeks in place
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  // the walk-through's big Play stays over the poster until the first play
  const [started, setStarted] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const t = askedMoment(seconds(length));
    if (t === null) return;
    // the player, not React's state: a shared moment re-points the film's frame, or seeks the walk-through
    if (film && youtube && frame.current) frame.current.src = embedUrl(youtube, t);
    else if (video.current) video.current.currentTime = t;
    document.getElementById("watch")?.scrollIntoView({ block: "start" });
  }, [film, length, youtube]);

  const play = () => void video.current?.play().catch(() => {});
  const go = (at: number) => {
    setNow(at);
    if (film) setStart(at);
    else if (video.current) {
      video.current.currentTime = at;
      play();
    }
  };
  // the last chapter that has started
  const playing = chapters.reduce<Chapter | undefined>((on, c) => (c.at <= now ? c : on), undefined);

  const share = async () => {
    const at = Math.floor(film ? (start ?? 0) : (video.current?.currentTime ?? 0));
    const url = `${window.location.origin}/demo${at > 0 ? `?t=${at}` : ""}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      window.prompt("Copy this link", url);
    }
  };
  const at = Math.floor(film ? (start ?? 0) : now);

  return (
    <section id="watch" aria-label="Demo video" className="mt-6 scroll-mt-24 md:mt-10">
      {/* a screen, dark in both themes. From 1024 px its width follows the window's height, so on a laptop the player's
          controls and the caption under it are on the first screen (the hero above is about 300 px) */}
      <div className="dark mx-auto w-full rounded-[28px] border border-surface3 bg-surface2 p-2 text-neutral1 sm:p-3 lg:max-w-[max(760px,calc((100dvh_-_372px)_*_16_/_9_+_334px))]">
        <div className={cn("grid gap-3", chapters.length > 0 && "lg:grid-cols-[minmax(0,1fr)_296px]")}>
          <div className="relative aspect-video min-w-0 overflow-hidden rounded-[20px] bg-black">
            {film ? (
              <iframe
                ref={frame}
                key={start ?? "top"}
                className="size-full"
                src={embedUrl(youtube, start)}
                title={FILM.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            ) : (
              <>
                <video
                  ref={video}
                  className="size-full"
                  controls={started}
                  playsInline
                  muted
                  preload="metadata"
                  poster={WALKTHROUGH.poster}
                  onPlay={() => setStarted(true)}
                  onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
                  aria-label="Captioned walk-through of Tsuneni"
                >
                  <source src={WALKTHROUGH.src} type="video/mp4" />
                </video>
                {!started && (
                  <button
                    type="button"
                    onClick={play}
                    aria-label={`Play the walk-through, ${length}`}
                    className="group absolute inset-0 flex items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-accent1 focus-visible:ring-inset"
                  >
                    <span className="inline-flex items-center gap-2.5 rounded-full bg-accent1-fill px-5 py-3 text-base font-medium text-white shadow-[0_12px_40px_-8px_rgb(0_0_0/0.6)] transition-transform group-hover:scale-[1.04] group-active:scale-[0.98] sm:px-7 sm:py-4 sm:text-lg">
                      <PlayIcon className="size-5 fill-current" aria-hidden />
                      Play <span className="font-normal text-white/80 num">{length}</span>
                    </span>
                  </button>
                )}
              </>
            )}
          </div>
          {chapters.length > 0 && <Chapters chapters={chapters} length={length} playing={playing} onGo={go} />}
        </div>
      </div>
      <div className="mx-auto mt-3 flex w-full flex-col gap-2 px-1 sm:flex-row sm:items-center sm:justify-between sm:gap-6 lg:max-w-[max(760px,calc((100dvh_-_372px)_*_16_/_9_+_334px))]">
        <p className="flex min-w-0 items-baseline gap-2 text-sm text-ink-2">
          <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", film ? "bg-accent2 text-accent1-ink" : "bg-surface3 text-neutral1")}>{film ? "Demo" : "Walk-through"}</span>
          <span className="text-pretty">{film ? FILM.blurb : WALKTHROUGH.blurb}</span>
        </p>
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <button type="button" onClick={share} className="inline-flex min-h-9 items-center gap-1.5 text-ink-2 hover:text-neutral1">
            {copied ? <CheckIcon className="size-4 text-success" aria-hidden /> : <LinkIcon className="size-4" aria-hidden />}
            {copied ? "Link copied" : at > 0 ? `Copy link at ${clock(at)}` : "Copy link"}
          </button>
          {film && (
            <a href={watchUrl(youtube, start)} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 font-medium hover:text-ink-2">
              On YouTube <ArrowUpRightIcon className="size-4" aria-hidden />
            </a>
          )}
          {film && FILM.x && (
            <a href={FILM.x} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 font-medium hover:text-ink-2">
              On X <ArrowUpRightIcon className="size-4" aria-hidden />
            </a>
          )}
        </div>
      </div>
    </section>
  );
}

/** Beside the player from 1024 px (as tall as it, scrolling inside, a fade at the foot while there's more); under it,
 *  a row of moments to swipe. The chapter playing keeps itself in view as the film runs. */
function Chapters({ chapters, length, playing, onGo }: { chapters: Chapter[]; length: string; playing: Chapter | undefined; onGo: (at: number) => void }) {
  const list = useRef<HTMLOListElement>(null);
  const [atEnd, setAtEnd] = useState(false);
  useEffect(() => {
    const ol = list.current;
    const li = ol?.querySelector<HTMLElement>("[aria-current=true]")?.parentElement;
    if (!ol || !li) return;
    // only the list scrolls, never the page
    if (ol.scrollHeight > ol.clientHeight + 1) {
      if (li.offsetTop < ol.scrollTop || li.offsetTop + li.offsetHeight > ol.scrollTop + ol.clientHeight) ol.scrollTo({ top: li.offsetTop - ol.clientHeight / 3, behavior: "smooth" });
    } else if (ol.scrollWidth > ol.clientWidth + 1) {
      if (li.offsetLeft < ol.scrollLeft || li.offsetLeft + li.offsetWidth > ol.scrollLeft + ol.clientWidth) ol.scrollTo({ left: li.offsetLeft - 8, behavior: "smooth" });
    }
  }, [playing?.at]);
  return (
    <nav aria-label="Chapters" className="flex min-w-0 flex-col lg:relative">
      <div className="flex min-h-0 flex-col lg:absolute lg:inset-0">
        <p className="label-micro flex items-center justify-between px-3 pt-1.5 pb-1.5 max-lg:px-1">
          <span>Chapters</span>
          {length && <span className="num">{length}</span>}
        </p>
        <div className="relative flex min-h-0 flex-1 flex-col">
          <ol
            ref={list}
            onScroll={(e) => {
              const el = e.currentTarget;
              setAtEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 4);
            }}
            className="relative flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] max-lg:px-1 lg:min-h-0 lg:flex-1 lg:flex-col lg:gap-0 lg:overflow-y-auto lg:pb-6 [&::-webkit-scrollbar]:hidden"
          >
            {chapters.map((c) => {
              const on = c === playing;
              return (
                <li key={c.at} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => onGo(c.at)}
                    aria-current={on ? "true" : undefined}
                    className={cn(
                      "flex w-full items-baseline gap-3 rounded-[14px] px-3 py-1.5 text-left text-sm leading-5 transition-colors outline-none focus-visible:outline-1 focus-visible:outline-neutral2",
                      "max-lg:rounded-full max-lg:border max-lg:border-surface3 max-lg:py-2 max-lg:whitespace-nowrap",
                      on ? "bg-surface3 text-neutral1 max-lg:border-transparent" : "text-ink-2 hover:bg-surface1-hovered hover:text-neutral1",
                    )}
                  >
                    <span className={cn("w-9 shrink-0 font-code text-xs num max-lg:w-auto", on ? "font-medium text-neutral1" : "text-neutral2")}>{clock(c.at)}</span>
                    <span>{c.title}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          {/* more below: the list scrolls (its bar is hidden), so its foot fades until the end */}
          <span aria-hidden className={cn("pointer-events-none absolute inset-x-0 bottom-0 hidden h-12 rounded-b-[14px] bg-gradient-to-t from-surface2 to-transparent transition-opacity lg:block", atEnd && "opacity-0")} />
        </div>
      </div>
    </nav>
  );
}

/* ── The numbers ───────────────────────────────────────────────────────────────────────────────────────────────── */

const LATEST = 6;

/** The film's loop is Testnet's, so both apps read Testnet's index here (Mainnet's own actions are on its Explore). */
async function latestOnTestnet(): Promise<ActivityPage> {
  const res = await fetch(`${testnetConfig.indexer}/activity?limit=${LATEST}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`indexer ${res.status}`);
  return res.json() as Promise<ActivityPage>;
}

function useLatest() {
  return useQuery({ queryKey: ["demo-activity", LATEST], queryFn: latestOnTestnet, refetchInterval: 15_000 });
}

/** Testnet's timed paths (the same figures as the landing and the film): Base Sepolia's own swaps, where blocks stamp
 *  milliseconds, lead. */
async function latencyOnTestnet(): Promise<LatencyData> {
  const res = await fetch(`${testnetConfig.indexer}/latency`, { cache: "no-store" });
  if (!res.ok) throw new Error(`indexer ${res.status}`);
  return res.json() as Promise<LatencyData>;
}

function Numbers() {
  const q = useLatest();
  const lq = useQuery({ queryKey: ["demo-latency"], queryFn: latencyOnTestnet, refetchInterval: 60_000 });
  const s = q.data?.stats;
  const b = testnetConfig.chains.base.id;
  const swaps = lq.data?.indexed.filter((r) => r.pair.includes("swap")) ?? [];
  const base = swaps.find((r) => r.pair.startsWith(`${b}->${b}`));
  const cross = swaps.filter((r) => r.pair.split(" ")[0]!.split("->")[0] !== r.pair.split(" ")[0]!.split("->")[1]);
  const crossLoops = cross.reduce((n, r) => n + r.samples, 0);
  const allLoops = swaps.reduce((n, r) => n + r.samples, 0);
  const sec = (ms: number | null | undefined) => (ms != null ? latency(ms, "ms") : "—");
  const n = (v: number | undefined) => (v != null ? v.toLocaleString("en-US") : "—");
  // these figures are Testnet's: on Mainnet they open the proof on record rather than Mainnet's own pages
  const timing = IS_TESTNET ? "/status" : `${DOCS_URL}/docs/build/proof`;
  const actions = IS_TESTNET ? "/explore/activity" : `${DOCS_URL}/docs/build/proof`;
  const cell = (label: string, value: ReactNode, note: ReactNode, href: string, pending: boolean, down: boolean) => (
    <Link href={href} className="group flex flex-col gap-3 bg-card p-5 hover:bg-muted/40 md:px-6">
      <span className="label-micro flex items-center justify-between gap-2">
        {label} <ArrowUpRightIcon className="size-3 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </span>
      <span className="num-display text-[26px] leading-none md:text-[30px]">{pending ? <Skeleton className="h-8 w-20" /> : value}</span>
      <span className="-mt-1 min-h-4 text-xs text-ink-3">{pending ? null : down ? "the index isn't answering" : note}</span>
    </Link>
  );
  const lDown = lq.isError && !lq.data;
  const aDown = q.isError && !q.data;
  return (
    <section aria-label="Measured on Testnet" className="mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-4">
      {cell("Median loop", sec(base?.medianMs), "swap to action on Base Sepolia", timing, lq.isPending, lDown)}
      {cell("9 in 10 within", sec(base?.p90Ms), base ? `over ${n(base.samples)} timed loops` : "", timing, lq.isPending, lDown)}
      {cell("Loops timed", n(lq.data ? allLoops : undefined), crossLoops ? `on Base and Unichain, ${n(crossLoops)} across them` : "on Base and Unichain", timing, lq.isPending, lDown)}
      {cell("Actions on record", n(s?.actionsTotal), s ? `${n(s.rulesWatching)} rules watching now` : "", actions, q.isPending, aDown)}
    </section>
  );
}

/* ── The proof ─────────────────────────────────────────────────────────────────────────────────────────────────── */

/** A section's head: a small label, a title, at most one line, and where the rest is. */
function Head({ label, title, line, more }: { label: ReactNode; title: ReactNode; line?: ReactNode; more?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-[62ch]">
        <p className="label-micro flex items-center gap-2">{label}</p>
        <h2 className="display mt-3 text-[26px] md:text-[32px]">{title}</h2>
        {line && <p className="mt-3 text-pretty text-ink-2">{line}</p>}
      </div>
      {more}
    </div>
  );
}

function poolOf(a: ActivityRow) {
  const chain = anyChainById(a.chainId);
  const id = (a.rule?.actionPool ?? a.rule?.triggerPool)?.toLowerCase();
  return chain && id ? knownPools(chain).find((p) => p.id.toLowerCase() === id) : undefined;
}

/** The proof sheet, then the loop's three transactions, each on its own explorer. */
function Legs({ a }: { a: ActivityRow }) {
  const first = legNames(a.proof?.originKind)[0]!;
  const legs: [string, string | null][] = [
    [first[0]!.toUpperCase() + first.slice(1), a.links.origin],
    ["Reaction", a.links.reactive],
    ["Callback", a.links.callback],
  ];
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm whitespace-nowrap md:justify-end">
      <ProofLink id={a.id}>
        Proof <ArrowRightIcon className="size-3.5" aria-hidden />
      </ProofLink>
      {legs.map(([name, href]) =>
        href ? (
          <a key={name} href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-ink-2 hover:text-neutral1" aria-label={`${name} transaction on its explorer`}>
            {name}
            <ArrowUpRightIcon className="size-3.5" aria-hidden />
          </a>
        ) : (
          <span key={name} className="text-neutral3" title="Not indexed yet">
            {name}
          </span>
        ),
      )}
    </span>
  );
}

/** "#34652 → #34653" stays one piece when a line wraps. */
const nowrapArrows = (s: string) => s.replace(/ → /g, "\u00a0→\u00a0");

/** An action's proof sheet: here on Testnet; on Mainnet, in Testnet, where the action is. */
function ProofLink({ id, children }: { id: string; children: ReactNode }) {
  const cls = "inline-flex items-center gap-0.5 font-medium text-accent1-ink hover:underline";
  return IS_TESTNET ? (
    <Link href={`/demo?action=${id}`} scroll={false} className={cls}>
      {children}
    </Link>
  ) : (
    <ModeLink to="testnet" href={`/demo?action=${id}`} className={cls}>
      {children}
    </ModeLink>
  );
}

function Proof() {
  const q = useLatest();
  const now = useNow();
  const rows = q.data?.rows ?? [];
  const wide = usePageMedia("(min-width: 768px)");
  const age = (a: ActivityRow) => (now && a.callbackTimeMs ? shortTime(Number(a.callbackTimeMs), now) : "");
  const newest = rows[0]?.callbackTimeMs ? Number(rows[0].callbackTimeMs) : 0;
  // the dot pulses only while the newest action is under 10 minutes old
  const fresh = !!now && newest > 0 && now - newest < 10 * 60_000;
  return (
    <section aria-labelledby="proof-title" className="mt-16 flex flex-col gap-8 md:mt-24">
      <Head
        label={
          <>
            <span className="relative flex size-2">
              {fresh && <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:hidden" />}
              <span className={cn("relative inline-flex size-2 rounded-full", fresh ? "bg-success" : "bg-neutral3")} />
            </span>
            {fresh ? "Live on Testnet" : "Latest on Testnet"}
          </>
        }
        title={<span id="proof-title">Don&apos;t trust the video. Open the proof.</span>}
        line="The latest rules that acted, each with its swap, Reactive's reaction and the callback on their own explorers."
        more={
          IS_TESTNET ? (
            <Link href="/explore/activity" className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-signal-ink">
              Every action <ArrowRightIcon className="size-3.5" />
            </Link>
          ) : (
            <ModeLink to="testnet" href="/explore/activity" className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-signal-ink">
              Every action on Testnet <ArrowRightIcon className="size-3.5" />
            </ModeLink>
          )
        }
      />
      <div className="overflow-hidden rounded-[20px] border border-surface3">
        {q.isPending ? (
          Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-center gap-4 border-t border-surface3 px-5 py-4 first:border-t-0">
              <Skeleton className="size-9 rounded-full" />
              <span className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-56" />
                <Skeleton className="h-3 w-40" />
              </span>
              <Skeleton className="h-4 w-40 max-md:hidden" />
            </div>
          ))
        ) : q.isError && !q.data ? (
          <div className="flex flex-col items-start gap-3 px-5 py-8 text-ink-2">
            The index isn&apos;t answering, so the latest actions can&apos;t be read right now.
            <Button variant="outline" size="sm" onClick={() => q.refetch()}>
              Try again
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <div className="px-5 py-8 text-ink-2">No rule has acted yet. The first action shows here about a second after its swap.</div>
        ) : (
          rows.map((a) => {
            const chain = anyChainById(a.chainId);
            const l = actionLine(a, a.rule ?? undefined);
            const pool = poolOf(a);
            const ms = a.proof?.latencyMs ? Number(a.proof.latencyMs) : null;
            return (
              <div
                key={a.id}
                className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-t border-surface3 px-4 py-4 first:border-t-0 sm:px-5 md:grid-cols-[2.25rem_minmax(0,1fr)_5rem_minmax(15rem,auto)_5rem]"
              >
                <span className="relative flex size-9 items-center justify-center rounded-full bg-surface2">
                  <RuleGlyph kind={l.glyph} size={22} weight={1.9} />
                  {chain && <ChainBadge chain={chain} size={36} />}
                </span>
                <span className="min-w-0">
                  {/* parts wrap whole, and no line starts or ends on a dot */}
                  <DotParts
                    className="items-baseline leading-5"
                    parts={[l.verb, nowrapArrows(keepUnits(l.caption))].filter(Boolean)}
                    render={(p) => (p === l.verb ? <span className={l.tone}>{p}</span> : <span className="text-sm text-ink-2">{p}</span>)}
                  />
                  <DotParts className="mt-0.5 text-sm leading-5 text-ink-2" parts={[l.rule, pool?.label, wide ? chain?.name : undefined].filter((x): x is string => !!x)} />
                </span>
                <span className="flex flex-col items-end gap-0.5">
                  <span className={cn("num", ms != null ? "text-success" : "text-neutral3")} title="From the swap that set the rule off to its action landing">
                    {ms != null ? latency(ms, a.proof?.precision) : "—"}
                  </span>
                  <span className="text-xs text-ink-3 num md:hidden">{age(a)}</span>
                </span>
                {/* a phone's row is too narrow beside the icon for the four links (290 px): they take the card's width */}
                <span className="col-span-3 col-start-1 md:col-span-1 md:col-start-auto">
                  <Legs a={a} />
                </span>
                <span className="hidden text-right text-sm text-ink-3 num md:block" title={a.callbackTimeMs ? new Date(Number(a.callbackTimeMs)).toLocaleString() : undefined}>
                  {age(a)}
                </span>
              </div>
            );
          })
        )}
      </div>
      <p className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <a href={`${DOCS_URL}/docs/build/proof`} className="inline-flex min-h-9 items-center gap-1 font-medium hover:text-ink-2">
          Every loop on record, with its hashes <ArrowUpRightIcon className="size-4" aria-hidden />
        </a>
        <Link href="/status" className="inline-flex min-h-9 items-center gap-1 font-medium hover:text-ink-2">
          How fast, against a polling bot <ArrowRightIcon className="size-4" aria-hidden />
        </Link>
      </p>
    </section>
  );
}

/* ── Your turn ─────────────────────────────────────────────────────────────────────────────────────────────────── */

const STEPS = [
  ["Get a test wallet", "Made in your browser, funded on both test chains."],
  ["Open a position with rules", "WETH/USDC with Follow the price and Close if it falls."],
  ["Move the price", "Push the pool past your range, from our reserve."],
  ["See the proof", "The swap, Reactive's reaction and the callback."],
] as const;

function YourTurn() {
  const wayIn = useWayIn();
  return (
    <section aria-labelledby="turn-title" className="mt-16 flex flex-col gap-8 md:mt-24">
      <Head
        label="Your turn"
        title={<span id="turn-title">{IS_TESTNET ? "Do it yourself in four steps." : "Try it on Testnet first."}</span>}
        line={IS_TESTNET ? "Everything the video shows is live now on Testnet, with test funds and test prices." : "The video's steps run on Testnet, with test funds. Mainnet is a live beta: unaudited, so use small amounts."}
      />
      {IS_TESTNET && (
        <ol className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="flex gap-4 bg-card p-4 sm:flex-col sm:gap-3 sm:p-5 md:p-6">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent2 text-sm font-medium text-accent1-ink num">{i + 1}</span>
              <span className="flex flex-col gap-1 sm:gap-3">
                <span className="font-medium">{title}</span>
                <span className="text-sm text-pretty text-ink-2">{text}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        {IS_TESTNET ? (
          <>
            <Button variant="signal" size="xl" onClick={() => wayIn.open()}>
              <FlaskConicalIcon data-icon="inline-start" /> Try it on Testnet
            </Button>
            <Button variant="outline" size="xl" asChild>
              <Link href={`/portfolio/${testnet.demoWallet}`}>
                Watch the demo wallet <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Button>
          </>
        ) : (
          <>
            <Button variant="signal" size="xl" asChild>
              <ModeLink to="testnet" href="/demo">
                <FlaskConicalIcon data-icon="inline-start" /> Try it on Testnet
              </ModeLink>
            </Button>
            <Button variant="outline" size="xl" onClick={wayIn.connectOwn}>
              <WalletIcon data-icon="inline-start" /> Connect your wallet
            </Button>
          </>
        )}
      </div>
    </section>
  );
}

/* ── Every other way in ────────────────────────────────────────────────────────────────────────────────────────── */

function Way({ icon, title, line, href, external, onClick, brand }: { icon: ReactNode; title: string; line: string; href?: string; external?: boolean; onClick?: () => void; brand?: boolean }) {
  const body = (
    <>
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-[12px] [&_svg]:size-5", brand ? "bg-surface3 text-neutral1" : "bg-accent2 text-accent1-ink")}>{icon}</span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex items-center gap-1 font-medium">
          {title}
          {external ? (
            <ArrowUpRightIcon className="size-4 text-neutral3 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
          ) : (
            <ArrowRightIcon className="size-4 text-neutral3 transition-transform group-hover:translate-x-0.5" aria-hidden />
          )}
        </span>
        <span className="text-sm text-pretty text-ink-2">{line}</span>
      </span>
    </>
  );
  const cls = "group flex items-start gap-4 rounded-[20px] border border-surface3 bg-card p-5 text-left transition-colors hover:bg-surface1-hovered";
  if (onClick)
    return (
      <button type="button" onClick={onClick} className={cls}>
        {body}
      </button>
    );
  return external ? (
    <a href={href} target="_blank" rel="noreferrer" className={cls}>
      {body}
    </a>
  ) : (
    <Link href={href!} className={cls}>
      {body}
    </Link>
  );
}

function WaysIn() {
  const ask = useAsk();
  return (
    <section aria-labelledby="ways-title" className="mt-16 flex flex-col gap-8 md:mt-24">
      <Head label="More ways in" title={<span id="ways-title">Set it up the way you like.</span>} />
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        <Way icon={<MessageSquareTextIcon />} title="Ask Tsuneni" line="Say what you want; it plans the rules and tests them." onClick={ask.show} />
        <Way
          icon={
            <span className="flex -space-x-1">
              <Image src="/logos/ai/claude.svg" alt="" width={16} height={16} className="rounded-full bg-surface1" />
              <Image src="/logos/ai/chatgpt.svg" alt="" width={16} height={16} className="rounded-full bg-white p-px" />
            </span>
          }
          title="In Claude or ChatGPT"
          brand
          line="Your positions and rules, from the chat."
          href="/ai"
        />
        <Way icon={<TelegramMark size={20} />} brand title="Telegram alerts" line="A message when one of your rules acts." href="https://t.me/TsuneniBot" external />
        {OTHER_MODE_URL ? (
          IS_TESTNET ? (
            <Way icon={<WalletIcon />} title="Mainnet beta" line="Real funds, unaudited: use small amounts." href={OTHER_MODE_URL} external />
          ) : (
            <Way icon={<FlaskConicalIcon />} title="Testnet" line="Every rule, with a test wallet and test funds." href={`${OTHER_MODE_URL}/demo`} external />
          )
        ) : (
          <Way icon={<PresentationIcon />} title="The pitch" line="Why a second matters, in a few slides." href="/pitch" />
        )}
        <Way icon={<BookOpenIcon />} title="Read the docs" line="How it works, every rule and every proof." href={DOCS_URL} external />
        <Way icon={<GithubMark size={20} />} brand title="Source code" line="Contracts, indexer, app, bot and connector." href={REPO} external />
      </div>
    </section>
  );
}
