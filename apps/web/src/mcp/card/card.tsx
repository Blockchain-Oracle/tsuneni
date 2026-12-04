/**
 * The Tsuneni card: an MCP App (io.modelcontextprotocol/ui) that chat apps draw for Tsuneni's tools. One card, four
 * views, in the app's own look and words (the server writes every sentence; src/mcp/views.ts is the shape), built from
 * the app's own marks (the watch line, the stopwatch, the rule glyphs) and controls:
 * - positions: what needs the person first, a one-line summary, each position's watch line and rules; tap one to open it;
 * - position: price against its range with each rule's trigger on the line, the rules, and the latest actions with their
 *   three transactions (swap → Reactive → callback) and latency; "Set up a rule" drafts one here;
 * - rule: the draft in words, each price with the level the pool will fire at, editable in place (checked again on the
 *   server), then signed in Tsuneni with the person's own wallet (the link opens Add rule filled in), right here with a
 *   browser wallet the card can reach, or as unsigned steps for an agent;
 * - loop (Testnet): Run it now presses the live loop from the person's own browser and follows its three transactions.
 * A Testnet / Mainnet switch asks the other mode's connector through this one (src/mcp/forward.ts).
 *
 * Built by scripts/build-card.mjs into card.js (served from the app's origin) and a small page.
 */
// The card runs in a chat app's sandbox, not in Next: plain <img> for logos served from the app's origin.
/* eslint-disable @next/next/no-img-element */
import { App, applyDocumentTheme } from "@modelcontextprotocol/ext-apps";
import { ArrowLeftIcon, ArrowUpRightIcon, CheckIcon, ChevronRightIcon, CopyIcon, Loader2Icon, PlayIcon, PlusIcon, RefreshCwIcon } from "lucide-react";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { Seal } from "@/components/brand/seal";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { LiveDot, StatusChip, type Tone } from "@/components/marks/status-chip";
import { Stopwatch } from "@/components/marks/stopwatch";
import { WatchLine } from "@/components/marks/watch-line";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ago, price as fmtPrice, quoteValue, shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ActionV, CardData, Hash, LoopData, LoopRowV, Mode, PositionData, PositionV, PositionsData, RuleData, RuleKind } from "@/mcp/views";

type Config = { app: string; mode: Mode };
const config = (window as unknown as { TSUNENI_CARD?: Config }).TSUNENI_CARD ?? { app: "", mode: "testnet" };

// ── the host connection ──
const app = new App({ name: "tsuneni-card", version: "1.1.0" }, {}, { autoResize: true });

type Call = { name: string; args: Record<string, unknown> };
type Entry = { data: CardData; call: Call | null };
type State = { stack: Entry[]; busy: string | null; error: string | null; note: string | null; modeNote: string | null; first: Call | null; silent: boolean };
let state: State = { stack: [], busy: null, error: null, note: null, modeNote: null, first: null, silent: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  for (const l of listeners) l();
};
const useCard = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state);

const canCall = () => Boolean(app.getHostCapabilities()?.serverTools);
const SEP = <span className="mx-1 text-ink-3">·</span>;

/** The tool call that would draw this data again (to refresh it, or to ask the other mode). */
function callFor(d: CardData): Call | null {
  switch (d.view) {
    case "positions":
      return { name: "tsuneni_positions", args: d.demo ? {} : { address: d.address } };
    case "position":
      return { name: "tsuneni_position", args: { chain: d.position.chainKey, tokenId: d.position.tokenId } };
    case "rule":
      return { name: "tsuneni_set_rule", args: { chain: d.position.chainKey, tokenId: d.position.tokenId, ...ruleArgs(d.draft.kind, d.draft.settings), ...(d.owner ? { owner: d.owner } : {}) } };
    case "loop":
      return { name: "tsuneni_live_loop", args: {} };
    default:
      return null;
  }
}

/** The form's settings (add-rule/seed.ts names) as tsuneni_set_rule's arguments. */
function ruleArgs(kind: RuleKind, s: Record<string, string | number | boolean>): Record<string, unknown> {
  const n = (x: unknown) => (x === undefined || x === "" ? undefined : Number(String(x).replace(/,/g, "")));
  const a: Record<string, unknown> = { kind };
  if (kind === "exit") {
    if (s.exitMode !== "rises") a.fallsTo = n(s.fallsTo);
    if (s.exitMode !== "falls") a.risesTo = n(s.risesTo);
  }
  if ((kind === "exit" || kind === "trailing") && s.payout) a.payout = s.payout;
  if (kind === "keep") {
    if (s.bufferPct) a.bufferPct = n(s.bufferPct);
    if (s.centred === false) a.swapFree = true;
    if (s.alsoExit) a.stopAt = n(s.alsoExitAt);
  }
  if (kind === "trailing") a.trailPct = n(s.trailPct);
  if (kind === "fees") {
    if (s.feeMode) a.feeMode = s.feeMode;
    if (s.intervalS) a.everyHours = Number(s.intervalS) / 3600;
    if (s.minFeesQuote) a.minFees = n(s.minFeesQuote);
  }
  return Object.fromEntries(Object.entries(a).filter(([, x]) => x !== undefined && !(typeof x === "number" && !Number.isFinite(x))));
}

function isCard(x: unknown): x is CardData {
  const v = (x as { view?: unknown } | null)?.view;
  return v === "positions" || v === "position" || v === "rule" || v === "loop";
}

/** Ask the server, and draw what comes back: on top of the stack (opening), or in place (refresh, edit, mode). */
async function ask(call: Call, how: "push" | "replace", busy: string) {
  if (!canCall()) {
    set({ note: "This chat app doesn't let cards ask for more: open it in Tsuneni instead." });
    return;
  }
  set({ busy, error: null, note: null, modeNote: null });
  try {
    const r = await app.callServerTool({ name: call.name, arguments: call.args });
    const text = r.content?.find((c) => c.type === "text")?.text ?? "";
    if (r.isError || !isCard(r.structuredContent)) {
      set({ busy: null, error: text || "Tsuneni couldn't answer that just now." });
      return;
    }
    const entry: Entry = { data: r.structuredContent, call };
    const stack = how === "push" || !state.stack.length ? [...state.stack, entry] : [...state.stack.slice(0, -1), entry];
    set({ stack, busy: null });
    // the model knows what the card shows now, without the person repeating it
    app.updateModelContext({ content: [{ type: "text", text: `The Tsuneni card now shows: ${text.slice(0, 1500)}` }] }).catch(() => {});
  } catch {
    set({ busy: null, error: "Tsuneni didn't answer. Try again in a moment." });
  }
}

const open = (url: string) => {
  const copied = () => void navigator.clipboard?.writeText(url).then(() => set({ note: "The chat app didn't open the link: it's copied." }));
  app.openLink({ url }).then((r) => (r as { isError?: boolean } | undefined)?.isError && copied(), copied);
};

// ── small pieces ──
function Ext({ url, children, className }: { url: string; children: ReactNode; className?: string }) {
  return (
    <button type="button" onClick={() => open(url)} className={cn("inline-flex items-center gap-1 text-signal hover:underline", className)}>
      {children}
      <ArrowUpRightIcon className="size-3" aria-hidden />
    </button>
  );
}

const TONE: Record<string, Tone> = { signal: "signal", wait: "wait", down: "down", muted: "muted" };
const pctText = (p: number) => `${p > 0 ? "+" : "−"}${Math.abs(p).toFixed(1)}%`;

/** A token's unit after an amount, with its logo (as the app's): "1,234.50 ◉ USDC". The inset hairline paints under
 *  the image, so it shows only where a logo is transparent (ETH's diamond on its white disc, on a white card). */
