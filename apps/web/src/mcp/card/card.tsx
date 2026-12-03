/**
 * The Tsuneni card: an MCP App (io.modelcontextprotocol/ui) that chat apps draw for Tsuneni's tools. One card, four
 * views, all in the app's own look and words (the server writes every sentence; src/mcp/views.ts is the shape):
 * - positions: a wallet's positions with their rules; tap one to open it here;
 * - position: price against its range, each rule with its state and next trigger, and the latest actions with their
 *   three transactions (swap → Reactive's reaction → callback) and latency; "Set up a rule" drafts one here;
 * - rule: the draft in words with the app's checks, editable in place (priced live by tsuneni_set_rule), then signed
 *   in Tsuneni with the person's own wallet (the link opens Add rule filled in), or as unsigned steps for an agent;
 * - loop (Testnet): Run it now presses the live loop from the person's own browser and follows its three hashes.
 * A Testnet / Mainnet switch asks the other mode's connector through this one (src/mcp/forward.ts).
 *
 * Built by scripts/build-card.mjs into card.js (served from the app's origin) and a small page.
 */
// The card runs in a chat app's sandbox, not in Next: plain <img> for logos served from the app's origin.
/* eslint-disable @next/next/no-img-element */
import { App, applyDocumentTheme } from "@modelcontextprotocol/ext-apps";
import { ArrowLeftIcon, ArrowUpRightIcon, CheckIcon, CopyIcon, Loader2Icon, PlayIcon, PlusIcon, RefreshCwIcon } from "lucide-react";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { Seal } from "@/components/brand/seal";
import { StatusChip, type Tone } from "@/components/marks/status-chip";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ago, price as fmtPrice, quoteValue, shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ActionV, CardData, Hash, LoopData, LoopRowV, Mode, PositionData, PositionV, PositionsData, RuleData, RuleKind } from "@/mcp/views";

type Config = { app: string; mode: Mode };
const config = (window as unknown as { TSUNENI_CARD?: Config }).TSUNENI_CARD ?? { app: "", mode: "testnet" };

// ── the host connection ──
const app = new App({ name: "tsuneni-card", version: "1.0.0" }, {}, { autoResize: true });

type Call = { name: string; args: Record<string, unknown> };
type Entry = { data: CardData; call: Call | null };
type State = { stack: Entry[]; busy: string | null; error: string | null; note: string | null; waiting: boolean };
let state: State = { stack: [], busy: null, error: null, note: null, waiting: true };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  for (const l of listeners) l();
};
const useCard = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state);

const canCall = () => Boolean(app.getHostCapabilities()?.serverTools);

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
  set({ busy, error: null, note: null });
  try {
    const r = await app.callServerTool({ name: call.name, arguments: call.args });
    const text = r.content?.find((c) => c.type === "text")?.text ?? "";
    if (r.isError || !isCard(r.structuredContent)) {
      set({ busy: null, error: text || "Tsuneni couldn't answer that just now." });
      return;
    }
    const entry: Entry = { data: r.structuredContent, call };
    const stack = how === "push" ? [...state.stack, entry] : [...state.stack.slice(0, -1), entry];
    set({ stack, busy: null });
    // the model knows what the card shows now, without the person repeating it
    app.updateModelContext({ content: [{ type: "text", text: `The Tsuneni card now shows: ${text.slice(0, 1500)}` }] }).catch(() => {});
  } catch {
    set({ busy: null, error: "Tsuneni didn't answer. Try again in a moment." });
  }
}

