// Every screen of the bot: what it says, its picture and its buttons, in the app's words and numbers (read from the
// app's own connector). Callback data is versioned ("v1:…") and stays under Telegram's 64 bytes; a tap on an old
// screen whose data no longer parses gets a fresh Home. Pictures carry the numbers; captions carry them again.
import { InlineKeyboard } from "grammy";
import { type ActionV, type PositionV, type RuleRowV, type RuleV, account, activity, loop, position, positions, rules, watcher, week, why } from "./data.ts";
import { ALERT_KINDS, type AlertKind, type Chat, type Level, type Wallet, chat, mutedPositions, wallets } from "./db.ts";
import { ago, date, esc, money, pct, price, seconds, short, signed } from "./format.ts";
import { STRIP, bannerCard, homeCard, loopCard, pnlCard, positionCard, positionsCard, statusCard, stripCard } from "./render/cards.ts";
import type { Tone } from "./render/draw.ts";
import { type Panel, type Pic, grid, pager, picKey } from "./ui.ts";
import { APP_URL, DEMO_WALLET, DOCS_URL, MODE, TESTNET, chainName, startLink } from "./words.ts";

export const MODE_NAME = TESTNET ? "Testnet" : "Mainnet beta";
export const CHAIN_ID: Record<"b" | "u", number> = TESTNET ? { b: 84532, u: 1301 } : { b: 8453, u: 130 };
export const chainCode = (key: "base" | "unichain") => (key === "base" ? "b" : "u");
export const chainKeyOf = (c: string) => (c === "u" ? "unichain" : "base");

/** A screen of words gets a strip with its own numbers (render/cards.ts stripCard), so every screen is a picture and a
 *  tap edits the one pinned panel in place. */
const strip = (title: string, big: string, sub?: string, chips: [string, Tone][] = []): Pic => ({
  key: picKey("strip", title, big, sub, chips),
  size: STRIP,
  draw: () => stripCard({ title, big, sub, chips }),
});
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ── who the chat is looking at ──────────────────────────────────────────────────────────────────────────────────────

export const labelOf = (w: Wallet) => w.label ?? (w.address === DEMO_WALLET ? "Demo wallet" : w.linked ? "Your wallet" : short(w.address));

export async function viewer(chatId: number) {
  const [c, ws] = await Promise.all([chat(chatId), wallets(chatId)]);
  const active = ws.find((w) => w.address === c.active) ?? ws[0] ?? null;
  return { chat: c, wallets: ws, active, label: active ? labelOf(active) : "" };
}