function Unit({ sym, src, size = 12 }: { sym: string; src: string | null; size?: number }) {
  return (
    <span className="whitespace-nowrap">
      {src && <img src={src} alt="" width={size} height={size} className="mr-[0.3em] inline-block rounded-full bg-white shadow-[inset_0_0_0_1px_rgb(0_0_0/0.3)] align-[-0.2em]" />}
      {sym}
    </span>
  );
}

/** Marks by symbol, served from the app's origin (as the app's TokenLogo). */
const KNOWN: Record<string, string> = { ETH: "/logos/eth.png", WETH: "/logos/weth.png", USDC: "/logos/usdc.png" };
/** An amount followed by a known token; prices and words don't match (the app's AmountText, same pattern). */
const AMOUNT = /([+−-]?\d[\d,]*(?:\.[\d₀-₉]+)?) ?\s?(ETH|WETH|USDC)\b/g;

/** A line written as text by the server (an action's detail): each amount gets its token's logo. */
function AmountText({ text, app, size = 11 }: { text: string; app: string; size?: number }) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(AMOUNT)) {
    out.push(text.slice(last, m.index));
    out.push(
      <span key={m.index} className="whitespace-nowrap">
        {m[1]} <Unit sym={m[2]!} src={`${app}${KNOWN[m[2]!]}`} size={size} />
      </span>,
    );
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out}</>;
}

function Pair({ p, size = 26 }: { p: PositionV; size?: number }) {
  const logo = (src: string | null, sym: string, cls: string) =>
    src ? (
      // the hairline shows where a logo is transparent, so a light ETH disc still reads on a light card
      <img src={src} alt={sym} width={size} height={size} className={cn("rounded-full bg-white shadow-[inset_0_0_0_1px_rgb(0_0_0/0.3)] ring-2 ring-card", cls)} />
    ) : (
      <span className={cn("inline-flex items-center justify-center rounded-full bg-muted text-[8px] font-semibold ring-2 ring-card", cls)} style={{ width: size, height: size }}>
        {sym.slice(0, 3)}
      </span>
    );
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size * 1.7, height: size }}>
      {logo(p.baseLogo, p.baseSymbol, "absolute left-0")}
      {logo(p.quoteLogo, p.quoteSymbol, "absolute right-0")}
      <img src={p.chainLogo} alt={p.chainName} width={12} height={12} className="absolute -right-1 -bottom-1 rounded-[3px] ring-2 ring-card" />
    </span>
  );
}

function RangeChip({ p }: { p: PositionV }) {
  if (p.closed) return <StatusChip tone="muted">Closed</StatusChip>;
  return <StatusChip tone={p.inRange ? "up" : "wait"}>{p.inRange ? "In range" : "Out of range"}</StatusChip>;
}

/** The app's watch line for a position: its range, the price, and where its rules fire (on a position's own card, Keep
 *  in range's levels too, so it's plain why an out-of-range position hasn't been re-ranged yet). */
function Line({ p, size }: { p: PositionV; size: "row" | "full" }) {
  if (p.low == null || p.high == null) return null;
  return <WatchLine low={p.low} high={p.high} price={p.price} notches={size === "full" ? [...p.notches, ...p.keepNotches] : p.notches} inRange={p.inRange} size={size} />;
}

/** The price under a watch line; when it prints the same as an edge, which side it's on (it's out of range there). */
function PriceNow({ p }: { p: PositionV }) {
  const at = p.price == null ? "—" : `${fmtPrice(p.price)} ${p.quoteSymbol}`;
  const edge =
    p.price != null && !p.inRange && p.low != null && p.high != null
      ? fmtPrice(p.price) === fmtPrice(p.low)
        ? "on the range's low edge"
        : fmtPrice(p.price) === fmtPrice(p.high)
          ? "on the range's high edge"
          : p.price < p.low
            ? "below the range"
            : "above the range"
      : null;
  return (
    <span className="flex justify-center text-xs text-ink-2 num">
      {p.baseSymbol} now {at}
      {edge ? ` · ${edge}` : ""}
    </span>
  );
}

function HashPill({ label, h, pending }: { label: string; h: Hash | null; pending?: boolean }) {
  if (!h)
    return (
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md border border-dashed px-2 py-1.5 text-[11px] text-ink-3">
        <span>{label}</span>
        <span className="flex items-center gap-1 font-mono">{pending ? <Loader2Icon className="size-3 animate-spin" aria-label="waiting" /> : "—"}</span>
      </span>
    );
  return (
    <button type="button" onClick={() => open(h.url)} className="flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-md border bg-card px-2 py-1.5 text-left text-[11px] hover:bg-muted/60">
      <span className="flex items-center gap-1 text-ink-2">
        <img src={h.logo} alt="" width={11} height={11} className="rounded-[2px]" />
        {h.label}
        <ArrowUpRightIcon className="size-3 text-ink-3" aria-hidden />
      </span>
      <span className="truncate font-mono text-ink-3">{shortHash(h.hash)}</span>
    </button>
  );
}

function Legs({ swap, reaction, callback, pending }: { swap: Hash | null; reaction: Hash | null; callback: Hash | null; pending?: boolean }) {
  return (
    <div className="flex gap-1.5">
      <HashPill label="Swap" h={swap} pending={pending} />
      <HashPill label="Reactive" h={reaction} pending={pending} />
      <HashPill label="Callback" h={callback} pending={pending} />
    </div>
  );
}

function ModeSwitch({ d }: { d: CardData }) {
  const f = d.frame;
  const call = callFor(d);
  const soon = !f.other.live;
  const pick = (m: Mode) => {
    if (m === f.mode || state.busy) return;
    if (m === f.other.mode && soon) {
      set({ modeNote: `Tsuneni's ${f.other.name} isn't live yet: its contracts aren't deployed. This card stays on ${f.modeName}.` });
      return;
    }
    if (!call) return;
    // a wallet's positions carry over; a position's id belongs to one mode, so the other mode opens the wallet's list
    const next: Call = d.view === "positions" ? call : { name: "tsuneni_positions", args: {} };
    void ask({ name: next.name, args: { ...next.args, mode: m } }, "push", "mode");
  };
  return (
    <div className="inline-flex rounded-md bg-muted p-0.5 text-[11px] font-medium" role="group" aria-label="Network">
      {(["testnet", "mainnet"] as const).map((m) => {
        const on = f.mode === m;
        const later = m === f.other.mode && soon;
        return (
          <button key={m} type="button" onClick={() => pick(m)} aria-pressed={on} className={cn("inline-flex items-center gap-1 rounded-[5px] px-2 py-1", on ? "bg-card text-foreground shadow-sm" : later ? "text-ink-3 dark:text-ink-2" : "text-ink-2 hover:text-foreground")}>
            {on && <span className={cn("size-1.5 rounded-full", m === "testnet" ? "bg-testnet" : "bg-up")} aria-hidden />}
            {m === "testnet" ? "Testnet" : "Mainnet"}
            {later && <span className="hidden min-[440px]:inline">· soon</span>}
          </button>
        );
      })}
    </div>
  );
}