const open = (url: string) => {
  app.openLink({ url }).then(
    (r) => {
      if ((r as { isError?: boolean } | undefined)?.isError) void navigator.clipboard?.writeText(url).then(() => set({ note: "The chat app didn't open the link: it's copied." }));
    },
    () => void navigator.clipboard?.writeText(url).then(() => set({ note: "The chat app didn't open the link: it's copied." })),
  );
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
const secs = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

function Pair({ p, size = 26 }: { p: PositionV; size?: number }) {
  const logo = (src: string | null, sym: string, cls: string) =>
    src ? (
      <img src={src} alt={sym} width={size} height={size} className={cn("rounded-full bg-white ring-2 ring-card", cls)} />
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

/** Where the price sits in the range: the band, the price's tick, and the edges' prices beneath. */
function RangeBar({ p }: { p: PositionV }) {
  if (p.low == null || p.high == null || p.price == null) return null;
  const span = p.high - p.low;
  const pad = span * 0.35;
  const lo = p.low - pad;
  const hi = p.high + pad;
  const at = (x: number) => `${Math.min(100, Math.max(0, ((x - lo) / (hi - lo)) * 100))}%`;
  return (
    <div className="flex flex-col gap-1">
      <div className="relative h-2 rounded-full bg-muted">
        <div className={cn("absolute inset-y-0 rounded-full", p.inRange ? "bg-up-soft" : "bg-down-soft")} style={{ left: at(p.low), right: `calc(100% - ${at(p.high)})` }} />
        <div className={cn("absolute -top-1 h-4 w-0.5 rounded-full", p.inRange ? "bg-up" : "bg-down")} style={{ left: at(p.price) }} aria-hidden />
      </div>
      <div className="flex justify-between text-[11px] text-ink-3 num">
        <span>{fmtPrice(p.low)}</span>
        <span className="text-ink-2">
          {fmtPrice(p.price)} {p.quoteSymbol}
        </span>
        <span>{fmtPrice(p.high)}</span>
      </div>
    </div>
  );
}

function RangeChip({ p }: { p: PositionV }) {
  if (p.closed) return <StatusChip tone="muted">Closed</StatusChip>;
  return <StatusChip tone={p.inRange ? "up" : "down"}>{p.inRange ? "In range" : "Out of range"}</StatusChip>;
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
      <HashPill label="Reaction" h={reaction} pending={pending} />
      <HashPill label="Callback" h={callback} pending={pending} />
    </div>
  );
}

function ModeSwitch({ d }: { d: CardData }) {
  const f = d.frame;
  const call = callFor(d);
  const pick = (m: Mode) => {
    if (m === f.mode || state.busy) return;
    if (m !== config.mode && !f.other.live && m === f.other.mode) {
      set({ note: `Tsuneni's ${f.other.name} isn't live yet: its contracts aren't deployed. This card stays on ${f.modeName}.` });
      return;
    }
    if (!call) return;
    // the positions of a wallet carry over; one position's id is per mode, so the other mode opens the wallet list
    const next: Call = d.view === "positions" ? call : { name: "tsuneni_positions", args: {} };
    void ask({ name: next.name, args: { ...next.args, mode: m } }, "push", "mode");
  };
  return (
    <div className="inline-flex rounded-md bg-muted p-0.5 text-[11px] font-medium" role="group" aria-label="Network">
      {(["testnet", "mainnet"] as const).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => pick(m)}
          aria-pressed={f.mode === m}
          className={cn("rounded-[5px] px-2 py-0.5", f.mode === m ? (m === "testnet" ? "bg-card text-testnet shadow-sm" : "bg-card text-foreground shadow-sm") : "text-ink-3 hover:text-ink-2")}
        >
          {m === "testnet" ? "Testnet" : "Mainnet"}
        </button>
      ))}
    </div>
  );
}