/** A time in the person's own clock when they told it, else UTC (said). */
export function clock(ms: number, tz: number | null): string {
  const d = new Date(ms + (tz ?? 0) * 60_000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}${tz == null ? " UTC" : ""}`;
}
export const localHour = (utcHour: number, tz: number | null) => (((utcHour + Math.round((tz ?? 0) / 60)) % 24) + 24) % 24;
export const utcHourOf = (localH: number, tz: number | null) => (((localH - Math.round((tz ?? 0) / 60)) % 24) + 24) % 24;
const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

const updated = (c: Chat) => `Updated ${clock(Date.now(), c.tz)}${TESTNET ? " · Testnet pool prices" : ""}`;
const RULE_MARK: Record<string, string> = { signal: "🟢", wait: "🟡", down: "🔴", muted: "⏸" };
const ruleMark = (r: RuleV) => (r.needsYou ? "🔴" : (RULE_MARK[r.tone] ?? "·"));
const ACT_MARK: Record<ActionV["outcome"], string> = { done: "✅", skipped: "⏭", failed: "✖️", unknown: "❔" };
const when = (ms: number, tz: number | null) => (Date.now() - ms < 86_400_000 ? clock(ms, tz) : date(ms));
const posState = (p: PositionV) => (p.closed ? "⚪ closed" : p.inRange ? "🟢 in range" : "🔴 <b>out of range</b>");
/** A rule's next trigger as its price and how far away it is: "3,190.7 USDC (−0.4%)". */
const nextOf = (r: RuleV) => {
  if (!r.next) return null;
  const [at, away] = r.next.replace(/\u00a0/g, " ").split(" · ");
  return { at: at!, away: away ?? null, text: `${at}${away ? ` (${away})` : ""}` };
};
/** The next trigger after the rule's words, without saying a price twice (matched on the bare number). */
const nextBit = (r: RuleV) => {
  const n = nextOf(r);
  if (!n) return "";
  const bare = n.at.split(" ")[0]!;
  return r.words.replace(/\u00a0/g, " ").includes(bare) ? (n.away ? ` · ${esc(n.away)} away` : "") : ` · next ${esc(n.text)}`;
};
/** A rule's words after its name, without repeating the verb: "Re-ranges if WETH goes past…" → "if WETH goes past…". */
const when_ = (words: string) => words.replace(/^[A-Z][a-z-]+s (if|when|at|every|once) /, "$1 ");
/** In lists the mode is already said: "Base", not "Base Sepolia". */
const chainShort = (name: string) => name.replace(/ Sepolia$/, "");
/** For buttons: "Base", "Uni". */
const chainTag = (name: string) => (name.startsWith("Unichain") ? "Uni" : name.split(" ")[0]!);
/** Which side an out-of-range position left by: the nearer edge (an inverted pair's edge tick reads as the other end's price). */
const sideOf = (p: PositionV) => (p.price == null || p.low == null || p.high == null ? null : Math.abs(p.price - p.low) <= Math.abs(p.price - p.high) ? "below" : "above");
/** An action's title in plain words: a skipped order's "bound" is its price limit; a re-range's is the drift limit. */
const actTitle = (a: ActionV, dropSkipped = false) => {
  const t = a.title.replace("past your bound", /^Token order/.test(a.detail) ? "past your order's limit" : "past the drift limit");
  return dropSkipped ? t.replace(/^Skipped · /, "") : t;
};
/** Rule names short enough for a button. */
const shortRule = (name: string) => (name === "Keep in range" ? "Keep" : name);
const link = (url: string, label: string) => `<a href="${esc(url)}">${esc(label)}</a>`;

/** A position's id as a link that opens its screen in this chat. */
const idLink = (chainKey: "base" | "unichain", tokenId: string) => `<a href="${startLink(`p_${chainCode(chainKey)}_${tokenId}`)}">#${tokenId}</a>`;

/** What needs the person first, across positions and rules (the home's ⚠️ block and its Fix button). */
function needs(ps: PositionV[], rs: RuleRowV[] | null, accountUrl: string) {
  const list: { line: string; fix: { label: string; url: string } }[] = [];
  for (const p of ps.filter((x) => x.needsYou))
    list.push({ line: `🔴 ${idLink(p.chainKey, p.tokenId)} ${esc(chainShort(p.chainName))} · out${sideOf(p) ? `, ${sideOf(p)}` : ""}, no rule on it`, fix: { label: `＋ Keep #${p.tokenId} in range ↗`, url: `${p.url}?add=keep` } });
  for (const r of (rs ?? []).filter((x) => x.needsYou))
    list.push({
      line: `🔴 ${r.tokenId ? `${idLink(r.chainKey, r.tokenId)} ` : ""}${esc(chainShort(r.chainName))} · ${esc(r.name)}: ${esc(r.needsYou!)}`,
      fix: { label: `⚠️ Fix ${shortRule(r.name)}${r.tokenId ? ` on #${r.tokenId}` : ""} ↗`, url: r.positionUrl ?? accountUrl },
    });
  return list;
}

/** When Tsuneni can't be read: the screen says so and offers the same tap again. */
export function trouble(e: unknown, again: string): Panel {
  const raw = String((e as Error)?.message ?? e);
  const why = /index/i.test(raw) ? "Tsuneni's index didn't answer." : /timeout|abort/i.test(raw) ? "Tsuneni took too long to answer." : "Tsuneni's app didn't answer.";
  return {
    pic: strip("Status", "Can't read Tsuneni right now", `${why} Try again in a moment.`),
    text: `⚠️ <b>I can't read Tsuneni right now.</b>\n${why} Try again in a moment.\n\nYour rules keep running on-chain: they don't need me.`,
    kb: new InlineKeyboard().text("🔄 Try again", again).primary().row().text("📡 Status", "v1:status").text("🏠 Home", "v1:home"),
  };
}

// ── Home ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** First visit, nothing followed yet: what this is, and the ways in. */
export async function welcome(): Promise<Panel> {
  const w = await why().catch(() => null);
  const median = w?.median?.ms ?? null;
  const kb = new InlineKeyboard()
    .url("🔗 Link from Tsuneni ↗", `${APP_URL}/settings#telegram`)
    .primary()
    .row()
    .text("🧪 Watch the demo wallet", "v1:demo")
    .row()
    .row()
    .text("👀 Watch an address", "v1:watch")
    .row();
  if (TESTNET) kb.text("▶️ Run the live loop", "v1:loop").row();
  kb.text("❓ How it works", "v1:help").url("Open Tsuneni ↗", APP_URL);
  return {
    pic: { key: picKey("banner", median, MODE), draw: () => bannerCard(median) },
    text: [
      "Link the wallet you use in Tsuneni (one tap from its Settings), or send me any 0x… address to watch it.",
      ...(TESTNET ? ["<i>Testnet: test funds only.</i>"] : []),
    ].join("\n"),
    kb,
  };
}

export async function home(chatId: number, o: { fresh?: boolean; note?: string } = {}): Promise<Panel> {
  const v = await viewer(chatId);
  if (!v.active) return welcome();
  const addr = v.active.address;
  const [ps, act, rs] = await Promise.all([positions(addr, o.fresh), activity(addr, o.fresh).catch(() => null), rules(addr, o.fresh).catch(() => null)]);
  const s = ps.summary;
  const last = act?.actions.find((a) => a.outcome === "done");
  const list = needs(ps.positions, rs?.rules ?? null, ps.accountUrl);
  const others = v.wallets.length - 1;
  const ruleCount = rs?.rules.length ?? s.watching;

  // PnL across the positions with a known deposit: % of what went in, since the first deposit
  const known = ps.positions.filter((p) => p.pnl && p.quoteSymbol === s.quote);
  const deposited = known.reduce((n, p) => n + p.pnl!.deposited, 0);
  const pnlPct = s.pnl != null && deposited > 0 ? (s.pnl / deposited) * 100 : null;
  const since = known.length ? Math.min(...known.map((p) => p.pnl!.since)) : null;
  const lastBit = last ? ` · ${link(last.proofUrl, `last acted ${ago(last.at)}${last.latencyMs != null ? ` in ${seconds(last.latencyMs).replace(/\u00a0/g, " ")}` : ""}`)}` : "";
  const lines = [
    `<b>${esc(v.label)}</b> · <code>${short(addr)}</code>${v.active.linked ? "" : " · watching"}${others > 0 ? ` · +${others} wallet${others === 1 ? "" : "s"}` : ""}`,
    ...(o.note ? ["", o.note] : []),
    "",
    ...(s.open ? [`<b>Value</b> ${money(s.value)} ${esc(s.quote)}${s.pnl != null ? ` · <b>PnL</b> ${signed(s.pnl)} ${esc(s.quote)}${pnlPct != null ? ` (${pct(pnlPct)})` : ""}${since ? ` since ${date(since)}` : ""}` : ""}`] : []),
    s.open ? `<b>Positions</b> ${s.open} · ${s.open - s.outOfRange} in range${s.outOfRange ? ` · <b>${s.outOfRange} out</b>` : ""}` : "<b>Positions</b> none open",
    `<b>Rules</b> ${s.watching} watching${lastBit}`,
    ...(v.chat.pausedUntil ? [`🔕 Muted ${v.chat.pausedUntil - Date.now() > 365 * 86_400_000 ? "until you unmute" : `until ${clock(v.chat.pausedUntil, v.chat.tz)}`}: alerts arrive without sound`] : []),
    ...(list.length
      ? [
          "",
          `⚠️ <b>${list.length === 1 ? "Needs you" : `${list.length} need you`}</b>`,
          ...list.slice(0, 3).map((n) => n.line),
          ...(list.length > 3 ? [`…and ${list.length - 3} more, first in ${`<a href="${startLink("positions")}">Positions</a>`}`] : []),
        ]
      : []),
    ...(ps.partial ? ["", `ⓘ ${esc(ps.partial)}`] : []),
    "──────",
    updated(v.chat),
  ];

  const kb = new InlineKeyboard();
  if (list[0]) kb.url(list[0].fix.label, list[0].fix.url).danger().row();
  kb.text(`📈 Positions · ${s.open}`, "v1:pos:0").text(`⚡ Rules · ${ruleCount}`, "v1:rules:0").row();
  kb.text("🧾 Activity", "v1:act:0:a").text(`👛 Wallets · ${v.wallets.length}`, "v1:w").row();
  kb.text("⚙️ Settings", "v1:set").text("📡 Status", "v1:status").row();
  if (!s.open && TESTNET) kb.url("🧪 Try it on Testnet ↗", ps.tryUrl).row();
  kb.url("Open Tsuneni ↗", ps.accountUrl).primary().row();
  kb.text("🔄 Refresh", "v1:home:r").text(v.chat.pausedUntil ? "🔔 Unmute" : "🔕 Mute", v.chat.pausedUntil ? "v1:mute:0" : "v1:mute");

  const shown = ps.positions.slice(0, 2);
  return {
    pic: { key: picKey("home", v.label, addr, s, shown), draw: () => homeCard({ ...ps, positions: shown }, v.label) },
    text: lines.join("\n"),
    kb,
  };
}

// ── Positions ────────────────────────────────────────────────────────────────────────────────────────────────────

const PER_PAGE = 4;

export async function positionsPanel(chatId: number, page: number, fresh = false): Promise<Panel> {
  const v = await viewer(chatId);
  if (!v.active) return welcome();
  const ps = await positions(v.active.address, fresh);
  const pages = Math.max(1, Math.ceil(ps.positions.length / PER_PAGE));
  const at = Math.min(Math.max(0, page), pages - 1);
  const rows = ps.positions.slice(at * PER_PAGE, at * PER_PAGE + PER_PAGE);
  const muted = await mutedPositions(chatId);

  if (!rows.length) {
    const kb = new InlineKeyboard();
    if (TESTNET) kb.url("🧪 Try it on Testnet ↗", ps.tryUrl).primary().row();
    kb.url("Open Tsuneni ↗", ps.accountUrl).row().text("🏠 Home", "v1:home");
    return { pic: strip(`Positions · ${v.label}`, "No open positions", short(v.active.address)), text: `<b>Positions</b> · ${esc(v.label)}\n\nNo open positions in <code>${short(v.active.address)}</code>.${TESTNET ? "\n🧪 Try it on Testnet opens one with its rules, no wallet needed." : ""}`, kb };
  }

  const s = ps.summary;
  const lines = [`<b>Positions</b> · ${esc(v.label)} · ${s.open}${pages > 1 ? ` · page ${at + 1} of ${pages}` : ""}`];
  for (const p of rows) {
    const range = p.low != null && p.high != null ? ` ${price(p.low)}–${price(p.high)}` : "";
    const first = p.rules.find((r) => r.next);
    const n = first ? nextOf(first) : null;
    const rulesBit = p.needsYou ? "no rule" : n ? `⚡ ${esc(first!.name)} acts at ${esc(n.text)}` : p.watching ? `⚡ ${p.watching} rule${p.watching === 1 ? "" : "s"}` : "no rules";
    lines.push(
      "",
      `${p.needsYou ? "⚠️" : p.inRange ? "🟢" : "🔴"} <b>#${p.tokenId}</b> · ${esc(p.pair.replace(/ /g, ""))} · ${esc(chainShort(p.chainName))} · ${p.closed ? "closed" : p.inRange ? `in range${range}` : `<b>out${sideOf(p) ? `, ${sideOf(p)}` : ""}</b>${range}`}`,
      `${p.value != null ? `${money(p.value)} ${esc(p.quoteSymbol)}` : "—"} · ${p.pnl ? `PnL ${signed(p.pnl.amount)}${p.pnl.pct != null ? ` (${pct(p.pnl.pct)})` : ""}` : "PnL —"} · ${rulesBit}${muted.has(`${p.chainId}:${p.tokenId}`) ? " · 🔕" : ""}`,
    );
  }
  lines.push("──────", `Total ${money(s.value)} ${esc(s.quote)}${s.pnl != null ? ` · PnL ${signed(s.pnl)}` : ""} · ${updated(v.chat)}`);
  if (ps.more || ps.unread) lines.push(`More than I can read at once: all of them in ${link(ps.accountUrl, "Tsuneni")}`);

  const kb = grid(
    new InlineKeyboard(),
    rows.map((p) => [`${p.needsYou ? "⚠️ " : p.inRange ? "" : "🔴 "}#${p.tokenId} · ${chainTag(p.chainName)}`, `v1:p:${chainCode(p.chainKey)}:${p.tokenId}`] as [string, string]),
  );
  pager(kb, at, pages, (n) => `v1:pos:${n}`);
  kb.text("🔄 Refresh", `v1:pos:${at}:r`).text("🏠 Home", "v1:home");
  return { pic: { key: picKey("positions", v.label, rows, at, pages), draw: () => positionsCard(rows, at, pages, v.label) }, text: lines.join("\n"), kb };
}

export async function positionPanel(chatId: number, c: string, tokenId: string, fresh = false): Promise<Panel> {
  const v = await viewer(chatId);
  const d = await position(chainKeyOf(c), tokenId, fresh);
  const p = d.position;
  const [prices, muted] = await Promise.all([week(p), mutedPositions(chatId)]);
  const quiet = muted.has(`${p.chainId}:${p.tokenId}`);
  const last = d.actions[0] ?? null;

  // where the price sits: how far to the nearer edge in range; which side (and "just", at the edge) out of range
  const spot =
    p.price == null || p.low == null || p.high == null
      ? null
      : p.inRange
        ? (() => {
            const down = ((p.price - p.low) / p.price) * 100;
            const up = ((p.high - p.price) / p.price) * 100;
            return down <= up ? `${down.toFixed(1)}% to the lower edge` : `${up.toFixed(1)}% to the upper edge`;
          })()
        : (() => {
            // the side it left by is the nearer edge (an inverted pair's edge tick reads as the other end's price)
            const below = Math.abs(p.price - p.low) <= Math.abs(p.price - p.high);
            const gap = Math.abs(p.price - (below ? p.low : p.high)) / p.price;
            return `${gap < 0.001 ? "just " : ""}${below ? "below" : "above"} the range`;
          })();
  const lines = [
    `<b>#${p.tokenId}</b> · ${esc(p.pair)} ${esc(p.feeTier)} · ${esc(p.chainName)} · ${posState(p)}`,
    p.low != null && p.high != null ? `Range ${price(p.low)} – ${price(p.high)} ${esc(p.quoteSymbol)} · price ${p.price != null ? price(p.price) : "—"}${spot ? ` (${spot})` : ""}` : "Range —",
    ...(d.from ? [`↺ Re-ranged by its rule from #${d.from}`] : []),
    "",
    `<b>Value</b> ${p.value != null ? `${money(p.value)} ${esc(p.quoteSymbol)}` : "—"}${p.fees != null && p.fees > 0 ? ` · fees waiting ${p.fees < 0.01 ? "&lt;0.01" : money(p.fees)} ${esc(p.quoteSymbol)}` : ""}`,
    `<b>PnL</b> ${p.pnl ? `${signed(p.pnl.amount)} ${esc(p.quoteSymbol)}${p.pnl.pct != null ? ` (${pct(p.pnl.pct)})` : ""} since ${date(p.pnl.since)}` : "shows once its deposit is indexed"}`,
    "",
    p.rules.length ? "<b>Rules</b>" : "<b>No rules</b>: nothing acts on it.",
    ...p.rules.map((r) => `${ruleMark(r)} ${esc(r.name)} ${esc(when_(r.words))}${nextBit(r)}${r.needsYou ? `\n   ⚠️ ${esc(r.needsYou)}` : ""}`),
    ...(!p.approved && p.rules.length ? ["⚠️ Tsuneni isn't allowed on this position, so its rules skip until you allow it again."] : []),
    ...(last
      ? [
          "",
          `<b>Last</b> ${ACT_MARK[last.outcome]} ${esc(actTitle(last))} · ${esc(last.detail)}${last.latencyMs != null ? ` · ${seconds(last.latencyMs)}` : ""} · ${ago(last.at)}`,
          [last.swap && link(last.swap.url, "Swap"), last.reaction && link(last.reaction.url, "Reactive"), link(last.callback.url, "Callback"), link(last.proofUrl, "proof")].filter(Boolean).join(" · "),
        ]
      : []),
    ...(quiet ? ["🔕 Its alerts arrive without sound."] : []),
    "──────",
    updated(v.chat),
  ];

  const kb = grid(
    new InlineKeyboard(),
    p.rules.slice(0, 6).map((r) => [`${ruleMark(r)} ${r.name}`, `v1:r:${c}:${r.ruleId}:${p.tokenId}`] as [string, string]),
  );
  if (p.needsYou) kb.url("＋ Keep it in range ↗", `${p.url}?add=keep`).primary().row();
  else if (!p.closed) kb.url("＋ Add a rule ↗", `${p.url}?add=1`).primary().row();
  if (last) kb.url("🧾 Last proof ↗", last.proofUrl);
  kb.text("📤 Share PnL", `v1:pnl:${c}:${p.tokenId}`).row();
  kb.text(quiet ? "🔔 Sound on" : "🔕 Silence", `v1:pm:${c}:${p.tokenId}`).text("🔄 Refresh", `v1:p:${c}:${p.tokenId}:r`).row();
  kb.url("Open position ↗", p.url).row();
  kb.text("← Positions", "v1:pos:0").text("🏠 Home", "v1:home");
  return {
    pic: { key: picKey("position", p, prices.length, prices.at(-1), last?.id), draw: () => positionCard(p, prices, last) },
    text: lines.join("\n"),
    kb,
  };
}

/** A position's PnL as a card to forward (a new message, the panel stays). */
export async function pnlShare(c: string, tokenId: string): Promise<Panel> {
  const d = await position(chainKeyOf(c), tokenId);
  const p = d.position;
  const done = d.actions.filter((a) => a.outcome === "done");
  const lat = done.map((a) => a.latencyMs).filter((x): x is number => x != null).sort((a, b) => a - b);
  const median = lat.length ? lat[Math.floor(lat.length / 2)]! : null;
  const range = p.low != null && p.high != null ? ` Range ${price(p.low)}–${price(p.high)} ${p.quoteSymbol}, ${p.inRange ? "in range" : "out of range"}.` : "";
  const ruleBit = p.rules.length ? ` Rules: ${p.rules.map((r) => r.name).join(", ")}.` : "";
  const line = `${p.pair} #${p.tokenId} on ${p.chainName}: ${p.pnl ? `PnL ${signed(p.pnl.amount)} ${p.quoteSymbol}${p.pnl.pct != null ? ` (${pct(p.pnl.pct)})` : ""} since ${date(p.pnl.since)}` : "PnL —"}, worth ${p.value != null ? `${money(p.value)} ${p.quoteSymbol}` : "—"}.${range}${ruleBit}${done.length ? ` ${done.length} action${done.length === 1 ? "" : "s"} by its rules${median != null ? `, median ${seconds(median)} from the swap` : ""}.` : ""}`;
  return {
    pic: { key: picKey("pnl", p, done.length, median), draw: () => pnlCard(p, done.length, median) },
    text: `${esc(line)}${TESTNET ? " Testnet." : ""}`,
    kb: new InlineKeyboard().url("Forward ↗", `https://t.me/share/url?url=${encodeURIComponent(p.url)}&text=${encodeURIComponent(line)}`).url("Open position ↗", p.url),
  };
}

// ── Rules ────────────────────────────────────────────────────────────────────────────────────────────────────────

const RULES_PER_PAGE = 8;
const GROUPS: { title: string; test: (r: RuleRowV) => boolean }[] = [
  { title: "⚠️ <b>Needs you</b>", test: (r) => !!r.needsYou },
  { title: "<b>Watching</b>", test: (r) => !r.needsYou && r.tone === "signal" },
  { title: "<b>Waiting</b>", test: (r) => !r.needsYou && r.tone === "wait" },
  { title: "<b>Paused or done</b>", test: (r) => !r.needsYou && (r.tone === "muted" || r.tone === "down") },
];
const where = (r: RuleRowV) => `${r.tokenId ? `#${r.tokenId} ` : ""}${chainShort(r.chainName)}`;

export async function rulesPanel(chatId: number, page: number, fresh = false): Promise<Panel> {
  const v = await viewer(chatId);
  if (!v.active) return welcome();
  const d = await rules(v.active.address, fresh);
  if (!d.rules.length) {
    return {
      pic: strip(`Rules · ${v.label}`, "No rules yet", "Add one on a position in Tsuneni"),
      text: `<b>Rules</b> · ${esc(v.label)}\n\nNo rules yet. Add one on a position in Tsuneni: keep it in range, exit at a price, a trailing exit, collect or compound its fees.${TESTNET ? "\n🧪 Try it on Testnet opens a position with its rules, no wallet needed." : ""}`,
      kb: (TESTNET ? new InlineKeyboard().url("🧪 Try it on Testnet ↗", APP_URL).primary().row().url("Open Tsuneni ↗", d.accountUrl) : new InlineKeyboard().url("Open Tsuneni ↗", d.accountUrl).primary()).row().text("🏠 Home", "v1:home"),
    };
  }
  const pages = Math.max(1, Math.ceil(d.rules.length / RULES_PER_PAGE));
  const at = Math.min(Math.max(0, page), pages - 1);
  const shown = d.rules.slice(at * RULES_PER_PAGE, at * RULES_PER_PAGE + RULES_PER_PAGE);
  const lines = [`<b>Rules</b> · ${esc(v.label)} · ${d.rules.length}${pages > 1 ? ` · page ${at + 1} of ${pages}` : ""}`];
  for (const g of GROUPS) {
    const rs = shown.filter(g.test);
    if (!rs.length) continue;
    lines.push("", g.title);
    for (const r of rs) {
      const n = nextOf(r);
      lines.push(`${ruleMark(r)} <b>${esc(r.name)}</b> · ${esc(where(r))} · ${r.needsYou ? `<i>${esc(r.needsYou)}</i>` : n ? `next ${esc(n.text)}` : esc(when_(r.words))}`);
    }
  }
  lines.push("──────", updated(v.chat));
  const kb = new InlineKeyboard();
  const first = d.rules.find((r) => r.needsYou);
  if (first) kb.url(`⚠️ Fix ${first.name}${first.tokenId ? ` on #${first.tokenId}` : ""} ↗`, first.positionUrl ?? d.accountUrl).danger().row();
  grid(kb, shown.map((r) => [`${ruleMark(r)} ${shortRule(r.name)}${r.tokenId ? ` #${r.tokenId}` : ""}`, `v1:r:${chainCode(r.chainKey)}:${r.ruleId}:${r.tokenId ?? "-"}`] as [string, string]));
  pager(kb, at, pages, (n) => `v1:rules:${n}`);
  kb.text("🔄 Refresh", `v1:rules:${at}:r`).text("🏠 Home", "v1:home");
  const count = (i: number) => d.rules.filter((r) => GROUPS.findIndex((g) => g.test(r)) === i).length;
  const chips = ([[`${count(0)} need${count(0) === 1 ? "s" : ""} you`, "down"], [`${count(1)} watching`, "signal"], [`${count(2)} waiting`, "wait"], [`${count(3)} paused or done`, "muted"]] as [string, Tone][]).filter((_, i) => count(i) > 0);
  return { pic: strip(`Rules · ${v.label}`, plural(d.rules.length, "rule"), undefined, chips), text: lines.join("\n"), kb };
}

export async function rulePanel(chatId: number, c: string, ruleId: string, tokenId: string): Promise<Panel> {
  const v = await viewer(chatId);
  if (!v.active) return welcome();
  const [d, acct] = await Promise.all([rules(v.active.address), account(v.active.address).catch(() => null)]);
  const r = d.rules.find((x) => chainCode(x.chainKey) === c && x.ruleId === ruleId);
  // what it did last: a position's own actions follow its re-ranges; a token rule's are in the wallet's activity
  const acted = r?.tokenId
    ? await position(r.chainKey, r.tokenId).then((x) => x.actions).catch(() => null)
    : await activity(v.active.address).then((x) => x.actions).catch(() => null);
  const tid = r?.tokenId ?? (tokenId !== "-" ? tokenId : null);
  const backs = (kb: InlineKeyboard) => {
    if (tid) kb.text(`📈 #${tid}`, `v1:p:${c}:${tid}`);
    return kb.text("← Rules", "v1:rules:0").text("🏠 Home", "v1:home");
  };
  if (!r) return { pic: strip("Rule", "Not among the rules now", "deleted, or done"), text: `That rule isn't among ${esc(v.label)}'s rules any more (deleted, or done).`, kb: backs(new InlineKeyboard()) };
  const paused = /paus/i.test(r.state);
  // its gas budget: the Executor on its chain holds it for this wallet (about 0.000004 ETH an action)
  const executor = r.key.split("-")[1]?.toLowerCase();
  const budget = acct?.budgets.find((b) => b.chainId === r.chainId && b.executor.toLowerCase() === executor);
  const wei = budget ? BigInt(budget.balance) : null;
  const budgetLine =
    wei == null
      ? null
      : `<b>Gas budget</b> for your ${esc(chainShort(r.chainName))} rules: ${(Number(wei) / 1e18).toFixed(6)} ETH · ${wei < LOW_BUDGET_WEI ? "⚠️ low: top it up in Tsuneni" : `about ${(wei / PER_ACTION_WEI).toString()} actions`}`;
  const last = acted?.find((a) => a.ruleKey === r.key) ?? null;
  const n = nextOf(r);
  const lines = [
    `${ruleMark(r)} <b>${esc(r.name)}</b> · ${r.tokenId ? `#${r.tokenId} ` : ""}${r.pair ? `${esc(r.pair)} · ` : ""}${esc(chainShort(r.chainName))} · ${esc(r.state)}`,
    `${esc(r.words)}.`,
    ...(n?.away ? [`${esc(n.away)} from here to its trigger: Reactive checks every swap in the pool.`] : []),
    ...(r.needsYou ? ["", `⚠️ <b>Needs you:</b> ${esc(r.needsYou)}`] : []),
    "",
    last
      ? `<b>Last acted</b> ${when(last.at, v.chat.tz)} · ${ACT_MARK[last.outcome]} ${esc(actTitle(last))}${last.latencyMs != null ? ` in ${seconds(last.latencyMs)}` : ""} · ${link(last.proofUrl, "proof")}`
      : "<b>Last acted</b> not yet",
    ...(budgetLine ? [budgetLine] : []),
    "",
    "<i>Edit, pause or delete it in Tsuneni, where you sign: I can't change rules.</i>",
  ];
  const kb = new InlineKeyboard();
  const base = r.positionUrl;
  if (base) {
    kb.url(r.needsYou ? "⚠️ Fix it in Tsuneni ↗" : "✏️ Edit in Tsuneni ↗", r.needsYou ? base : `${base}?rule=${r.ruleId}&do=edit`)
      .style(r.needsYou ? "danger" : "primary")
      .row();
    kb.url(paused ? "▶️ Resume ↗" : "⏸ Pause ↗", `${base}?rule=${r.ruleId}&do=${paused ? "resume" : "pause"}`).url("🗑 Delete ↗", `${base}?rule=${r.ruleId}&do=delete`).row();
  } else kb.url("Open in Tsuneni ↗", d.accountUrl).primary().row();
  const tone: Tone = r.needsYou ? "down" : paused || r.tone === "muted" || r.tone === "down" ? "muted" : r.tone === "wait" ? "wait" : "signal";
  const pic = strip(`Rule · ${r.tokenId ? `#${r.tokenId} · ` : ""}${chainShort(r.chainName)}`, r.name, n?.away ? `${n.away} to its trigger` : undefined, [[r.needsYou ? "Needs you" : r.state, tone]]);
  return { pic, text: lines.join("\n"), kb: backs(kb) };
}

// ── Activity ─────────────────────────────────────────────────────────────────────────────────────────────────────

const ACT_PER_PAGE = 8;
const FILTERS: Record<string, { label: string; test: (a: ActionV) => boolean }> = {
  a: { label: "All", test: () => true },
  d: { label: "Acted", test: (a) => a.outcome === "done" },
  s: { label: "Skipped", test: (a) => a.outcome === "skipped" },
  f: { label: "Failed", test: (a) => a.outcome === "failed" },
};

export async function activityPanel(chatId: number, page: number, filter: string, fresh = false): Promise<Panel> {
  const v = await viewer(chatId);
  if (!v.active) return welcome();
  const f = FILTERS[filter] ? filter : "a";
  const d = await activity(v.active.address, fresh);
  const list = d.actions.filter(FILTERS[f]!.test);
  const pages = Math.max(1, Math.ceil(list.length / ACT_PER_PAGE));
  const at = Math.min(Math.max(0, page), pages - 1);
  const shown = list.slice(at * ACT_PER_PAGE, at * ACT_PER_PAGE + ACT_PER_PAGE);
  const lines = [
    `<b>Activity</b> · ${esc(v.label)} · ${d.total} action${d.total === 1 ? "" : "s"}${d.median != null ? ` · this wallet's median ${seconds(d.median)} from the swap` : ""}`,
    `<i>Newest first${f !== "a" ? `, ${FILTERS[f]!.label.toLowerCase()} only` : ""} · the last ${d.actions.length} here, all ${d.total} in Tsuneni</i>`,
    "",
  ];
  if (!shown.length) lines.push(d.actions.length ? "Nothing of that kind in the latest actions." : "Nothing yet: when a rule acts, it shows here with its proof.");
  for (const a of shown)
    lines.push(
      `${ACT_MARK[a.outcome]} ${when(a.at, v.chat.tz)} · <b>${esc(actTitle(a, f === "s"))}</b> · ${esc(a.detail)} · ${esc(chainShort(chainName(a.chainId)))}${a.latencyMs != null ? ` · ${seconds(a.latencyMs)}` : ""} · ${link(a.proofUrl, "proof")}`,
    );
  lines.push("──────", updated(v.chat));
  const kb = new InlineKeyboard();
  grid(kb, Object.entries(FILTERS).map(([k, x]) => [k === f ? `✅ ${x.label}` : x.label, `v1:act:0:${k}`] as [string, string]));
  pager(kb, at, pages, (n) => `v1:act:${n}:${f}`);
  kb.url("All of it in Tsuneni ↗", d.accountUrl).row();
  kb.text("🔄 Refresh", `v1:act:${at}:${f}:r`).text("🏠 Home", "v1:home");
  const n = (o: ActionV["outcome"]) => d.actions.filter((a) => a.outcome === o).length;
  const chips = ([[`${n("done")} acted`, "up"], [`${n("skipped")} skipped`, "wait"], [`${n("failed")} failed`, "down"]] as [string, Tone][]).filter(([l]) => !l.startsWith("0 "));
  const pic = strip(`Activity · ${v.label}`, plural(d.total, "action"), `of the latest ${d.actions.length}${d.median != null ? ` · median ${seconds(d.median)}` : ""}`, chips);
  return { pic, text: lines.join("\n"), kb };
}

// ── Wallets ──────────────────────────────────────────────────────────────────────────────────────────────────────

export async function walletsPanel(chatId: number): Promise<Panel> {
  const v = await viewer(chatId);
  const lines = [
    `<b>Wallets</b> · ${v.wallets.length} of 5`,
    "⭐ on Home · 🔗 linked from Tsuneni, every alert · 👀 watching, alerts when its rules act. Tap a name to show it on Home.",
    "",
  ];
  const kb = new InlineKeyboard();
  for (const w of v.wallets) {
    const on = w.address === v.active?.address;
    const named = labelOf(w) !== short(w.address);
    lines.push(`${on ? "⭐" : w.linked ? "🔗" : "👀"} ${named ? `<b>${esc(labelOf(w))}</b> · ` : ""}<code>${short(w.address)}</code>${on ? (w.linked ? " · 🔗" : " · 👀") : ""}`);
    kb.text(`${on ? "⭐ " : ""}${labelOf(w)}`, `v1:w:${w.address}:use`).text("⋯ Manage", `v1:w:${w.address}:m`).row();
  }
  if (!v.wallets.length) lines.push("None yet.");
  if (v.wallets.length < 5) kb.text("＋ Watch another address", "v1:watch").row();
  else lines.push("", "5 of 5: to watch another, stop one first (⋯ Manage).");
  kb.url("🔗 Link from Tsuneni ↗", `${APP_URL}/settings#telegram`).row();
  kb.text("🏠 Home", "v1:home");
  const linked = v.wallets.filter((w) => w.linked).length;
  const chips = ([[`${linked} linked`, "signal"], [`${v.wallets.length - linked} watching`, "muted"]] as [string, Tone][]).filter(([l]) => !l.startsWith("0 "));
  return { pic: strip("Wallets", `${v.wallets.length} of 5`, "watched in this chat", chips), text: lines.join("\n"), kb };
}

/** One wallet: show it on Home, copy its address, rename it, stop watching it. */
export async function walletPanel(chatId: number, address: string): Promise<Panel> {
  const v = await viewer(chatId);
  const w = v.wallets.find((x) => x.address === address);
  if (!w) return walletsPanel(chatId);
  const on = w.address === v.active?.address;
  const kb = new InlineKeyboard();
  if (!on) kb.text("⭐ Show it on Home", `v1:w:${w.address}:use`).primary().row();
  kb.copyText("⧉ Copy address", w.address).text("✏️ Rename", `v1:w:${w.address}:ren`).row();
  kb.text("🗑 Stop watching", `v1:w:${w.address}:del`).row();
  kb.text("← Wallets", "v1:w").text("🏠 Home", "v1:home");
  return {
    pic: strip("Wallet", labelOf(w), short(w.address), [[w.linked ? "Linked" : "Watching", w.linked ? "signal" : "muted"], ...(on ? [["On Home", "up"] as [string, Tone]] : [])]),
    text: `${on ? "⭐ " : ""}<b>${esc(labelOf(w))}</b>\n<code>${w.address}</code>\n${w.linked ? "Linked from Tsuneni: every alert kind." : "Watching: alerts when its rules act."}${on ? "\nHome shows this one." : ""}`,
    kb,
  };
}

export async function unfollowAsk(chatId: number, address: string): Promise<Panel> {
  const w = (await wallets(chatId)).find((x) => x.address === address);
  const name = w ? labelOf(w) : short(address);
  return {
    pic: strip("Wallets", "Stop watching?", name === short(address) ? name : `${name} · ${short(address)}`),
    text: `Stop watching ${name === short(address) ? `<code>${name}</code>` : `<b>${esc(name)}</b> (<code>${short(address)}</code>)`}? Its alerts stop. Its rules keep running in Tsuneni.`,
    kb: new InlineKeyboard().text("Stop watching", `v1:w:${address}:delok`).danger().text("Cancel", "v1:w"),
  };
}

export function watchAsk(address: string): Panel {
  return {
    pic: strip("Watch", short(address), "Read-only: watching can't touch anything"),
    text: `Watch <code>${address}</code>?\nI'll show its positions and rules and tell you when its rules act. Read-only: watching can't touch anything.`,
    kb: new InlineKeyboard().text("👀 Watch it", `v1:watch:${address.toLowerCase()}`).primary().text("Cancel", "v1:home"),
  };
}

// ── Settings ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const KIND_LABEL: Record<AlertKind, string> = {
  acted: "Acted",
  skipped: "Skipped",
  needs: "Needs you",
  budget: "Low budget",
  out: "Out of range",
  back: "Back in range",
  edge: "Near the edge",
  trigger: "Near a trigger",
  moves: "Moves",
  digest: "Daily summary",
};
const MARK: Record<Level, string> = { on: "✅", silent: "🔕", off: "⬜" };
export const NEXT_LEVEL: Record<Level, Level> = { on: "silent", silent: "off", off: "on" };
export const NEAR_STEPS = [1, 2, 5];

export async function settingsPanel(chatId: number): Promise<Panel> {
  const { chat: c, wallets: ws } = await viewer(chatId);
  const L = (k: AlertKind): [string, string] => [`${MARK[c.levels[k]]} ${KIND_LABEL[k]}`, `v1:set:${k}`];
  const kb = new InlineKeyboard();
  const head = (t: string) => kb.disabled(`— ${t} —`).row();
  head("Your rules");
  grid(kb, [L("acted"), L("skipped"), L("needs"), L("budget")]);
  head("Your positions");
  grid(kb, [L("out"), L("back"), L("edge"), L("trigger"), [`✎ Near: ${c.near}%`, "v1:near"], L("moves")]);
  head("When");
  grid(kb, [L("digest"), [`✎ at ${c.dailyHour != null ? hh(localHour(c.dailyHour, c.tz)) : "09:00"}`, "v1:dg"]]);
  grid(kb, [[`${c.quiet ? "✅" : "⬜"} Quiet 22–07`, "v1:qh"], [`🕐 ${c.tz == null ? "Your time" : clock(Date.now(), c.tz)}`, "v1:tz"]]);
  head("You");
  grid(kb, [[`👛 Wallets · ${ws.length}`, "v1:w"], ["🗑 Forget me", "v1:forget"]]);
  kb.text("❓ Help", "v1:help").text("🏠 Home", "v1:home");
  const lv = (l: Level) => ALERT_KINDS.filter((k) => c.levels[k] === l).length;
  const chips = ([[`${lv("on")} with sound`, "up"], [`${lv("silent")} silent`, "muted"], [`${lv("off")} off`, "muted"]] as [string, Tone][]).filter(([l]) => !l.startsWith("0 "));
  return {
    pic: strip("Settings", "What I send you", c.quiet ? "quiet 22–07" : undefined, chips),
    text: ["<b>Settings</b> · what I send you", "✅ with sound · 🔕 silent · ⬜ off. Tap to change.", `🕐 is your clock (${c.tz == null ? "not set" : clock(Date.now(), c.tz)}): times, quiet hours and the summary use it.`].join("\n"),
    kb,
  };
}

/** "What time is it where you are?": Telegram doesn't tell a bot your time zone, so the time you tap sets it. Most zones
 *  are whole hours from UTC; India, Iran, Nepal, central Australia and Newfoundland are not, so their minutes are a tap away. */
export function tzPanel(then: string, minutes = 0): Panel {
  const now = Date.now();
  const options: [string, string][] = [];
  for (let o = -11; o <= 12; o++) {
    const offset = o * 60 + minutes; // Newfoundland is −4 h + 30, India +5 h + 30, Nepal +5 h + 45
    options.push([clock(now, offset), `v1:tz:${offset}:${then}`]);
  }
  options.sort((a, b) => a[0].localeCompare(b[0]));
  const kb = grid(new InlineKeyboard(), options, 4);
  // the same times with the minutes a half- or quarter-hour zone shows, named by those minutes (":20", ":05")
  const utcMin = new Date(now).getUTCMinutes();
  for (const m of [0, 30, 45].filter((x) => x !== minutes)) kb.text(`Times at :${String((utcMin + m) % 60).padStart(2, "0")}`, `v1:tz:h${m}:${then}`);
  kb.row().text("← Back", "v1:set");
  return {
    pic: strip("Settings", "What time is it?", "Tap the time on your clock"),
    text: "🕐 <b>What time is it where you are?</b>\nTap the time on your clock: I use it for quiet hours, the daily summary and the times I show. Minutes don't match? Tap the minutes your clock shows below.",
    kb,
  };
}

export async function digestPanel(chatId: number): Promise<Panel> {
  const c = await chat(chatId);
  const kb = grid(
    new InlineKeyboard(),
    Array.from({ length: 24 }, (_, h) => [`${c.dailyHour != null && localHour(c.dailyHour, c.tz) === h ? "✅ " : ""}${hh(h)}`, `v1:dg:${utcHourOf(h, c.tz)}`] as [string, string]),
    4,
  );
  kb.text("Off", "v1:dg:off").text("← Back", "v1:set");
  return {
    pic: strip("Settings", "Daily summary", c.dailyHour != null ? `at ${hh(localHour(c.dailyHour, c.tz))}${c.tz == null ? " UTC" : ""}` : "off"),
    text: `🗓 <b>Daily summary</b>\nOnce a day: your positions, value and PnL, what your rules did in the last 24 hours, and what needs you.\nPick the hour${c.tz == null ? " (UTC: set your time in Settings to use your own clock)" : ""}.`,
    kb,
  };
}

export async function mutePanel(chatId: number): Promise<Panel> {
  const c = await chat(chatId);
  const kb = new InlineKeyboard().text("1 hour", "v1:mute:1").text("8 hours", "v1:mute:8").row();
  if (c.tz != null) kb.text("Until 08:00", "v1:mute:m8");
  kb.text("Until I unmute", "v1:mute:ever").row();
  if (c.pausedUntil) kb.text("🔔 Unmute now", "v1:mute:0").row();
  kb.text("← Home", "v1:home");
  const mutedNow = c.pausedUntil != null && c.pausedUntil > Date.now();
  const until = !mutedNow ? "Not muted" : c.pausedUntil! - Date.now() > 365 * 86_400_000 ? "Muted until you unmute" : `Muted until ${clock(c.pausedUntil!, c.tz)}`;
  return {
    pic: strip("Mute", until, "Alerts still arrive, without sound"),
    text: `🔕 <b>Mute</b>${c.pausedUntil ? ` · now until ${clock(c.pausedUntil, c.tz)}` : ""}\nWhile muted, alerts still arrive, without sound. Nothing is dropped, and your rules keep running.`,
    kb,
  };
}

export function forgetAsk(): Panel {
  return {
    pic: strip("Settings", "Forget me?", "Your rules keep running in Tsuneni"),
    text: "🗑 <b>Forget me?</b>\nI delete the wallets I watch for you, your settings and my log of what I sent you. The messages stay in this chat. Your rules keep running in Tsuneni: they don't need me.",
    kb: new InlineKeyboard().text("Forget me", "v1:forget:ok").danger().text("Cancel", "v1:set"),
  };
}

// ── Status, the live loop, help ──────────────────────────────────────────────────────────────────────────────────

export async function statusPanel(chatId: number, alertsReadAt: number): Promise<Panel> {
  const c = await chat(chatId);
  const [w, wt] = await Promise.all([why(), watcher().catch(() => null)]);
  const fuel = TESTNET ? "lREACT" : "REACT";
  const balance = wt?.balance ? Number(wt.balance) / 1e18 : null;
  const state = wt?.state ?? "unknown";
  const lines = [
    `<b>Status</b> · ${MODE_NAME}`,
    "",
    w.median ? `<b>Swap → Reactive → callback</b> p90 ${seconds(w.median.p90)}, median ${seconds(w.median.ms)}, over ${w.median.samples} loops on Base Sepolia` : "<b>Swap → Reactive → callback</b> no measured loops yet",
    ...(w.bot ? [`<b>A bot polling every ${seconds(w.bot.pollMs)}</b> on the same swaps: p90 ${seconds(w.bot.p90Ms)}, median ${seconds(w.bot.medianMs)}, and it needs a server running all day`] : []),
    `<b>Watcher</b> on Reactive ${TESTNET ? "Lasna" : "mainnet"}: ${state}${balance != null ? ` · fuel ${balance.toFixed(2)} <code>${fuel}</code>` : ""}`,
    `<b>My alerts</b> last read Tsuneni's index ${alertsReadAt ? ago(alertsReadAt) : "not yet"}`,
    "",
    "<i>I'm the messenger: your rules run on-chain without me.</i>",
    "──────",
    `Updated ${clock(Date.now(), c.tz)}`,
  ];
  const kb = new InlineKeyboard();
  if (TESTNET) kb.text("▶️ Run the live loop", "v1:loop").primary().row();
  kb.url("Live numbers ↗", w.url).url("Docs ↗", DOCS_URL).row();
  kb.text("🔄 Refresh", "v1:status").text("❓ Help", "v1:help").text("🏠 Home", "v1:home");
  const wv = { state, balance, fuel };
  return { pic: { key: picKey("status", w.median, w.bot, wv), draw: () => statusCard(w, wv) }, text: lines.join("\n"), kb };
}

const LOOP_STATE: Record<string, string> = {
  ready: "ready, one tap runs it",
  busy: "a press is on its way now",
  cooldown: "cooling down between presses",
  capped: "today's presses are used; it opens again tomorrow (UTC)",
  "low-fuel": "paused: the Watcher keeps its fuel for everyone's rules",
  off: "presses are off here. The demo wallet's rules still act on their own: watch them, or open the latest proof",
};

/** The live loop (Testnet): one press, a real swap, Reactive's reaction, the callback, with its three transactions. */
export async function loopPanel(chatId: number, o: { fresh?: boolean; note?: string; pressing?: boolean } = {}): Promise<Panel> {
  const c = await chat(chatId);
  const d = await loop(o.fresh);
  const last = d.last;
  const label = last ? `last press ${ago(last.at)}` : "no press yet";
  const hashes = last ? [last.swap && link(last.swap.url, "Swap ↗"), last.reaction && link(last.reaction.url, "Reactive ↗"), last.callback && link(last.callback.url, "Callback ↗")].filter(Boolean).join(" · ") : "";
  const lines = [
    `▶️ <b>The live loop</b> · ${esc(d.chain.name)}`,
    ...(o.note ? ["", o.note] : []),
    `Now: ${o.pressing ? "sending your press…" : LOOP_STATE[d.state]}${d.state === "off" ? "" : ` (${d.usedToday} of ${d.cap} today)`}`,
    ...(d.median ? [`Measured: median ${seconds(d.median.ms)}, p90 ${seconds(d.median.p90)} over ${d.median.samples} loops`] : []),
    ...(last
      ? [`Latest press: ${last.status === "done" ? `done in <b>${last.latencyMs != null ? seconds(last.latencyMs) : "—"}</b>` : last.status}${hashes ? ` · ${hashes}` : ""}`]
      : []),
    "──────",
    `Updated ${clock(Date.now(), c.tz)}`,
  ];
  const kb = new InlineKeyboard();
  if (d.state === "ready" && !o.pressing) kb.text("▶️ Run the live loop", "v1:loop:go").primary().row();
  else if (d.state === "cooldown" && d.nextAt) kb.text(`⏳ Next press in ${Math.max(1, Math.ceil((d.nextAt - Date.now()) / 1000))} s`, "v1:loop").row();
  else if (d.state === "off" || d.state === "capped" || d.state === "low-fuel") kb.text("🧪 Watch the demo wallet", "v1:demo").primary().row();
  if (d.proofUrl) kb.url("Latest proof ↗", d.proofUrl);
  kb.url("Demo position ↗", d.positionUrl).row();
  kb.text("🔄 Refresh", "v1:loop:r").text("🏠 Home", "v1:home");
  return { pic: { key: picKey("loop", d.last, d.median, d.position?.tokenId, d.position?.inRange), draw: () => loopCard(d, label) }, text: lines.join("\n"), kb };
}

export function helpPanel(): Panel {
  return {
    pic: strip("Help", "Always on. Nothing to run.", "Your rules run on-chain. I'm the messenger."),
    text: [
      "<b>How Tsuneni works</b>",
      "You set your own rules on your Uniswap positions in Tsuneni: keep it in range, exit at a price, a trailing exit, collect or compound its fees, move it, rebalance. Reactive Network's Watcher sees every swap in your pool and calls Tsuneni's contract back on Base or Unichain, about a second later. No bot, no server, nobody holding your position.",
      "",
      "<b>What I do</b>: show your positions, rules and what they did; tell you when a rule acts (with the swap, Reactive's reaction and the callback) or needs you; open Tsuneni at the right screen when something needs your signature.",
      "<b>What I can't do</b>: sign, move or change anything. I'll never ask for a seed phrase, a private key or a Telegram code.",
      "",
      "<b>Commands</b>",
      "/start Home · /positions · /rules · /activity · /settings · /mute · /status · /help",
      "<code>/watch 0x…</code> watch any address · <code>/unwatch 0x…</code> · /forget delete what I keep",
      "Or paste a 0x… address and I'll offer to watch it.",
      ...(TESTNET ? ["", "<i>Testnet: test funds only.</i>"] : []),
    ].join("\n"),
    kb: new InlineKeyboard().url("Docs ↗", `${DOCS_URL}/docs/guide/telegram`).url("Open Tsuneni ↗", APP_URL).row().text("🏠 Home", "v1:home"),
  };
}

// the money the Executor holds for the person's actions, per chain (Settings → gas budget in the app)
export const LOW_BUDGET_WEI = 40_000_000_000_000n; // 0.00004 ETH ≈ 10 actions: the app's own top-up line (modes/try.ts)
const PER_ACTION_WEI = LOW_BUDGET_WEI / 10n;
/** Chains where a wallet's active rules run on a budget under the line (for the "gas budget low" alert). */
export async function lowBudgets(address: string): Promise<{ chainId: number; balance: bigint }[]> {
  const a = await account(address);
  const out: { chainId: number; balance: bigint }[] = [];
  const executors = new Map<string, number>();
  for (const r of a.rules) if ([1, 3, 7].includes(r.status)) executors.set(`${r.chainId}:${r.executor.toLowerCase()}`, r.chainId);
  for (const [key, chainId] of executors) {
    const b = a.budgets.find((x) => `${x.chainId}:${x.executor.toLowerCase()}` === key);
    const bal = BigInt(b?.balance ?? "0");
    if (bal < LOW_BUDGET_WEI) out.push({ chainId, balance: bal });
  }
  return out;
}

export { ALERT_KINDS };