function Frame({ d, title, children, footer }: { d: CardData; title: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const s = useCard();
  const call = callFor(d);
  return (
    <article className="flex flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground">
      <header className="flex items-center gap-2">
        {s.stack.length > 1 && (
          <button type="button" aria-label="Back" onClick={() => set({ stack: s.stack.slice(0, -1), error: null, note: null, modeNote: null })} className="-ml-1 rounded-md p-1.5 text-ink-2 hover:bg-muted">
            <ArrowLeftIcon className="size-4" />
          </button>
        )}
        <Seal size={18} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{title}</span>
        {call && canCall() && (
          <button type="button" aria-label="Refresh" disabled={!!s.busy} onClick={() => void ask(call, "replace", "refresh")} className="rounded-md p-1.5 text-ink-3 hover:bg-muted disabled:opacity-50">
            <RefreshCwIcon className={cn("size-3.5", s.busy === "refresh" && "animate-spin")} />
          </button>
        )}
        <ModeSwitch d={d} />
      </header>
      {s.modeNote && <p className="-mt-1 rounded-md bg-muted px-2.5 py-1.5 text-xs text-ink-2">{s.modeNote}</p>}
      {children}
      {(s.error || s.note) && (
        <p className={cn("flex flex-wrap items-center gap-x-2 text-xs", s.error ? "text-down" : "text-ink-2")}>
          {s.error ?? s.note}
          {s.error && call && canCall() && (
            <button type="button" className="text-signal hover:underline" onClick={() => void ask(call, "replace", "refresh")}>
              Retry
            </button>
          )}
        </p>
      )}
      {footer && <footer className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-ink-3">{footer}</footer>}
    </article>
  );
}

// ── positions ──
function PositionsView({ d }: { d: PositionsData }) {
  const s = useCard();
  const sm = d.summary;
  const openOne = (p: PositionV) =>
    canCall()
      ? void ask({ name: "tsuneni_position", args: { chain: p.chainKey, tokenId: p.tokenId, ...(d.frame.mode !== config.mode ? { mode: d.frame.mode } : {}) } }, "push", `open:${p.tokenId}`)
      : open(p.url);
  return (
    <Frame
      d={d}
      title={
        <>
          {d.demo ? "Demo wallet" : "Positions"} <span className="font-mono text-xs text-ink-3">{shortHash(d.address)}</span>
        </>
      }
      footer={
        <>
          <span>{d.demo ? "This is Tsuneni's demo wallet. Paste your address in the chat to see yours." : d.frame.modeName}</span>
          <Ext url={d.accountUrl}>Open in Tsuneni</Ext>
        </>
      }
    >
      {sm.open > 0 && (
        <p className="text-sm text-ink-2 num">
          <span className="font-medium text-foreground">
            {quoteValue(sm.value)} <Unit sym={sm.quote} src={d.positions.find((x) => x.quoteSymbol === sm.quote)?.quoteLogo ?? null} size={13} />
          </span>{" "}
          in {sm.open} position{sm.open === 1 ? "" : "s"}
          {SEP}
          <span className={sm.outOfRange ? "font-medium text-wait" : ""}>{sm.outOfRange} out of range</span>
          {sm.unwatched > 0 && (
            <>
              {SEP}
              <span className="font-medium text-wait">{sm.unwatched} need a rule</span>
            </>
          )}
          {SEP}
          {sm.watching} rule{sm.watching === 1 ? "" : "s"} watching
        </p>
      )}
      {d.partial && <p className="rounded-md bg-wait-soft px-2.5 py-1.5 text-xs text-wait">Partial: {d.partial}</p>}
      {!d.positions.length ? (
        <div className="flex flex-col items-start gap-2 rounded-lg bg-muted/50 p-4 text-sm">
          <span className="font-medium">No open positions</span>
          <span className="text-ink-2">Open one with rules in Try on Testnet: no wallet or funds of your own needed.</span>
          <span className="flex flex-wrap items-center gap-3">
            <Button size="sm" onClick={() => open(d.tryUrl)}>
              Try on Testnet <ArrowUpRightIcon data-icon="inline-end" />
            </Button>
            <Ext url={d.demoUrl} className="text-xs">
              Watch the demo wallet
            </Ext>
          </span>
        </div>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {d.positions.map((p) => (
            <li key={`${p.chainId}:${p.tokenId}`}>
              <button type="button" disabled={!!s.busy} onClick={() => openOne(p)} className="flex w-full flex-col gap-1.5 rounded-lg px-2 py-2.5 text-left hover:bg-muted/60 disabled:opacity-60">
                <span className="flex w-full items-center gap-3">
                  <Pair p={p} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {p.pair} <span className="text-xs font-normal text-ink-3 num">{p.feeTier}</span>
                    </span>
                    <span className="block truncate text-xs text-ink-3 num">
                      <span className="font-mono">#{p.tokenId}</span>
                      <span className="max-[439px]:hidden">
                        {SEP}
                        {p.chainName}
                      </span>
                      {p.value != null && (
                        <>
                          {SEP}
                          {quoteValue(p.value)} <Unit sym={p.quoteSymbol} src={p.quoteLogo} size={11} />
                        </>
                      )}
                    </span>
                  </span>
                  {s.busy === `open:${p.tokenId}` ? <Loader2Icon className="size-4 animate-spin text-ink-3" /> : <RangeChip p={p} />}
                  <ChevronRightIcon className="size-4 shrink-0 text-ink-3" aria-hidden />
                </span>
                <span className="pr-6 pl-[54px]">
                  <Line p={p} size="row" />
                </span>
                <span className="flex flex-wrap gap-1 pl-[54px]">
                  {p.needsYou && <span className="text-[11px] font-medium text-wait">Nothing watching it</span>}
                  {p.rules.length
                    ? p.rules.slice(0, 3).map((r) => (
                        <StatusChip key={r.key} tone={TONE[r.tone] ?? "muted"} className="h-5 gap-1 text-[11px]">
                          <RuleGlyph kind={r.glyph} className="size-3" />
                          {/* the app's list line while it watches (its trigger and distance), else its state */}
                          {r.state === "Watching" && r.short ? r.short : `${r.name} · ${r.state}`}
                        </StatusChip>
                      ))
                    : !p.needsYou && <span className="text-[11px] text-ink-3">No rules</span>}
                  {p.rules.length > 3 && <span className="text-[11px] text-ink-3">+{p.rules.length - 3}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {(d.more > 0 || d.unread > 0) && (
        <p className="text-xs text-ink-3">
          {d.more > 0 ? `…and ${d.more} more` : "More"}
          {d.unread > 0 ? ` (plus ${d.unread} position NFT${d.unread === 1 ? "" : "s"} not read here)` : ""} in <Ext url={d.accountUrl}>the app</Ext>
        </p>
      )}
    </Frame>
  );
}

// ── one position ──
const KINDS: { kind: RuleKind; glyph: "exit-falls" | "keep" | "trailing" | "fees"; name: string; hint: string }[] = [
  { kind: "exit", glyph: "exit-falls", name: "Exit", hint: "stop-loss or take-profit at a price" },
  { kind: "keep", glyph: "keep", name: "Keep in range", hint: "re-range when the price leaves" },
  { kind: "trailing", glyph: "trailing", name: "Trailing exit", hint: "exit on a turn from its best" },
  { kind: "fees", glyph: "fees", name: "Fees", hint: "collect or compound on a schedule" },
];

/** An outcome's colour, as the app's: green when it acted, amber when it didn't (skipped, not filled), raspberry failed. */
const toneOf = (a: ActionV): Tone => (a.outcome === "done" ? "up" : a.outcome === "skipped" ? "wait" : a.outcome === "failed" ? "down" : "muted");

/** An older action in one line: what, how fast, when, and its proof. */
function ActionLineV({ a }: { a: ActionV }) {
  return (
    <li className="flex items-center gap-2 py-1.5 text-xs">
      <span className={cn("size-1.5 shrink-0 rounded-full", { up: "bg-up", wait: "bg-wait", down: "bg-down" }[toneOf(a) as string] ?? "bg-ink-3")} aria-hidden />
      <span className="min-w-0 flex-1 truncate text-ink-2">
        <span className="font-medium text-foreground">{a.title}</span>
        {a.latencyMs != null && <span className="num"> · {(a.latencyMs / 1000).toFixed(1)} s</span>}
        {a.at ? <span className="num"> · {ago(a.at)}</span> : null}
      </span>
      <Ext url={a.proofUrl} className="shrink-0 text-[11px]">
        Proof
      </Ext>
    </li>
  );
}

function ActionRowV({ a, app }: { a: ActionV; app: string }) {
  const tone = toneOf(a);
  // as the app's Activity: an acted row is its verb, led by its rule's glyph; one that didn't act carries a chip
  // (Not filled, Skipped, Failed) and says why beside it
  const [head, ...why] = a.title.split(" · ");
  return (
    <li className="flex flex-col gap-1.5 py-2.5">
      <span className="flex items-start gap-2">
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-1.5">
            {a.glyph && <RuleGlyph kind={a.glyph} className="size-4" />}
            {a.outcome === "done" ? (
              <span className="text-sm font-medium">{a.title}</span>
            ) : (
              <>
                <StatusChip tone={tone} className="h-5 text-[11px]">
                  {head}
                </StatusChip>
                {why.length > 0 && <span className="text-xs text-ink-2">{why.join(" · ")}</span>}
              </>
            )}
          </span>
          <span className="text-xs text-ink-2">
            <AmountText text={a.detail} app={app} />
          </span>
        </span>
        {a.latencyMs != null && (
          <span className="flex flex-col items-end gap-0.5">
            <Stopwatch ms={a.latencyMs} precision={a.precision} legs={[!!a.swap, !!a.reaction, true]} names={["swap", "Reactive", "callback"]} />
            <span className="text-[10px] text-ink-3">swap → callback</span>
          </span>
        )}
      </span>
      <Legs swap={a.swap} reaction={a.reaction} callback={a.callback} />
      <span className="flex justify-between text-[11px] text-ink-3">
        <span className="num">{a.at ? ago(a.at) : ""}</span>
        <Ext url={a.proofUrl}>Open the proof</Ext>
      </span>
    </li>
  );
}

function PositionView({ d }: { d: PositionData }) {
  const s = useCard();
  const p = d.position;
  const [choosing, setChoosing] = useState(false);
  const mode = d.frame.mode !== config.mode ? { mode: d.frame.mode } : {};
  return (
    <Frame
      d={d}
      title={
        <>
          {p.pair} <span className="font-mono text-xs text-ink-3">#{p.tokenId}</span>
        </>
      }
      footer={
        <>
          <span>
            {p.chainName}
            {SEP}
            {p.feeTier}
          </span>
          <Ext url={p.url}>Open in Tsuneni</Ext>
        </>
      }
    >
      <div className="flex items-center gap-3">
        <Pair p={p} size={30} />
        <div className="min-w-0 flex-1">
          <div className="num-display text-2xl font-medium">{p.value != null ? <>{quoteValue(p.value)} <Unit sym={p.quoteSymbol} src={p.quoteLogo} size={16} /></> : "—"}</div>
          {p.fees != null && p.fees >= 0.01 && (
            <div className="text-xs text-ink-3 num">
              +{quoteValue(p.fees)} <Unit sym={p.quoteSymbol} src={p.quoteLogo} size={11} /> in fees
            </div>
          )}
        </div>
        <RangeChip p={p} />
      </div>
      <div className="flex flex-col gap-3">
        <Line p={p} size="full" />
        <PriceNow p={p} />
      </div>
      {d.from && (
        <p className="rounded-md bg-signal-soft px-2.5 py-1.5 text-xs text-signal">
          Re-ranged from{" "}
          <button type="button" className="font-mono underline-offset-2 hover:underline" onClick={() => open(p.url.replace(/\/[^/]+$/, `/${d.from}`))}>
            #{d.from}
          </button>{" "}
          by its rule: this is the position now.
        </p>
      )}
      {d.partial && <p className="rounded-md bg-wait-soft px-2.5 py-1.5 text-xs text-wait">{d.partial}</p>}

      <section className="flex flex-col gap-1.5">
        <h3 className="label-micro">Rules</h3>
        {p.rules.length ? (
          <ul className="flex flex-col divide-y rounded-lg border">
            {p.rules.map((r) => (
              <li key={r.key} className="flex gap-2.5 px-3 py-2.5">
                <RuleGlyph kind={r.glyph} className="mt-0.5 size-5 shrink-0" />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-medium">{r.name}</span>
                    <StatusChip tone={TONE[r.tone] ?? "muted"} live={r.tone === "signal"} className="h-5 text-[11px]">
                      {r.state}
                    </StatusChip>
                  </span>
                  <span className="text-xs text-ink-2">{r.words}</span>
                  {r.next && <span className="text-[11px] text-ink-3 num">Next trigger {r.next}</span>}
                  {r.needsYou && <span className="text-xs text-down">{r.needsYou}</span>}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-ink-3">No rules: nothing acts on this position.</p>
        )}
        {!p.closed &&
          (choosing ? (
            <div className="grid grid-cols-2 gap-1.5">
              {KINDS.map((k) => (
                <button
                  key={k.kind}
                  type="button"
                  disabled={!!s.busy}
                  onClick={() => void ask({ name: "tsuneni_set_rule", args: { chain: p.chainKey, tokenId: p.tokenId, kind: k.kind, ...mode } }, "push", `kind:${k.kind}`)}
                  className="flex items-start gap-2 rounded-lg border px-3 py-2 text-left hover:bg-muted/60 disabled:opacity-60"
                >
                  <RuleGlyph kind={k.glyph} className="mt-0.5 size-4 shrink-0" />
                  <span className="flex flex-col">
                    <span className="flex items-center gap-1.5 text-sm font-medium">
                      {k.name}
                      {s.busy === `kind:${k.kind}` && <Loader2Icon className="size-3 animate-spin" />}
                    </span>
                    <span className="text-[11px] text-ink-3">{k.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          ) : canCall() ? (
            <Button size="sm" variant="outline" className="self-start" onClick={() => setChoosing(true)}>
              <PlusIcon data-icon="inline-start" /> Set up a rule
            </Button>
          ) : (
            <Ext url={d.addRuleUrl} className="self-start text-xs">
              Add a rule in Tsuneni
            </Ext>
          ))}
      </section>

      <section className="flex flex-col">
        <h3 className="label-micro">Latest actions</h3>
        {d.actions.length ? (
          <>
            {/* the newest with its three transactions; the rest one line each, then the app for all of them */}
            <ul className="flex flex-col">
              <ActionRowV a={d.actions[0]!} app={d.frame.app} />
            </ul>
            {d.actions.length > 1 && (
              <ul className="flex flex-col border-t">
                {d.actions.slice(1, 4).map((a) => (
                  <ActionLineV key={a.id} a={a} />
                ))}
              </ul>
            )}
            {d.actions.length > 4 && (
              <Ext url={p.url} className="pt-1 text-xs">
                All of them in Tsuneni
              </Ext>
            )}
          </>
        ) : (
          <p className="pt-1.5 text-xs text-ink-3">None yet. When a rule acts, its swap, Reactive&apos;s reaction and the callback show here.</p>
        )}
      </section>
    </Frame>
  );
}

// ── a browser wallet inside the card ──
// A desktop browser's wallet extension (MetaMask and the like) can reach the card's frame on some hosts. When one is
// there, the person can sign right here; when none is, the card offers Tsuneni instead. Nothing is signed but by them.
type Eip1193 = { request(args: { method: string; params?: unknown[] }): Promise<unknown> };
type Found = { name: string; provider: Eip1193 };
let found: Promise<Found | null> | null = null;
function findWallet(): Promise<Found | null> {
  found ??= new Promise((resolve) => {
    const seen: Found[] = [];
    const onAnnounce = (e: Event) => {
      const d = (e as CustomEvent<{ info?: { name?: string }; provider?: Eip1193 }>).detail;
      if (d?.provider) seen.push({ name: d.info?.name ?? "your wallet", provider: d.provider });
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    setTimeout(() => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
      const legacy = (window as unknown as { ethereum?: Eip1193 & { isMetaMask?: boolean } }).ethereum;
      resolve(seen[0] ?? (legacy ? { name: legacy.isMetaMask ? "MetaMask" : "your wallet", provider: legacy } : null));
    }, 400);
  });
  return found;
}

const hex = (x: string | number | bigint) => `0x${BigInt(x).toString(16)}`;
const declined = (e: unknown) => (e as { code?: number })?.code === 4001 || /reject|denied/i.test(String((e as { message?: string })?.message ?? e));

async function onChain(w: Eip1193, chainId: number, chains: CardData["frame"]["chains"]) {
  const now = Number(await w.request({ method: "eth_chainId" }).catch(() => 0));
  if (now === chainId) return;
  try {
    await w.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex(chainId) }] });
  } catch (e) {
    if ((e as { code?: number })?.code !== 4902) throw e;
    const c = chains.find((x) => x.id === chainId);
    if (!c) throw e;
    await w.request({ method: "wallet_addEthereumChain", params: [{ chainId: hex(chainId), chainName: c.name, rpcUrls: [c.rpc], blockExplorerUrls: [c.explorer], nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 } }] });
  }
}

async function receipt(w: Eip1193, hash: string): Promise<"success" | "reverted" | "slow"> {
  for (let i = 0; i < 75; i++) {
    const r = (await w.request({ method: "eth_getTransactionReceipt", params: [hash] }).catch(() => null)) as { status?: string } | null;
    if (r?.status) return r.status === "0x1" ? "success" : "reverted";
    await new Promise((res) => setTimeout(res, 1600));
  }
  return "slow";
}

type SignPhase =
  | { at: "idle" }
  | { at: "connecting" }
  | { at: "preparing"; owner: string }
  | { at: "signing"; owner: string; title: string; step: number; steps: number }
  | { at: "confirming"; owner: string; title: string; hash: string; step: number; steps: number }
  | { at: "done"; owner: string; hash: string }
  | { at: "error"; text: string };

/** After a save: the new rule's state on the position, until the Watcher has it (Mirroring → Watching). */
function Following({ d }: { d: RuleData }) {
  const [st, setSt] = useState<{ state: string; tone: string } | null>(null);
  const [late, setLate] = useState(false);
  useEffect(() => {
    let stop = false;
    void (async () => {
      for (let i = 0; i < 30 && !stop; i++) {
        if (i === 29) setLate(true);
        const r = await app.callServerTool({ name: "tsuneni_position", arguments: { chain: d.position.chainKey, tokenId: d.position.tokenId } }).catch(() => null);
        const pos = (r?.structuredContent as PositionData | undefined)?.position;
        // the newest rule of this kind on the position is the one just saved
        const mine = pos?.rules.filter((x) => x.glyph === d.draft.glyph).sort((a, b) => Number(b.ruleId) - Number(a.ruleId))[0];
        if (mine && !stop) setSt({ state: mine.state, tone: mine.tone });
        if (mine?.state === "Watching") return;
        await new Promise((res) => setTimeout(res, 3000));
      }
    })();
    return () => {
      stop = true;
    };
  }, [d]);
  if (late && st?.state !== "Watching") return <span className="text-xs text-ink-2">Saved; still {st ? st.state.toLowerCase() : "waiting for the index"} after 90 s. Check the position in a minute.</span>;
  if (!st)
    return (
      <span className="flex items-center gap-1.5 text-xs text-ink-3">
        <Loader2Icon className="size-3 animate-spin" /> Waiting for the index…
      </span>
    );
  return (
    <StatusChip tone={TONE[st.tone] ?? "muted"} live={st.state === "Watching"} className="h-5 self-start text-[11px]">
      {st.state}
    </StatusChip>
  );
}

function SignHere({ d, args }: { d: RuleData; args: () => Record<string, unknown> }) {
  const [wallet, setWallet] = useState<Found | null>(null);
  const [phase, setPhase] = useState<SignPhase>({ at: "idle" });
  useEffect(() => {
    void findWallet().then(setWallet);
  }, []);
  if (!wallet || !canCall()) return null;
  const p = d.position;
  const chain = d.frame.chains.find((c) => c.id === p.chainId);
  const txUrl = (h: string) => `${chain?.explorer ?? ""}/tx/${h}`;

  const run = async () => {
    try {
      setPhase({ at: "connecting" });
      const [owner] = ((await wallet.provider.request({ method: "eth_requestAccounts" })) as string[]) ?? [];
      if (!owner) throw new Error("No account");
      if (p.owner && owner.toLowerCase() !== p.owner.toLowerCase()) {
        setPhase({ at: "error", text: `${shortHash(owner)} doesn't own #${p.tokenId}. Switch to its owner (${shortHash(p.owner)}) in ${wallet.name}, or open it in Tsuneni.` });
        return;
      }
      // the server builds each step for this wallet: allow (once), then save, each checked against the contract first
      const steps = p.approved ? 1 : 2;
      for (let round = 0; round < 3; round++) {
        setPhase({ at: "preparing", owner });
        const r = await app.callServerTool({ name: "tsuneni_set_rule", arguments: { ...args(), owner } });
        const data = r.structuredContent as RuleData | undefined;
        if (r.isError || !data?.steps?.length) {
          setPhase({ at: "error", text: data?.blocked ?? r.content?.find((c) => c.type === "text")?.text ?? "Tsuneni couldn't build the transaction." });
          return;
        }
        const step = data.steps[0]!;
        const n = steps === 2 && !step.title.startsWith("Allow") ? 2 : 1;
        await onChain(wallet.provider, step.tx.chainId, d.frame.chains);
        setPhase({ at: "signing", owner, title: step.title, step: n, steps });
        const hash = (await wallet.provider.request({
          method: "eth_sendTransaction",
          params: [{ from: step.tx.from, to: step.tx.to, data: step.tx.data, value: hex(step.tx.value), gas: hex(step.tx.gas) }],
        })) as string;
        setPhase({ at: "confirming", owner, title: step.title, hash, step: n, steps });
        const out = await receipt(wallet.provider, hash);
        if (out === "reverted") {
          setPhase({ at: "error", text: "That transaction reverted on-chain: nothing was saved. Open it in Tsuneni to see why." });
          return;
        }
        if (out === "slow") {
          setPhase({ at: "error", text: "It's taking long to confirm. Check it on the explorer, then refresh the position." });
          return;
        }
        if (!step.title.startsWith("Allow")) {
          setPhase({ at: "done", owner, hash });
          app.updateModelContext({ content: [{ type: "text", text: `The person signed and saved the rule on #${p.tokenId} (${d.draft.words}) from their own wallet: ${txUrl(hash)}. Reactive's Watcher mirrors it within a minute.` }] }).catch(() => {});
          return;
        }
      }
    } catch (e) {
      setPhase({ at: "error", text: declined(e) ? "You declined in your wallet. Nothing was sent." : `${wallet.name} said: ${String((e as { message?: string })?.message ?? e).slice(0, 160)}` });
    }
  };

  const busy = phase.at === "connecting" || phase.at === "preparing" || phase.at === "signing" || phase.at === "confirming";
  const stepText = (x: { step: number; steps: number; title: string }) => `${x.steps > 1 ? `Step ${x.step} of ${x.steps}: ` : ""}${x.title}`;
  return (
    <section className="flex flex-col gap-2 rounded-lg border px-3 py-2.5">
      {phase.at === "done" ? (
        <>
          <span className="flex items-center gap-1.5 text-sm font-medium text-up">
            <CheckIcon className="size-4" /> Saved from {shortHash(phase.owner)}
          </span>
          <Following d={d} />
          <span className="flex flex-wrap gap-3 text-xs">
            <Ext url={txUrl(phase.hash)}>The transaction</Ext>
            <button type="button" className="text-signal hover:underline" onClick={() => void ask({ name: "tsuneni_position", args: { chain: p.chainKey, tokenId: p.tokenId } }, "push", "open")}>
              See it on the position
            </button>
          </span>
        </>
      ) : (
        <>
          <span className="flex items-center justify-between gap-2">
            <span className="text-xs text-ink-2">
              {phase.at === "idle" && `Or sign it here with ${wallet.name}${p.approved ? "" : " (two steps: allow Tsuneni once, then save)"}.`}
              {phase.at === "connecting" && `Connecting ${wallet.name}…`}
              {phase.at === "preparing" && "Checking it against the contract…"}
              {phase.at === "signing" && `${stepText(phase)}: approve it in ${wallet.name}.`}
              {phase.at === "confirming" && `${stepText(phase)}: confirming on ${chain?.name ?? "the chain"}…`}
              {phase.at === "error" && <span className="text-down">{phase.text}</span>}
            </span>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void run()}>
              {busy ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : null}
              {phase.at === "error" ? "Try again" : "Sign here"}
            </Button>
          </span>
          {phase.at === "confirming" && (
            <Ext url={txUrl(phase.hash)} className="text-xs">
              {shortHash(phase.hash)}
            </Ext>
          )}
        </>
      )}
    </section>
  );
}

// ── a rule to review ──
type FormKey = "fallsTo" | "risesTo" | "bufferPct" | "stopAt" | "trailPct" | "every" | "minFees";

function PriceField({
  id,
  label,
  value,
  onChange,
  suffix,
  level,
  error,
  placeholder,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  suffix?: string;
  level?: { fires: number; pct: number };
  error?: string;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <Field data-invalid={!!error || undefined} className="gap-1">
      <FieldLabel htmlFor={id} className="text-xs font-normal text-ink-2">
        {label}
      </FieldLabel>
      <span className="relative">
        <Input id={id} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} inputMode="decimal" aria-invalid={!!error || undefined} className={cn("h-8 num", suffix && "pr-7")} />
        {suffix && <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[11px] text-ink-3">{suffix}</span>}
      </span>
      {error ? (
        <FieldError className="text-[11px]">{error}</FieldError>
      ) : level ? (
        <FieldDescription className="text-[11px] num">
          {pctText(level.pct)} from now ·{" "}
          <span title="The nearest level the pool can trigger on" className="cursor-help underline decoration-dotted underline-offset-2">
            fires at {fmtPrice(level.fires)}
          </span>
        </FieldDescription>
      ) : hint ? (
        <FieldDescription className="text-[11px] num">{hint}</FieldDescription>
      ) : null}
    </Field>
  );
}

function RuleView({ d }: { d: RuleData }) {
  const s = useCard();
  const p = d.position;
  const k = d.draft.kind;
  const st = d.draft.settings;
  const str = (x: unknown) => (x == null ? "" : String(x));
  const initial = {
    fallsTo: str(st.fallsTo),
    risesTo: str(st.risesTo),
    bufferPct: str(st.bufferPct ?? ""),
    stopAt: str(st.alsoExit ? st.alsoExitAt : ""),
    trailPct: str(st.trailPct ?? "3"),
    every: st.intervalS ? String(Number(st.intervalS) / 3600) : "1",
    minFees: str(st.minFeesQuote ?? ""),
    feeMode: str(st.feeMode ?? "collect"),
    payout: str(st.payout ?? "both"),
  };
  const [form, setForm] = useState(initial);
  const put = (key: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [key]: v }));
  const num = (x: string) => (x.trim() === "" ? undefined : Number(x.replace(/,/g, "")));
  const args = (): Record<string, unknown> => {
    const a: Record<string, unknown> = { chain: p.chainKey, tokenId: p.tokenId, kind: k, ...(d.owner ? { owner: d.owner } : {}), ...(d.frame.mode !== config.mode ? { mode: d.frame.mode } : {}) };
    if (k === "exit") Object.assign(a, { fallsTo: num(form.fallsTo), risesTo: num(form.risesTo) });
    if (k === "exit" || k === "trailing") a.payout = form.payout;
    if (k === "keep") Object.assign(a, { bufferPct: num(form.bufferPct), stopAt: num(form.stopAt) });
    if (k === "trailing") a.trailPct = num(form.trailPct);
    if (k === "fees") Object.assign(a, { feeMode: form.feeMode, everyHours: num(form.every), minFees: num(form.minFees) });
    return Object.fromEntries(Object.entries(a).filter(([, x]) => x !== undefined && !(typeof x === "number" && !Number.isFinite(x))));
  };
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some((key) => form[key] !== initial[key]);
  const sound = !d.draft.problems.length;
  // the server's checks belong to the values it checked: once the person edits, they wait for Check it again
  const errorOf = (f: FormKey) => (dirty ? undefined : d.draft.problems.find((x) => x.field === f)?.text);
  const levelOf = (f: "fallsTo" | "risesTo" | "stopAt") => (dirty ? undefined : d.draft.levels[f]);
  const general = d.draft.problems.filter((x) => !["fallsTo", "risesTo", "bufferPct", "stopAt", "trailPct", "every", "minFees"].includes(x.field));
  const q = p.quoteSymbol;
  const [copied, setCopied] = useState<number | null>(null);
  return (
    <Frame
      d={d}
      title={
        <>
          {d.draft.name} <span className="font-mono text-xs text-ink-3">#{p.tokenId}</span>
        </>
      }
      footer={
        <>
          <span>Nothing moves until your wallet signs.</span>
          <span className="num">
            {p.chainName}
            {SEP}
            {p.pair} {p.feeTier}
          </span>
        </>
      }
    >
      <p className={cn("flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm", sound ? "bg-sunken font-medium text-foreground" : "bg-muted text-ink-2")}>
        <RuleGlyph kind={d.draft.glyph} className="mt-0.5 size-4 shrink-0" />
        {d.draft.words}
      </p>
      {p.low != null && p.high != null && (
        <div className="flex flex-col gap-3">
          <WatchLine
            low={p.low}
            high={p.high}
            price={p.price}
            inRange={p.inRange}
            size="full"
            notches={[
              ...(dirty ? [] : Object.values(d.draft.levels).filter((l): l is { fires: number; pct: number } => !!l).map((l) => ({ price: l.fires, kind: d.draft.glyph }))),
              ...(!dirty && d.draft.keepAt ? d.draft.keepAt.map((x) => ({ price: x, kind: d.draft.glyph })) : []),
            ]}
          />
          <PriceNow p={p} />
        </div>
      )}
      {general.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-xs text-down">
          {general.map((x) => (
            <li key={x.text}>{x.text}</li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2">
        {k === "exit" && (
          <>
            <PriceField id="falls" label={`Falls to (${q})`} value={form.fallsTo} onChange={put("fallsTo")} level={levelOf("fallsTo")} error={errorOf("fallsTo")} />
            <PriceField id="rises" label={`Rises to (${q})`} value={form.risesTo} onChange={put("risesTo")} level={levelOf("risesTo")} error={errorOf("risesTo")} />
          </>
        )}
        {k === "keep" && (
          <>
            <PriceField
              id="buffer"
              label="Past an edge by"
              value={form.bufferPct}
              onChange={put("bufferPct")}
              suffix="%"
              placeholder="0"
              error={errorOf("bufferPct")}
              hint={!dirty && d.draft.keepAt ? `re-ranges past ${fmtPrice(d.draft.keepAt[0])} or ${fmtPrice(d.draft.keepAt[1])}` : undefined}
            />
            <PriceField id="stop" label={`Also stop-loss at (${q})`} value={form.stopAt} onChange={put("stopAt")} level={levelOf("stopAt")} error={errorOf("stopAt")} />
          </>
        )}
        {k === "trailing" && <PriceField id="trail" label="Turn from its best" value={form.trailPct} onChange={put("trailPct")} suffix="%" error={errorOf("trailPct")} />}
        {k === "fees" && (
          <>
            <PriceField id="every" label="Every" value={form.every} onChange={put("every")} suffix="h" error={errorOf("every")} />
            <PriceField id="min" label={`Only if worth (${q})`} value={form.minFees} onChange={put("minFees")} error={errorOf("minFees")} />
          </>
        )}
      </div>
      {k === "fees" && (
        <div className="flex items-center gap-2 text-xs text-ink-2">
          With the fees
        <ToggleGroup type="single" variant="outline" size="sm" value={form.feeMode} onValueChange={(v) => v && put("feeMode")(v)} aria-label="With the fees">
          <ToggleGroupItem value="collect" className="px-3 text-xs">
            Collect to wallet
          </ToggleGroupItem>
          <ToggleGroupItem value="compound" className="px-3 text-xs">
            Compound
          </ToggleGroupItem>
        </ToggleGroup>
        </div>
      )}
      {(k === "exit" || k === "trailing") && (
        <div className="flex items-center gap-2 text-xs text-ink-2">
          Pay out in
          <ToggleGroup type="single" variant="outline" size="sm" value={form.payout} onValueChange={(v) => v && put("payout")(v)} aria-label="Pay out in">
            <ToggleGroupItem value="both" className="px-2.5 text-xs">
              Both
            </ToggleGroupItem>
            <ToggleGroupItem value="quote" className="px-2.5 text-xs">
              {p.quoteSymbol}
            </ToggleGroupItem>
            <ToggleGroupItem value="base" className="px-2.5 text-xs">
              {p.baseSymbol}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      )}
      {dirty && (
        <Button size="sm" variant="outline" className="self-start" disabled={!!s.busy} onClick={() => void ask({ name: "tsuneni_set_rule", args: args() }, "replace", "check")}>
          {s.busy === "check" ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
          Check it again
        </Button>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={!sound || dirty} onClick={() => open(d.openUrl)}>
          Review and sign in Tsuneni <ArrowUpRightIcon data-icon="inline-end" />
        </Button>
        <Button variant="ghost" onClick={() => void navigator.clipboard?.writeText(d.openUrl).then(() => set({ note: "Link copied." }))}>
          <CopyIcon data-icon="inline-start" /> Copy link
        </Button>
      </div>
      {sound && !dirty && !d.steps && <SignHere d={d} args={args} />}
      {d.blocked && <p className="text-xs text-ink-2">{d.blocked}</p>}
      {d.steps && (
        <section className="flex flex-col gap-1.5">
          <h3 className="label-micro">Unsigned steps for {shortHash(d.owner ?? "")}</h3>
          {d.steps.map((step, i) => (
            <div key={i} className="flex items-start gap-2 rounded-lg border px-3 py-2">
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] num">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{step.title}</span>
                <span className="block text-xs text-ink-2">{step.why}</span>
              </span>
              <button
                type="button"
                aria-label="Copy the transaction"
                onClick={() => void navigator.clipboard?.writeText(JSON.stringify(step.tx, null, 2)).then(() => setCopied(i))}
                className="rounded-md p-1.5 text-ink-3 hover:bg-muted"
              >
                {copied === i ? <CheckIcon className="size-4 text-up" /> : <CopyIcon className="size-4" />}
              </button>
            </div>
          ))}
        </section>
      )}
    </Frame>
  );
}

// ── the live loop ──
/** The next 00:00 UTC, in the person's own time. */
const reopens = () => {
  const t = new Date();
  t.setUTCHours(24, 0, 0, 0);
  return t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

function LoopView({ d }: { d: LoopData }) {
  const [now, setNow] = useState(() => Date.now());
  const [pressing, setPressing] = useState<"idle" | "sending" | "following">("idle");
  const [last, setLast] = useState<LoopRowV | null>(d.last);
  const [st, setSt] = useState(d.state);
  const [msg, setMsg] = useState<string | null>(null);
  const [nextAt, setNextAt] = useState(d.nextAt);
  const [used, setUsed] = useState(d.usedToday);
  const [proofUrl, setProofUrl] = useState(d.proofUrl);
  /** a press made in this card (its latency is the headline; an older one is labelled with its age) */
  const [mine, setMine] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = nextAt ? Math.max(0, Math.ceil((nextAt - now) / 1000)) : 0;
  const ready = st === "ready" || (st === "cooldown" && left === 0);
  const [pos, setPos] = useState(d.position);
  const before = d.position?.tokenId ?? null;

  const follow = async (id: number) => {
    setPressing("following");
    setSlow(false);
    const start = Date.now();
    let settled = false;
    while (Date.now() - start < 90_000) {
      await new Promise((r) => setTimeout(r, 1200));
      const r = await fetch(`${d.api}?id=${id}`, { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (!r) continue;
      const row = r as { status: LoopRowV["status"]; latencyMs: number | null; outcome: number | null; tx: string | null; reactiveTx: string | null; callbackTx: string | null; error: string | null; at: number };
      const h = (label: string, chain: string, logo: string, hash: string | null, url: string) => (hash ? { label, chain, logo, hash, url: url + hash } : null);
      const c = d.chain;
      setLast({
        id,
        status: row.status,
        at: row.at,
        latencyMs: row.latencyMs,
        outcome: row.outcome,
        swap: h("Swap", c.name, c.logo, row.tx, `${c.explorer}/tx/`),
        reaction: h("Reactive", "Reactive Lasna", c.reactiveLogo, row.reactiveTx, `${c.reactiveExplorer}/tx/`),
        callback: h("Callback", c.name, c.logo, row.callbackTx, `${c.explorer}/tx/`),
        error: row.error,
      });
      if (row.callbackTx && pos?.owner) setProofUrl(`${d.frame.app}/account/${pos.owner}?action=${c.id}-${row.callbackTx}`);
      if (row.status === "done" || row.status === "failed") {
        settled = true;
        break;
      }
    }
    if (!settled) setSlow(true);
    // the rule moved to a new position: read the loop again so the line, the sentence and the link name it
    if (settled && canCall()) {
      const again = await app.callServerTool({ name: "tsuneni_live_loop", arguments: {} }).catch(() => null);
      const next = (again?.structuredContent as LoopData | undefined)?.position;
      if (next) setPos(next);
    }
    setPressing("idle");
    setSt("cooldown");
    setNextAt(Date.now() + d.limits.cooldownS * 1000);
  };

  const press = async () => {
    setPressing("sending");
    setMsg(null);
    const r = await fetch(d.api, { method: "POST", cache: "no-store" }).then((x) => x.json()).catch(() => null);
    if (r?.ok && r.loop?.id) {
      setMine(true);
      setUsed((n) => n + 1);
      setProofUrl(null);
      setLast({ id: r.loop.id as number, status: "sending", at: Date.now(), latencyMs: null, outcome: null, swap: null, reaction: null, callback: null, error: null });
      app.updateModelContext({ content: [{ type: "text", text: "The person pressed Run it now on the Tsuneni live loop: the swap is sent; the card follows the reaction and the callback." }] }).catch(() => {});
      return follow(r.loop.id as number);
    }
    setPressing("idle");
    const c = r?.condition as string | undefined;
    const words: Record<string, string> = {
      "ip-capped": `Your network has used its ${d.limits.perIpPerDay} presses today. Watch the next one in the demo wallet.`,
      capped: `Today's presses are used. It opens again at ${reopens()}.`,
      cooldown: "Someone just pressed it: wait a few seconds.",
      busy: "A press is on its way now: wait for its callback.",
      "low-fuel": "Paused: the Watcher keeps its fuel for everyone's rules.",
      off: "The live loop is off on this deployment.",
    };
    setMsg(c ? (words[c] ?? "It didn't go through. Try again in a moment.") : "The app didn't answer. Try again in a moment.");
    if (r?.state) {
      setSt(r.state.state);
      setNextAt(r.state.nextAt);
    }
  };

  const done = last?.status === "done" && last.latencyMs != null;
  const sentence =
    pressing === "sending"
      ? "Sending the swap…"
      : pressing === "following"
        ? last?.reaction
          ? "Reactive reacted: waiting for the callback…"
          : "Swap sent: waiting for Reactive's Watcher…"
        : slow
          ? "Slower than usual: no callback after 90 s. It's still on its way; its transactions fill in when it lands."
          : mine && done
            ? `Re-ranged${before && pos && pos.tokenId !== before ? ` #${before} → #${pos.tokenId}` : ""} in ${(last!.latencyMs! / 1000).toFixed(1)} s, with no bot and no server in between.`
            : st === "capped"
              ? `Today's presses are used; it opens again at ${reopens()}.`
              : st === "low-fuel"
                ? "Paused: the Watcher keeps its fuel for everyone's rules."
                : st === "off"
                  ? "Off on this deployment."
                  : st === "busy"
                    ? "A press is on its way now."
                    : !ready
                      ? `Ready again in ${left} s.`
                      : null;
  return (
    <Frame
      d={d}
      title="The live loop"
      footer={
        <>
          <span className="num">
            {used} of {d.cap} presses used today
          </span>
          <Ext url={d.positionUrl}>{pos ? `#${pos.tokenId} in Tsuneni` : "The demo wallet"}</Ext>
        </>
      }
    >
      <div className="flex items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="label-micro">{done ? `Swap → callback${mine ? "" : ` · last press, ${ago(last!.at)}`}` : "Swap → callback, measured median"}</span>
          <Stopwatch ms={done ? last!.latencyMs : (d.median?.ms ?? null)} precision="ms" legs={done ? [!!last!.swap, !!last!.reaction, !!last!.callback] : [true, true, true]} names={["swap", "Reactive", "callback"]} size="lg" />
          {d.median && (
            <span className="text-[11px] text-ink-3 num">
              {done ? `median ${d.median.ms.toLocaleString("en-US")} ms · ` : ""}p90 {d.median.p90.toLocaleString("en-US")} ms · {d.median.samples} loops measured
            </span>
          )}
        </div>
        <Button onClick={() => void press()} disabled={!ready || pressing !== "idle"}>
          {pressing !== "idle" ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
          Run it now
        </Button>
      </div>
      {pos && (
        <div className="flex flex-col gap-1">
          <p className="text-sm text-ink-2">
            One press: a real swap on Base Sepolia pushes{" "}
            <button type="button" className="font-mono text-signal hover:underline" onClick={() => open(pos.url)}>
              #{pos.tokenId}
            </button>{" "}
            out of range; its rule re&#8209;ranges it.
          </p>
          <div className="flex flex-col gap-3">
            <Line p={pos} size="full" />
            <PriceNow p={pos} />
          </div>
        </div>
      )}
      {sentence && (
        <p className="flex items-center gap-1.5 text-sm text-ink-2">
          {pressing === "following" && <LiveDot tone="signal" />}
          {sentence}
        </p>
      )}
      {last ? <Legs swap={last.swap} reaction={last.reaction} callback={last.callback} pending={pressing === "following"} /> : <Legs swap={null} reaction={null} callback={null} />}
      {proofUrl && done && (
        <Ext url={proofUrl} className="self-start text-xs">
          Open the proof
        </Ext>
      )}
      {last?.status === "failed" && <p className="text-xs text-down">That press failed: {last.error ?? "the swap didn't go through"}. Nothing else moved.</p>}
      {last && last.status !== "failed" && last.outcome === 1 && <p className="text-xs text-wait">The rule skipped this time; the proof says why.</p>}
      {msg && <p className="text-xs text-ink-2">{msg}</p>}
    </Frame>
  );
}

// ── the card ──
function Loading() {
  return (
    <div className="p-1">
      <article className="flex flex-col gap-3 rounded-lg border bg-card p-4">
        <div className="flex items-center gap-2">
          <Skeleton className="size-[18px] rounded-[3px]" />
          <Skeleton className="h-3 w-28" />
          <Skeleton className="ml-auto h-6 w-28 rounded-md" />
        </div>
        <Skeleton className="h-20 rounded-lg" />
        <Skeleton className="h-8 w-40 rounded-md" />
      </article>
    </div>
  );
}

function Card() {
  const s = useCard();
  const top = s.stack.at(-1);
  if (!top) {
    if (s.error || s.silent)
      return (
        <div className="p-1">
          <article className="flex flex-col gap-3 rounded-lg border bg-card p-4">
            <header className="flex items-center gap-2">
              <Seal size={18} />
              <span className="text-sm font-medium">Tsuneni</span>
            </header>
            <p className="text-sm text-ink-2">{s.error ?? "This chat app didn't send Tsuneni's answer to the card."}</p>
            <span className="flex flex-wrap items-center gap-3">
              {s.first && canCall() && !/^There's no position/.test(s.error ?? "") && (
                <Button size="sm" variant="outline" disabled={!!s.busy} onClick={() => void ask(s.first!, "push", "load")}>
                  {s.busy ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
                  Retry
                </Button>
              )}
              {config.app && <Ext url={config.app}>Open Tsuneni</Ext>}
            </span>
          </article>
        </div>
      );
    return <Loading />;
  }
  const d = top.data;
  return (
    <div className="p-1">
      {d.view === "positions" && <PositionsView d={d} />}
      {d.view === "position" && <PositionView key={`${d.position.chainId}:${d.position.tokenId}`} d={d} />}
      {d.view === "rule" && <RuleView key={JSON.stringify(d.draft.settings) + (d.owner ?? "")} d={d} />}
      {d.view === "loop" && <LoopView d={d} />}
    </div>
  );
}

// ── wiring: handlers first, then connect (results can arrive during the handshake) ──
let gotResult = false;
/** the tool the host called, read from its arguments (the card isn't told the name) */
const toolFor = (input: Record<string, unknown>) => ("kind" in input ? "tsuneni_set_rule" : "tokenId" in input ? "tsuneni_position" : "address" in input ? "tsuneni_positions" : null);
app.ontoolinput = ({ arguments: args }) => {
  const input = (args ?? {}) as Record<string, unknown>;
  const name = toolFor(input);
  if (name) set({ first: { name, args: input } });
  // a host that never sends the result: ask for it ourselves, then say so if that can't happen either
  setTimeout(() => {
    if (gotResult) return;
    if (name && canCall()) void ask({ name, args: input }, "push", "load");
  }, 8_000);
  setTimeout(() => {
    if (!gotResult && !state.stack.length) set({ silent: true });
  }, 15_000);
};
app.ontoolresult = (result) => {
  gotResult = true;
  if (result.isError || !isCard(result.structuredContent)) {
    set({ error: result.content?.find((c) => c.type === "text")?.text ?? "Tsuneni couldn't answer that." });
    return;
  }
  set({ stack: [{ data: result.structuredContent, call: callFor(result.structuredContent) }], error: null, silent: false });
};
// the host's light or dark, in Tsuneni's own colours and fonts (its style variables would restyle the card as the host)
const theme = (ctx: { theme?: "light" | "dark" } | undefined) => {
  if (!ctx?.theme) return;
  applyDocumentTheme(ctx.theme);
  document.documentElement.classList.toggle("dark", ctx.theme === "dark");
};
app.onhostcontextchanged = (ctx) => theme(ctx as Parameters<typeof theme>[0]);
app.onteardown = async () => ({});

createRoot(document.getElementById("root")!).render(<Card />);
await app.connect();
theme(app.getHostContext() as Parameters<typeof theme>[0]);
// re-draw now that it's known whether the card may call tools (buttons that need it appear)
set({});
