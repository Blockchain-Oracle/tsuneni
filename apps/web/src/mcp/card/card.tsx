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
import { DotParts } from "@/components/marks/dot-parts";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { LiveDot, StatusChip, type Tone } from "@/components/marks/status-chip";
import { Stopwatch } from "@/components/marks/stopwatch";
import { WatchLine } from "@/components/marks/watch-line";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ago, price as fmtPrice, keepUnits, quoteValue, shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ActionV, CardData, Hash, LoopData, LoopRowV, Mode, PlanData, PositionData, PositionV, PositionsData, RuleData, RuleKind } from "@/mcp/views";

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
    case "plan":
      return { name: "tsuneni_plan", args: { steps: d.steps, ...(d.plan.owner ? { owner: d.plan.owner } : {}) } };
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
  return v === "positions" || v === "position" || v === "rule" || v === "loop" || v === "plan";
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
    <button type="button" onClick={() => open(url)} className={cn("inline-flex items-center gap-1 text-signal-ink hover:underline", className)}>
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
      // the symbol's first letter, sized to the disc and centred (the app's TokenLogo): three letters lost the left third
      // under the base's disc
      <span role="img" aria-label={sym} className={cn("inline-flex items-center justify-center rounded-full bg-surface3-solid leading-none font-semibold shadow-[inset_0_0_0_1px_var(--surface3)] ring-2 ring-card", cls)} style={{ width: size, height: size, fontSize: Math.max(8, Math.round(size * 0.46)) }}>
        {sym.charAt(0).toUpperCase()}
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
  return <StatusChip tone={p.inRange ? "up" : "wait"} live>{p.inRange ? "In range" : "Out of range"}</StatusChip>;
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
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md border border-dashed px-2 py-1.5 text-xs text-ink-3">
        <span>{label}</span>
        <span className="flex items-center gap-1 font-mono">{pending ? <Loader2Icon className="size-3 animate-spin" aria-label="waiting" /> : "—"}</span>
      </span>
    );
  return (
    <button type="button" onClick={() => open(h.url)} className="flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-md border bg-card px-2 py-1.5 text-left text-xs hover:bg-muted/60">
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
    <div className="inline-flex rounded-md bg-muted p-0.5 text-xs font-medium" role="group" aria-label="Network">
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
            <button type="button" className="text-signal-ink hover:underline" onClick={() => void ask(call, "replace", "refresh")}>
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
            <Button variant="signal" size="sm" onClick={() => open(d.tryUrl)}>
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
                  {p.needsYou && <span className="text-xs font-medium text-wait">Nothing watching it</span>}
                  {p.rules.length
                    ? p.rules.slice(0, 3).map((r) => (
                        <StatusChip key={r.key} tone={TONE[r.tone] ?? "muted"} className="h-5 gap-1 text-xs">
                          <RuleGlyph kind={r.glyph} className="size-3" />
                          {/* the app's list line while it watches (its trigger and distance), else its state */}
                          {r.state === "Watching" && r.short ? r.short : `${r.name} · ${r.state}`}
                        </StatusChip>
                      ))
                    : !p.needsYou && <span className="text-xs text-ink-3">No rules</span>}
                  {p.rules.length > 3 && <span className="text-xs text-ink-3">+{p.rules.length - 3}</span>}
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
  { kind: "exit", glyph: "exit-falls", name: "Close at a price", hint: "if it falls, rises, or whichever first" },
  { kind: "keep", glyph: "keep", name: "Follow the price", hint: "re-range when the price leaves" },
  { kind: "trailing", glyph: "trailing", name: "Trailing close", hint: "close on a turn from its best" },
  { kind: "fees", glyph: "fees", name: "Collect fees", hint: "or compound them, on a schedule" },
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
      <Ext url={a.proofUrl} className="shrink-0 text-xs">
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
                <StatusChip tone={tone} className="h-5 text-xs">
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
      <span className="flex justify-between text-xs text-ink-3">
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
        <p className="rounded-md bg-signal-soft px-2.5 py-1.5 text-xs text-signal-ink">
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
                    <StatusChip tone={TONE[r.tone] ?? "muted"} live={r.tone === "signal"} className="h-5 text-xs">
                      {r.state}
                    </StatusChip>
                  </span>
                  <span className="text-xs text-ink-2">{r.words}</span>
                  {r.next && <span className="text-xs text-ink-3 num">Next trigger {r.next}</span>}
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
                    <span className="text-xs text-ink-3">{k.hint}</span>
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
    <StatusChip tone={TONE[st.tone] ?? "muted"} live={st.state === "Watching"} className="h-5 self-start text-xs">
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
            <button type="button" className="text-signal-ink hover:underline" onClick={() => void ask({ name: "tsuneni_position", args: { chain: p.chainKey, tokenId: p.tokenId } }, "push", "open")}>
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
        {suffix && <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-xs text-ink-3">{suffix}</span>}
      </span>
      {error ? (
        <FieldError className="text-xs">{error}</FieldError>
      ) : level ? (
        <FieldDescription className="text-xs num">
          {pctText(level.pct)} from now ·{" "}
          <span title="The nearest level the pool can trigger on" className="cursor-help underline decoration-dotted underline-offset-2">
            fires at {fmtPrice(level.fires)}
          </span>
        </FieldDescription>
      ) : hint ? (
        <FieldDescription className="text-xs num">{hint}</FieldDescription>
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
        <Button variant="signal" disabled={!sound || dirty} onClick={() => open(d.openUrl)}>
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
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs num">{i + 1}</span>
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

// ── a plan (tsuneni_plan) ──
type PlanV = PlanData["plan"];
/** wei as ETH to `sig` significant figures; `keep` keeps a trailing zero (one rule for every fee: "0.0000020"). */
const ethOf = (wei: bigint, sig: number, keep: boolean) => (Number(wei) / 1e18).toLocaleString("en-US", { maximumSignificantDigits: sig, ...(keep ? { minimumSignificantDigits: sig } : {}) });
const PLAN_TONE = { up: "var(--up)", down: "var(--down)", neutral: "var(--neutral2)" } as const;

/** ETH's last 30 days replayed from today's price, drawn as the app's plan card draws it: the plan's levels (on the
 *  chart's chain) as dashed lines named at their right end, a price axis, today's price where the replay starts, and
 *  a dot wherever a rule would have acted, named ("Sell", "Buy · Stop"). The card carries no chart library: the line
 *  is an SVG stretched to the plot (its strokes don't scale), and every label is HTML over it, so text keeps its size
 *  at any card width. The axis counts days, never dates. */
function PlanSpark({ p }: { p: PlanV }) {
  const path = p.path;
  if (!path?.length) return null;
  const here = (st: PlanV["steps"][number]) => st.chainId == null || p.pathChainId == null || st.chainId === p.pathChainId;
  const levels = p.steps.filter(here).flatMap((st) => st.levels);
  const TOP = 22; // headroom over the highest line, so today's label fits above its point as in the app's chart
  const AXIS = 44; // px for the price axis at the right
  const prices = [...path.map((x) => x.price), ...levels.map((l) => l.price)];
  const t0 = path[0]!.t;
  const t1 = path[path.length - 1]!.t;
  const xPct = (t: number) => 2 + ((t - t0) / Math.max(1, t1 - t0)) * 96;
  // the axis: about five round prices, and the scale runs from one below the lowest point to one above the highest,
  // so the path never runs past the last label
  const raw = (Math.max(...prices) - Math.min(...prices)) / 5;
  const mag = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= raw) ?? raw;
  const lo = Math.floor(Math.min(...prices) / step) * step;
  const hi = Math.ceil(Math.max(...prices) / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
  // levels a few px apart read as one line and push their names off it: the plot grows (to 230 px) until neighbouring
  // levels are a name's height apart
  const lv = [...new Set(levels.map((l) => l.price))].sort((a, b) => a - b);
  const minGap = lv.slice(1).reduce((m, v, i) => Math.min(m, v - lv[i]!), Infinity);
  const H = minGap > 0 && Number.isFinite(minGap) ? Math.min(230, Math.max(146, Math.ceil(TOP + 8 + (15 * (hi - lo)) / minGap))) : 146;
  const y = (v: number) => TOP + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * (H - TOP - 8);
  const line = path.map((q, i) => `${i ? "L" : "M"}${(xPct(q.t) * 10).toFixed(1)},${y(q.price).toFixed(1)}`).join("");
  const lineYs = levels.map((l) => y(l.price));
  const crossed = (a: number, b: number) => lineYs.some((ly) => ly >= a - 3 && ly <= b + 3);
  const clear = (top: number) => top >= 0 && top + 14 <= H && !crossed(top, top + 14);
  // today's label: above the line's start, or under it, so that no level's line runs between it and its point (across
  // it, the label read as on the line's other side); with lines close on both sides, beside the point
  const y0 = y(path[0]!.price);
  const up = Math.max(-Infinity, ...lineYs.filter((ly) => ly <= y0));
  const down = Math.min(Infinity, ...lineYs.filter((ly) => ly >= y0));
  const gap = down - up >= 16 && Number.isFinite(up) && Number.isFinite(down);
  // beside the point when lines crowd both sides, in the gap between them when it fits; else above the top line, in
  // the plot's headroom, with a hairline down to its point
  const roof = Math.max(0, Math.min(...lineYs) - 17);
  const today: { top: number; dx: number; lead?: [number, number] } =
    y0 - 19 >= 0 && !crossed(y0 - 19, y0) ? { top: y0 - 19, dx: 0 } : y0 + 19 <= H && !crossed(y0, y0 + 19) ? { top: y0 + 5, dx: 0 } : gap ? { top: (up + down) / 2 - 7, dx: 10 } : { top: roof, dx: 0, lead: [roof + 14, y0 - 4] };
  const todayTop = today.top;
  // level names at the line's right end; names closer than a line apart stack downwards
  const tags = levels
    .map((l) => ({ text: `${l.title} ${fmtPrice(l.price)}`, tone: l.tone, y: y(l.price) }))
    .sort((a, b) => a.y - b.y)
    .reduce<{ text: string; tone: keyof typeof PLAN_TONE; y: number }[]>((acc, t) => [...acc, { ...t, y: acc.length && t.y - acc.at(-1)!.y < 14 ? acc.at(-1)!.y + 14 : t.y }], []);
  // dots close in time share one name, on the first ("Buy · Stop"); every dot stays
  const marks = p.steps
    .filter(here)
    .flatMap((st) => st.check?.markers ?? [])
    .map((m) => ({ ...m, text: m.label as string }))
    .sort((a, b) => a.t - b.t);
  let lead: (typeof marks)[number] | null = null;
  for (const m of marks) {
    if (lead && m.t - lead.t < (t1 - t0) * 0.1) {
      if (!lead.text.split(" · ").includes(m.text)) lead.text += ` · ${m.text}`;
      m.text = "";
    } else lead = m;
  }
  // a name goes above its dot (near the start, on the side away from today's label), or the other side when a level's
  // line is in the way; each word in its own colour ("Buy · Stop")
  const tones = Object.fromEntries(marks.map((m) => [m.label, m.tone])) as Record<string, keyof typeof PLAN_TONE>;
  const nameTop = (m: (typeof marks)[number]) => {
    const my = y(m.price);
    const [first, other] = xPct(m.t) < 14 && todayTop < y0 ? [my + 6, my - 21] : [my - 21, my + 6];
    if (clear(first)) return first;
    if (clear(other)) return other;
    // lines on both sides: under the lowest line close below the dot, so no line runs through the name
    const near = lineYs.filter((ly) => ly >= my - 3 && ly <= my + 40);
    const under = near.length ? Math.max(...near) + 4 : first;
    return under + 14 <= H ? under : first;
  };
  const chainName = p.pathChainId != null && new Set(p.steps.map((st) => st.chainId).filter((c) => c != null)).size > 1 ? p.steps.find((st) => st.chainId === p.pathChainId)?.chain?.replace(/ Sepolia$/, "") : null;
  return (
    <figure className="flex flex-col gap-1">
      <div className="relative" style={{ height: H }} role="img" aria-label="ETH's last 30 days replayed from today's price, with the plan's levels and where each would have acted">
        <div className="absolute inset-y-0 left-0" style={{ right: AXIS }}>
          <svg viewBox={`0 0 1000 ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            {levels.map((l, i) => (
              <line key={i} x1={0} x2={1000} y1={y(l.price)} y2={y(l.price)} stroke={PLAN_TONE[l.tone]} strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
            ))}
            <path d={line} fill="none" stroke="var(--accent1)" strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {marks.map((m, i) => (
            <span key={i} aria-hidden className="absolute size-2 -translate-1/2 rounded-full ring-1 ring-card" style={{ left: `${xPct(m.t)}%`, top: y(m.price), background: PLAN_TONE[m.tone] }} />
          ))}
          {marks
            .filter((m) => m.text)
            .map((m, i) => (
              <span key={`n${i}`} aria-hidden className={cn("absolute rounded-sm bg-card px-0.5 text-[10px] leading-[14px] whitespace-nowrap", xPct(m.t) < 14 ? "-translate-x-0.5" : "-translate-x-1/2")} style={{ left: `${xPct(m.t)}%`, top: nameTop(m), color: PLAN_TONE[m.tone] }}>
                {m.text.split(" · ").map((w, j) => (
                  <span key={j} style={{ color: PLAN_TONE[tones[w] ?? m.tone] }}>
                    {j > 0 && <span className="text-ink-2"> · </span>}
                    {w}
                  </span>
                ))}
              </span>
            ))}
          {today.lead && today.lead[1] > today.lead[0] && <span aria-hidden className="absolute w-px bg-ink-3/60" style={{ left: `${xPct(t0)}%`, top: today.lead[0], height: today.lead[1] - today.lead[0] }} />}
          <span aria-hidden className="absolute -translate-x-0.5 rounded-sm bg-card px-0.5 text-[10px] leading-[14px] whitespace-nowrap text-ink-2 num" style={{ left: `calc(${xPct(t0)}% + ${today.dx}px)`, top: todayTop }}>
            Today {fmtPrice(path[0]!.price)}
          </span>
          {tags.map((t, i) => (
            <span key={`t${i}`} aria-hidden className="absolute right-0 -translate-y-1/2 rounded-sm bg-card pl-1 text-[10px] leading-3 whitespace-nowrap num" style={{ top: t.y, color: PLAN_TONE[t.tone] }}>
              {t.text}
            </span>
          ))}
        </div>
        {ticks.map((v) => (
          <span key={v} aria-hidden className="absolute right-0 -translate-y-1/2 text-[10px] leading-3 text-ink-2 num" style={{ top: y(v) }}>
            {fmtPrice(v)}
          </span>
        ))}
      </div>
      <div aria-hidden className="flex justify-between text-[10px] text-ink-2" style={{ paddingRight: AXIS }}>
        <span>Day 1</span>
        <span>Day 15</span>
        <span>Day 30</span>
      </div>
      <figcaption className="text-xs text-ink-2">
        {chainName ? `${chainName} · ` : ""}
        {/* the card has no hover: the test price is said in words */}
        {p.pathNote.replace("from the test price", "from the test pool's own price, not ETH's market price")}
      </figcaption>
    </figure>
  );
}

function PlanCardView({ d }: { d: PlanData }) {
  const p = d.plan;
  const ts = p.steps.map((x, i) => (i ? x.title.charAt(0).toLowerCase() + x.title.slice(1) : x.title));
  const title = ts.length > 3 ? `${ts.length} steps` : ts.length < 2 ? (ts[0] ?? "Plan") : `${ts.slice(0, -1).join(", ")} and ${ts[ts.length - 1]}`;
  return (
    <Frame
      d={d}
      title={title}
      footer={
        <>
          {/* with no wallet, the button above already says where it's approved */}
          <span>{p.owner ? `Checked for ${d.demo ? "the demo wallet" : shortHash(p.owner)}` : "Balances checked once you connect"}</span>
          {p.owner && <span>Your own wallet approves it in Tsuneni</span>}
        </>
      }
    >
      <PlanSpark p={p} />
      {p.steps.map((st, i) => (
        <section key={i} className="flex flex-col gap-1.5 rounded-lg border px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-sm">
              <AmountText text={st.head || st.words || st.title} app={config.app} size={13} />
            </p>
            {st.pool && (
              <span className="flex shrink-0 items-center gap-1 text-[11px] text-ink-2">
                {st.chain ? `${st.chain.replace(/ Sepolia$/, "")} · ` : ""}
                {st.poolId && st.chainId != null ? (
                  <Ext url={`${config.app}/explore/pools/${st.chainId === 1301 || st.chainId === 130 ? "unichain" : "base"}/${st.poolId}`} className="text-[11px]">
                    Pool {st.pool.replace(/^\S+\s/, "")}
                  </Ext>
                ) : (
                  <>Pool {st.pool.replace(/^\S+\s/, "")}</>
                )}
              </span>
            )}
          </div>
          {/* the step's figures in large type, as the app's card leads them: each level, with what it brings */}
          {st.lead.length > 0 && (
            <div className={cn("grid gap-x-3 gap-y-2", st.lead.length > 1 && "grid-cols-2")}>
              {st.lead.map((l, j) => (
                <div key={j} className={cn("flex min-w-0 flex-col", st.lead.length === 3 && j === 0 && "col-span-2")}>
                  <span className="flex items-center gap-1.5 text-[11px] text-ink-2">
                    <span className="size-1.5 shrink-0 rounded-full" style={{ background: PLAN_TONE[l.tone] }} aria-hidden />
                    {l.label}
                  </span>
                  <span className="flex flex-wrap items-baseline gap-x-1.5">
                    <span className={cn("num font-medium", st.lead.length === 1 || (st.lead.length === 3 && j === 0) ? "text-2xl" : "text-lg")}>{l.value}</span>
                    {l.unit && (KNOWN[l.unit] ? <Unit sym={l.unit} src={`${config.app}${KNOWN[l.unit]}`} size={13} /> : <span className="text-xs text-ink-2">{l.unit}</span>)}
                  </span>
                  {/* breaks between "·" parts, never inside one, and no line ends on a dot */}
                  {l.sub && <DotParts parts={l.sub.split(" · ")} className="text-[11px] text-ink-2" render={(part) => <AmountText text={part} app={config.app} />} />}
                </div>
              ))}
            </div>
          )}
          {st.check?.lines.map((l, j) => (
            <p key={j} className="text-xs text-ink-2">
              {l}
            </p>
          ))}
          {st.problems.map((x, j) => (
            <p key={j} className="text-xs text-down">
              {x}
            </p>
          ))}
          {st.link && (
            <Ext url={st.link.href} className="text-xs">
              {st.link.label} <ArrowUpRightIcon className="size-3" />
            </Ext>
          )}
          {st.ends && <p className="text-[11px] text-ink-2">{st.ends}</p>}
        </section>
      ))}
      {p.saves.map((sv, k) => {
        // as the app's card says it: the save adds its gas-budget top-up, and carries its network fee
        const last = sv.prompts.length - 1;
        const topUp = BigInt(sv.topUp);
        const fee = d.fees?.[k];
        return (
          <section key={sv.chainId} className="flex flex-col gap-1">
            <h3 className="label-micro">Your wallet will ask{p.saves.length > 1 ? ` on ${sv.chain.replace(/ Sepolia$/, "")}` : ""}</h3>
            {sv.prompts.map((t, j) => (
              <p key={j} className="flex items-start gap-2 text-xs">
                <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] num">{j + 1}</span>
                <span className="flex-1">{keepUnits(j === last ? `${t.replace(/(, adding to your gas budget)? \(network fee\)$/, "")}${topUp > 0n ? `, adding ${ethOf(topUp, 2, false)} ETH to your gas budget` : ""}` : t)}</span>
                {j === last && <span className="shrink-0 text-ink-2 num">{fee ? `fee ≈ ${ethOf(BigInt(fee), 2, true)} ETH` : "fee in your wallet"}</span>}
              </p>
            ))}
          </section>
        );
      })}
      {!p.ok && <p className="text-xs text-ink-2">Ask again with new figures to fix what&apos;s marked; nothing can be approved until it checks out.</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="signal" disabled={!p.ok} onClick={() => open(d.openUrl)}>
          Review and approve in Tsuneni <ArrowUpRightIcon data-icon="inline-end" />
        </Button>
        <Button variant="ghost" onClick={() => void navigator.clipboard?.writeText(d.openUrl).then(() => set({ note: "Link copied." }))}>
          <CopyIcon data-icon="inline-start" /> Copy link
        </Button>
      </div>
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
      if (row.callbackTx && pos?.owner) setProofUrl(`${d.frame.app}/portfolio/${pos.owner}?action=${c.id}-${row.callbackTx}`);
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
            <span className="text-xs text-ink-3 num">
              {done ? `median ${d.median.ms.toLocaleString("en-US")} ms · ` : ""}p90 {d.median.p90.toLocaleString("en-US")} ms · {d.median.samples} loops measured
            </span>
          )}
        </div>
        <Button variant="signal" onClick={() => void press()} disabled={!ready || pressing !== "idle"}>
          {pressing !== "idle" ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
          Run it now
        </Button>
      </div>
      {pos && (
        <div className="flex flex-col gap-1">
          <p className="text-sm text-ink-2">
            One press: a real swap on Base Sepolia pushes{" "}
            <button type="button" className="font-mono text-signal-ink hover:underline" onClick={() => open(pos.url)}>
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
      {d.view === "plan" && <PlanCardView key={d.plan.id} d={d} />}
    </div>
  );
}

// ── wiring: handlers first, then connect (results can arrive during the handshake) ──
let gotResult = false;
/** the tool the host called, read from its arguments (the card isn't told the name) */
const toolFor = (input: Record<string, unknown>) => ("steps" in input ? "tsuneni_plan" : "kind" in input ? "tsuneni_set_rule" : "tokenId" in input ? "tsuneni_position" : "address" in input ? "tsuneni_positions" : null);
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