function Frame({ d, title, children, footer }: { d: CardData; title: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const s = useCard();
  const call = callFor(d);
  return (
    <article className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground">
      <header className="flex items-center gap-2">
        {s.stack.length > 1 && (
          <button type="button" aria-label="Back" onClick={() => set({ stack: s.stack.slice(0, -1), error: null, note: null })} className="-ml-1 rounded-md p-1 text-ink-2 hover:bg-muted">
            <ArrowLeftIcon className="size-4" />
          </button>
        )}
        <Seal size={18} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{title}</span>
        {call && canCall() && (
          <button type="button" aria-label="Refresh" disabled={!!s.busy} onClick={() => void ask(call, "replace", "refresh")} className="rounded-md p-1 text-ink-3 hover:bg-muted disabled:opacity-50">
            <RefreshCwIcon className={cn("size-3.5", s.busy === "refresh" && "animate-spin")} />
          </button>
        )}
        <ModeSwitch d={d} />
      </header>
      {children}
      {(s.error || s.note) && <p className={cn("text-xs", s.error ? "text-down" : "text-ink-2")}>{s.error ?? s.note}</p>}
      {footer && <footer className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-ink-3">{footer}</footer>}
    </article>
  );
}

// ── positions ──
function PositionsView({ d }: { d: PositionsData }) {
  const s = useCard();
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
          <span>{d.demo ? "Tsuneni's own demo wallet: give me your address to see yours." : `${d.frame.modeName} · ${d.positions.length} open`}</span>
          <Ext url={d.accountUrl}>Open in Tsuneni</Ext>
        </>
      }
    >
      {d.partial && <p className="rounded-md bg-wait-soft px-2.5 py-1.5 text-xs text-wait">Partial: {d.partial}</p>}
      {!d.positions.length ? (
        <div className="flex flex-col items-start gap-2 rounded-lg bg-muted/50 p-4 text-sm">
          <span className="font-medium">No open positions</span>
          <span className="text-ink-2">Open one with rules in Try on Testnet: no wallet or funds of your own needed.</span>
          <Button size="sm" onClick={() => open(d.tryUrl)}>
            Try on Testnet <ArrowUpRightIcon data-icon="inline-end" />
          </Button>
        </div>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {d.positions.map((p) => (
            <li key={`${p.chainId}:${p.tokenId}`}>
              <button
                type="button"
                disabled={!!s.busy}
                onClick={() => void ask({ name: "tsuneni_position", args: { chain: p.chainKey, tokenId: p.tokenId, ...(d.frame.mode !== config.mode ? { mode: d.frame.mode } : {}) } }, "push", `open:${p.tokenId}`)}
                className="flex w-full flex-col gap-2 rounded-lg px-2 py-2.5 text-left hover:bg-muted/60 disabled:opacity-60"
              >
                <span className="flex w-full items-center gap-3">
                  <Pair p={p} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {p.pair} <span className="text-xs font-normal text-ink-3 num">{p.feeTier}</span>
                    </span>
                    <span className="block truncate text-xs text-ink-3 num">
                      <span className="font-mono">#{p.tokenId}</span> · {p.chainName}
                      {p.value != null && ` · ${quoteValue(p.value)} ${p.quoteSymbol}`}
                    </span>
                  </span>
                  {s.busy === `open:${p.tokenId}` ? <Loader2Icon className="size-4 animate-spin text-ink-3" /> : <RangeChip p={p} />}
                </span>
                <span className="flex flex-wrap gap-1 pl-[54px]">
                  {p.rules.length ? (
                    p.rules.slice(0, 3).map((r) => (
                      <StatusChip key={r.key} tone={TONE[r.tone] ?? "muted"} className="h-5 text-[11px]">
                        {r.name} · {r.state}
                      </StatusChip>
                    ))
                  ) : (
                    <span className="text-[11px] text-ink-3">No rules: nothing acts on it</span>
                  )}
                  {p.rules.length > 3 && <span className="text-[11px] text-ink-3">+{p.rules.length - 3}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {d.more > 0 && (
        <p className="text-xs text-ink-3">
          …and {d.more} more in <Ext url={d.accountUrl}>the app</Ext>
        </p>
      )}
    </Frame>
  );
}

// ── one position ──
const KINDS: { kind: RuleKind; name: string; hint: string }[] = [
  { kind: "exit", name: "Exit", hint: "stop-loss or take-profit at a price" },
  { kind: "keep", name: "Keep in range", hint: "re-range when the price leaves" },
  { kind: "trailing", name: "Trailing exit", hint: "exit on a turn from its best" },
  { kind: "fees", name: "Fees", hint: "collect or compound on a schedule" },
];

function ActionRowV({ a }: { a: ActionV }) {
  const tone: Tone = a.outcome === "done" ? "signal" : a.outcome === "skipped" ? "wait" : a.outcome === "failed" ? "down" : "muted";
  return (
    <li className="flex flex-col gap-1.5 py-2.5">
      <span className="flex items-center gap-2">
        <StatusChip tone={tone} className="h-5 text-[11px]">
          {a.title}
        </StatusChip>
        <span className="min-w-0 flex-1 truncate text-xs text-ink-2">{a.detail}</span>
        {a.latencyMs != null && <span className="num-display text-sm font-medium">{secs(a.latencyMs)}</span>}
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
            {p.chainName} · {p.feeTier}
          </span>
          <Ext url={p.url}>Open in Tsuneni</Ext>
        </>
      }
    >
      <div className="flex items-center gap-3">
        <Pair p={p} size={30} />
        <div className="min-w-0 flex-1">
          <div className="num-display text-2xl font-medium">{p.value != null ? `${quoteValue(p.value)} ${p.quoteSymbol}` : "—"}</div>
          {p.fees != null && p.fees > 0 && <div className="text-xs text-ink-3 num">+{quoteValue(p.fees)} {p.quoteSymbol} in fees</div>}
        </div>
        <RangeChip p={p} />
      </div>
      <RangeBar p={p} />
      {d.partial && <p className="rounded-md bg-wait-soft px-2.5 py-1.5 text-xs text-wait">{d.partial}</p>}

      <section className="flex flex-col gap-1.5">
        <h3 className="label-micro">Rules</h3>
        {p.rules.length ? (
          <ul className="flex flex-col divide-y rounded-lg border">
            {p.rules.map((r) => (
              <li key={r.key} className="flex flex-col gap-1 px-3 py-2.5">
                <span className="flex items-center gap-2">
                  <span className="text-sm font-medium">{r.name}</span>
                  <StatusChip tone={TONE[r.tone] ?? "muted"} live={r.tone === "signal"} className="h-5 text-[11px]">
                    {r.state}
                  </StatusChip>
                </span>
                <span className="text-xs text-ink-2">{r.words}</span>
                {r.next && <span className="text-[11px] text-ink-3 num">Next trigger {r.next}</span>}
                {r.needsYou && <span className="text-xs text-down">{r.needsYou}</span>}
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
                  className="flex flex-col items-start rounded-lg border px-3 py-2 text-left hover:bg-muted/60 disabled:opacity-60"
                >
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    {k.name}
                    {s.busy === `kind:${k.kind}` && <Loader2Icon className="size-3 animate-spin" />}
                  </span>
                  <span className="text-[11px] text-ink-3">{k.hint}</span>
                </button>
              ))}
            </div>
          ) : (
            canCall() && (
              <Button size="sm" variant="outline" className="self-start" onClick={() => setChoosing(true)}>
                <PlusIcon data-icon="inline-start" /> Set up a rule
              </Button>
            )
          ))}
      </section>

      <section className="flex flex-col">
        <h3 className="label-micro">Latest actions</h3>
        {d.actions.length ? (
          <ul className="flex flex-col divide-y">
            {d.actions.map((a) => (
              <ActionRowV key={a.id} a={a} />
            ))}
          </ul>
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
  | { at: "signing"; owner: string; title: string; n: number; of: number }
  | { at: "confirming"; owner: string; title: string; hash: string }
  | { at: "done"; owner: string; hash: string }
  | { at: "error"; text: string };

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
      for (let round = 0; round < 3; round++) {
        setPhase({ at: "preparing", owner });
        const r = await app.callServerTool({ name: "tsuneni_set_rule", arguments: { ...args(), owner } });
        const data = r.structuredContent as RuleData | undefined;
        if (r.isError || !data?.steps?.length) {
          setPhase({ at: "error", text: data?.blocked ?? r.content?.find((c) => c.type === "text")?.text ?? "Tsuneni couldn't build the transaction." });
          return;
        }
        const step = data.steps[0]!;
        await onChain(wallet.provider, step.tx.chainId, d.frame.chains);
        setPhase({ at: "signing", owner, title: step.title, n: round + 1, of: step.title.startsWith("Allow") ? 2 : round + 1 });
        const hash = (await wallet.provider.request({
          method: "eth_sendTransaction",
          params: [{ from: step.tx.from, to: step.tx.to, data: step.tx.data, value: hex(step.tx.value), gas: hex(step.tx.gas) }],
        })) as string;
        setPhase({ at: "confirming", owner, title: step.title, hash });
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
  return (
    <section className="flex flex-col gap-2 rounded-lg border px-3 py-2.5">
      {phase.at === "done" ? (
        <>
          <span className="flex items-center gap-1.5 text-sm font-medium text-up">
            <CheckIcon className="size-4" /> Saved from {shortHash(phase.owner)}
          </span>
          <span className="text-xs text-ink-2">Reactive&apos;s Watcher mirrors it within a minute; then it watches every swap in the pool.</span>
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
              {phase.at === "idle" && `Or sign it here with ${wallet.name}.`}
              {phase.at === "connecting" && `Connecting ${wallet.name}…`}
              {phase.at === "preparing" && "Checking it against the contract…"}
              {phase.at === "signing" && `${phase.title}: approve it in ${wallet.name}.`}
              {phase.at === "confirming" && `${phase.title}: confirming on ${chain?.name ?? "the chain"}…`}
              {phase.at === "error" && <span className="text-down">{phase.text}</span>}
            </span>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void run()}>
              {busy ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : null}
              {phase.at === "error" ? "Try again" : "Sign here"}
            </Button>
          </span>
          {phase.at === "confirming" && <Ext url={txUrl(phase.hash)} className="text-xs">{shortHash(phase.hash)}</Ext>}
        </>
      )}
    </section>
  );
}

// ── a rule to review ──
function Field({ label, value, onChange, suffix, wide }: { label: string; value: string; onChange: (v: string) => void; suffix?: string; wide?: boolean }) {
  return (
    <label className={cn("flex flex-col gap-1 text-xs text-ink-2", wide && "col-span-2")}>
      {label}
      <span className="flex h-8 items-center rounded-md border bg-background px-2 focus-within:ring-2 focus-within:ring-ring/50">
        <input value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" className="w-full min-w-0 bg-transparent text-sm text-foreground outline-none num" />
        {suffix && <span className="pl-1 text-[11px] text-ink-3">{suffix}</span>}
      </span>
    </label>
  );
}

function RuleView({ d }: { d: RuleData }) {
  const s = useCard();
  const p = d.position;
  const k = d.draft.kind;
  const st = d.draft.settings;
  const str = (x: unknown) => (x == null ? "" : String(x));
  const [form, setForm] = useState({
    fallsTo: str(st.fallsTo),
    risesTo: str(st.risesTo),
    bufferPct: str(st.bufferPct ?? ""),
    stopAt: str(st.alsoExit ? st.alsoExitAt : ""),
    trailPct: str(st.trailPct ?? "3"),
    every: st.intervalS ? String(Number(st.intervalS) / 3600) : "1",
    minFees: str(st.minFeesQuote ?? ""),
    feeMode: str(st.feeMode ?? "collect"),
    payout: str(st.payout ?? "both"),
  });
  const [copied, setCopied] = useState<number | null>(null);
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
  const dirty =
    form.fallsTo !== str(st.fallsTo) ||
    form.risesTo !== str(st.risesTo) ||
    form.bufferPct !== str(st.bufferPct ?? "") ||
    form.stopAt !== str(st.alsoExit ? st.alsoExitAt : "") ||
    form.trailPct !== str(st.trailPct ?? "3") ||
    form.minFees !== str(st.minFeesQuote ?? "") ||
    form.feeMode !== str(st.feeMode ?? "collect") ||
    form.payout !== str(st.payout ?? "both") ||
    form.every !== (st.intervalS ? String(Number(st.intervalS) / 3600) : "1");
  const sound = !d.draft.problems.length;
  const q = p.quoteSymbol;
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
            {p.pair} · {p.price != null ? `${fmtPrice(p.price)} ${q}` : ""}
          </span>
        </>
      }
    >
      <p className={cn("rounded-lg px-3 py-2.5 text-sm", sound ? "bg-signal-soft text-foreground" : "bg-muted text-ink-2")}>{d.draft.words}</p>
      {!!d.draft.problems.length && (
        <ul className="flex flex-col gap-0.5 text-xs text-down">
          {d.draft.problems.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2">
        {k === "exit" && (
          <>
            <Field label={`Falls to (${q})`} value={form.fallsTo} onChange={put("fallsTo")} />
            <Field label={`Rises to (${q})`} value={form.risesTo} onChange={put("risesTo")} />
          </>
        )}
        {k === "keep" && (
          <>
            <Field label="Past an edge by" value={form.bufferPct} onChange={put("bufferPct")} suffix="%" />
            <Field label={`Also stop-loss at (${q})`} value={form.stopAt} onChange={put("stopAt")} />
          </>
        )}
        {k === "trailing" && <Field label="Turn from its best" value={form.trailPct} onChange={put("trailPct")} suffix="%" />}
        {k === "fees" && (
          <>
            <Field label="Every" value={form.every} onChange={put("every")} suffix="h" />
            <Field label={`Only if worth (${q})`} value={form.minFees} onChange={put("minFees")} />
            <div className="col-span-2 inline-flex self-start rounded-md bg-muted p-0.5 text-xs">
              {(["collect", "compound"] as const).map((m) => (
                <button key={m} type="button" onClick={() => put("feeMode")(m)} className={cn("rounded-[5px] px-2.5 py-1", form.feeMode === m ? "bg-card shadow-sm" : "text-ink-3")}>
                  {m === "collect" ? "Collect to wallet" : "Compound"}
                </button>
              ))}
            </div>
          </>
        )}
        {(k === "exit" || k === "trailing") && (
          <div className="col-span-2 flex items-center gap-2 text-xs text-ink-2">
            Pay out in
            <span className="inline-flex rounded-md bg-muted p-0.5">
              {(["both", "quote", "base"] as const).map((m) => (
                <button key={m} type="button" onClick={() => put("payout")(m)} className={cn("rounded-[5px] px-2 py-0.5", form.payout === m ? "bg-card shadow-sm" : "text-ink-3")}>
                  {m === "both" ? "Both" : m === "quote" ? p.quoteSymbol : p.baseSymbol}
                </button>
              ))}
            </span>
          </div>
        )}
      </div>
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
          {d.steps.map((st2, i) => (
            <div key={i} className="flex items-start gap-2 rounded-lg border px-3 py-2">
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] num">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{st2.title}</span>
                <span className="block text-xs text-ink-2">{st2.why}</span>
              </span>
              <button
                type="button"
                aria-label="Copy the transaction"
                onClick={() => void navigator.clipboard?.writeText(JSON.stringify(st2.tx, null, 2)).then(() => setCopied(i))}
                className="rounded-md p-1 text-ink-3 hover:bg-muted"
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
function LoopView({ d }: { d: LoopData }) {
  const [now, setNow] = useState(() => Date.now());
  const [pressing, setPressing] = useState<"idle" | "sending" | "following">("idle");
  const [last, setLast] = useState<LoopRowV | null>(d.last);
  const [st, setSt] = useState(d.state);
  const [msg, setMsg] = useState<string | null>(null);
  const [nextAt, setNextAt] = useState(d.nextAt);
  const [used, setUsed] = useState(d.usedToday);
  /** a press made in this card (its latency is the headline; an older one is labelled with its age) */
  const [mine, setMine] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = nextAt ? Math.max(0, Math.ceil((nextAt - now) / 1000)) : 0;
  const ready = st === "ready" || (st === "cooldown" && left === 0);

  const follow = async (id: number) => {
    setPressing("following");
    const start = Date.now();
    while (Date.now() - start < 90_000) {
      await new Promise((r) => setTimeout(r, 1200));
      const r = await fetch(`${d.api}?id=${id}`, { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (!r) continue;
      const row = r as { status: LoopRowV["status"]; latencyMs: number | null; outcome: number | null; tx: string | null; reactiveTx: string | null; callbackTx: string | null; error: string | null; at: number };
      const h = (label: string, chain: string, logo: string, hash: string | null, url: string) => (hash ? { label, chain, logo, hash, url: url + hash } : null);
      const baseLogo = d.last?.swap?.logo ?? `${d.frame.app}/logos/base.svg`;
      setLast({
        id,
        status: row.status,
        at: row.at,
        latencyMs: row.latencyMs,
        outcome: row.outcome,
        swap: h("Swap", "Base Sepolia", baseLogo, row.tx, "https://base-sepolia.blockscout.com/tx/"),
        reaction: h("Reaction", "Lasna", `${d.frame.app}/logos/reactive-mark.svg`, row.reactiveTx, "https://lasna.reactscan.net/tx/"),
        callback: h("Callback", "Base Sepolia", baseLogo, row.callbackTx, "https://base-sepolia.blockscout.com/tx/"),
        error: row.error,
      });
      if (row.status === "done" || row.status === "failed") break;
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
      setLast({ id: r.loop.id as number, status: "sending", at: Date.now(), latencyMs: null, outcome: null, swap: null, reaction: null, callback: null, error: null });
      app.updateModelContext({ content: [{ type: "text", text: "The person pressed Run it now on the Tsuneni live loop: the swap is sent; the card follows the reaction and the callback." }] }).catch(() => {});
      return follow(r.loop.id as number);
    }
    setPressing("idle");
    const c = r?.condition as string | undefined;
    const words: Record<string, string> = {
      "ip-capped": `Your network has used its ${d.limits.perIpPerDay} presses today. Watch the next one in the demo wallet.`,
      capped: "Today's presses are used. It opens again tomorrow (UTC).",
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

  const sentence =
    pressing === "sending"
      ? "Sending the swap…"
      : pressing === "following"
        ? last?.reaction
          ? "Reactive reacted: waiting for the callback…"
          : "Swap sent: waiting for Reactive's Watcher…"
        : st === "capped"
          ? "Today's presses are used; it opens again tomorrow (UTC)."
          : st === "low-fuel"
            ? "Paused: the Watcher keeps its fuel for everyone's rules."
            : st === "off"
              ? "Off on this deployment."
              : st === "busy"
                ? "A press is on its way now."
                : !ready
                  ? `Ready again in ${left} s.`
                  : "Press it: the swap moves a pool's price out of a demo position's range, and the rule re-ranges it on-chain.";
  const done = last?.status === "done" && last.latencyMs != null;
  return (
    <Frame
      d={d}
      title="The live loop"
      footer={
        <>
          <span className="num">
            {used} of {d.cap} today · pressed from your browser
          </span>
          <Ext url={d.positionUrl}>Watch it in the demo wallet</Ext>
        </>
      }
    >
      <div className="flex items-end justify-between gap-3">
        <div className="flex flex-col">
          <span className="label-micro">{done ? (mine ? "Swap → callback" : `Last press · ${ago(last!.at)}`) : "Measured median"}</span>
          <span className="num-display text-display font-medium leading-none">{done ? secs(last!.latencyMs!) : d.median ? secs(d.median.ms) : "—"}</span>
          {!done && d.median && <span className="text-[11px] text-ink-3 num">p90 {secs(d.median.p90)} · {d.median.samples} loops</span>}
        </div>
        <Button onClick={() => void press()} disabled={!ready || pressing !== "idle"}>
          {pressing !== "idle" ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
          Run it now
        </Button>
      </div>
      <p className="text-sm text-ink-2">{sentence}</p>
      {last ? <Legs swap={last.swap} reaction={last.reaction} callback={last.callback} pending={pressing === "following"} /> : <Legs swap={null} reaction={null} callback={null} />}
      {last?.status === "failed" && <p className="text-xs text-down">That press failed: {last.error ?? "the swap didn't go through"}. Nothing else moved.</p>}
      {last && last.status !== "failed" && last.outcome === 1 && <p className="text-xs text-wait">The rule skipped this time (the callback says why in the proof).</p>}
      {msg && <p className="text-xs text-ink-2">{msg}</p>}
    </Frame>
  );
}

// ── the card ──
function Loading() {
  return (
    <article className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <Skeleton className="h-3 w-28" />
      <Skeleton className="h-20" />
      <Skeleton className="h-8 w-40" />
    </article>
  );
}

function Card() {
  const s = useCard();
  const top = s.stack.at(-1);
  if (!top) {
    if (s.error) return <article className="rounded-xl border bg-card p-4 text-sm text-down">{s.error}</article>;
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
let input: Record<string, unknown> | null = null;
app.ontoolinput = ({ arguments: args }) => {
  input = (args ?? {}) as Record<string, unknown>;
  // a host that never sends the result: ask for it ourselves after a while (the arguments say which tool)
  setTimeout(() => {
    if (gotResult || !input || !canCall()) return;
    const name = "kind" in input ? "tsuneni_set_rule" : "tokenId" in input ? "tsuneni_position" : "address" in input ? "tsuneni_positions" : null;
    if (name) void ask({ name, args: input }, "push", "load");
  }, 8_000);
};
app.ontoolresult = (result) => {
  gotResult = true;
  if (result.isError || !isCard(result.structuredContent)) {
    set({ error: result.content?.find((c) => c.type === "text")?.text ?? "Tsuneni couldn't answer that." });
    return;
  }
  set({ stack: [{ data: result.structuredContent, call: callFor(result.structuredContent) }], error: null, waiting: false });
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
