// Every screen of the bot: what it says, its picture and its buttons, in the app's words and numbers (read from the
// app's own connector). Callback data is versioned ("v1:…") and stays under Telegram's 64 bytes; a tap on an old
// screen whose data no longer parses gets a fresh Home. Pictures carry the numbers; a caption adds at most a line they
// lack, and links are buttons (the rules: context/product-fidelity/surfaces/telegram.md).
import { InlineKeyboard } from "grammy";
import { type ActionV, type PositionV, type RuleRowV, type RuleV, account, activity, leaders, loop, position, positions, rules, watcher, week, why } from "./data.ts";
import { ALERT_KINDS, type AlertKind, type Chat, type Level, type Wallet, chat, mutedPositions, wallets } from "./db.ts";
import { ago, date, esc, money, pct, price, seconds, short, signed } from "./format.ts";
import { STRIP, activityCard, bannerCard, emptyBoardCard, homeCard, leadersCard, loopCard, pnlCard, positionCard, positionsCard, rulesCard, statusCard, stripCard } from "./render/cards.ts";
import type { Tone } from "./render/draw.ts";
import { type Panel, type Pic, grid, pager, picKey } from "./ui.ts";
import { APP_URL, DEMO_WALLET, DOCS_URL, MODE, RUNS_ON, TESTNET, chainName, startLink } from "./words.ts";

export const MODE_NAME = TESTNET ? "Testnet" : "Mainnet beta";
// a chain in a button's callback data is one letter (Telegram allows 64 bytes): Base b, Unichain u, Arbitrum a, Robinhood r
const CODES = { base: "b", unichain: "u", arbitrum: "a", robinhood: "r" } as const;
type ChainCode = (typeof CODES)[keyof typeof CODES];
export const CHAIN_ID: { b: number; u: number } & Partial<Record<ChainCode, number>> = TESTNET ? { b: 84532, u: 1301 } : { b: 8453, u: 130, a: 42161, r: 4663 };
export const chainCode = (key: keyof typeof CODES) => CODES[key];
export const chainKeyOf = (c: string) => ((Object.keys(CODES) as (keyof typeof CODES)[]).find((k) => CODES[k] === c) ?? "base");

/** A screen of words gets a strip with its own numbers (render/cards.ts stripCard), so every screen is a picture and a
 *  tap edits the one pinned panel in place. */
const strip = (title: string, big: string, sub?: string, chips: [string, Tone][] = [], line?: string): Pic => ({
  key: picKey("strip", title, big, sub, chips, line),
  size: STRIP,
  draw: () => stripCard({ title, big, sub, chips, line }),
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

const RULE_MARK: Record<string, string> = { signal: "🟢", wait: "🟡", down: "🔴", muted: "⏸" };
const ruleMark = (r: RuleV) => (r.needsYou ? "🔴" : (RULE_MARK[r.tone] ?? "·"));
const ACT_MARK: Record<ActionV["outcome"], string> = { done: "✅", skipped: "⏭", failed: "✖️", unknown: "❔" };
const when = (ms: number, tz: number | null) => (Date.now() - ms < 86_400_000 ? clock(ms, tz) : date(ms));
/** A rule's next trigger as its price and how far away it is: "3,190.7 USDC (−0.4%)". */
const nextOf = (r: RuleV) => {
  if (!r.next) return null;
  const [at, away] = r.next.replace(/\u00a0/g, " ").split(" · ");
  return { at: at!, away: away ?? null, text: `${at}${away ? ` (${away})` : ""}` };
};
/** In lists the mode is already said: "Base", not "Base Sepolia". */
const chainShort = (name: string) => name.replace(/ Sepolia$/, "");
/** For buttons: "Base", "Uni". */
const chainTag = (name: string) => (name.startsWith("Unichain") ? "Uni" : name.split(" ")[0]!);
/** Which side an out-of-range position left by: the nearer edge (an inverted pair's edge tick reads as the other end's price). */
const sideOf = (p: PositionV) => (p.price == null || p.low == null || p.high == null ? null : Math.abs(p.price - p.low) <= Math.abs(p.price - p.high) ? "below" : "above");
/** An action's title in plain words: a skipped order's "bound" is its price limit; a re-range's is the drift limit. */
const actTitle = (a: ActionV, dropSkipped = false) => {
  // an order's detail reads "<its name> · Buy WETH ≥ 7,260.9 · …" (the app's names: Stop loss, Buy the dip, …)
  const t = a.title.replace("past your limit", /^[^·]+ · (Buy|Sell) /.test(a.detail) ? "past your order's limit" : "past the drift limit");
  return dropSkipped ? t.replace(/^(Skipped|Failed) · /, "") : t;
};
/** Rule names for a button: the app's job names are short enough as they are. */
const shortRule = (name: string) => name;
/** What needs the person first, across positions and rules (Home's one line and its Fix button). */
function needs(ps: PositionV[], rs: RuleRowV[] | null, owing: number, accountUrl: string) {
  const list: { line: string; fix: { label: string; url: string } }[] = [];
  for (const p of ps.filter((x) => x.needsYou)) list.push({ line: `#${p.tokenId} is out of range with no rule`, fix: { label: `＋ Keep #${p.tokenId} in range ↗`, url: `${p.url}?add=keep` } });
  for (const r of (rs ?? []).filter((x) => x.needsYou))
    list.push({
      line: `${esc(r.name)}${r.tokenId ? ` on #${r.tokenId}` : ""}: ${esc(r.needsYou!)}`,
      fix: { label: `⚠️ Fix ${shortRule(r.name)}${r.tokenId ? ` on #${r.tokenId}` : ""} ↗`, url: r.positionUrl ?? accountUrl },
    });
  // gas owed where a rule runs holds back its next action (the app's "owes gas" line, settled from Home there)
  if (owing > 0) list.push({ line: `Gas owed on ${plural(owing, "contract")}`, fix: { label: "⛽ Settle the gas ↗", url: accountUrl } });
  return list;
}

/** When Tsuneni can't be read: the screen says so and offers the same tap again. */
const SCREEN: Record<string, string> = { home: "Home", pos: "Positions", p: "Position", pnl: "PnL", rules: "Rules", r: "Rule", act: "Activity", lead: "Leaders", w: "Wallets", set: "Settings", status: "Status", loop: "Live loop" };
export function trouble(e: unknown, again: string): Panel {
  const raw = String((e as Error)?.message ?? e);
  const why = /index/i.test(raw) ? "Tsuneni's index didn't answer." : /timeout|abort/i.test(raw) ? "Tsuneni took too long to answer." : "Tsuneni's app didn't answer.";
  // the picture names the screen that was asked for and says why; the caption adds only what it can't: rules don't stop
  const screen = again.split(":")[1] ?? "";
  return {
    // over a board, at a board's size, so the keyboard stays put
    pic:
      screen === "lead"
        ? { key: picKey("trouble", screen, why), draw: () => emptyBoardCard("Leaders", "Can't read Tsuneni right now", `${why} Try again in a moment.`) }
        : strip(SCREEN[screen] ?? "Tsuneni", "Can't read Tsuneni right now", `${why} Try again in a moment.`),
    text: "⚠️ Your rules keep running.",
    kb: new InlineKeyboard().text("🔄 Try again", again).primary().row().text("📡 Status", "v1:status").text("🏠 Home", "v1:home"),
  };
}

// ── Home ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** First visit, nothing followed yet: what this is, and the ways in. */
export async function welcome(): Promise<Panel> {
  const w = await why().catch(() => null);
  const median = w?.median?.ms ?? null;
  // three ways in (the demo first: it works with nothing set up); watching any address is a paste, said in the line
  const kb = new InlineKeyboard().text("🧪 See the demo wallet", "v1:demo").primary().row().url("🔗 Link my wallet ↗", `${APP_URL}/settings#telegram`);
  if (TESTNET) kb.text("▶️ Live loop", "v1:loop");
  kb.row().text("🏆 Top LPs and traders", "v1:lead:l");
  return {
    pic: { key: picKey("banner", median, MODE), draw: () => bannerCard(median) },
    text: "See the demo, link your wallet, or paste any 0x… address.",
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
  const list = needs(ps.positions, rs?.rules ?? null, s.owing ?? 0, ps.accountUrl);
  const others = v.wallets.length - 1;
  const ruleCount = rs?.rules.length ?? s.watching;
  // the picture has the value, PnL, counts and first positions: the caption says only what needs you (or that all is well)
  const status = list[0]
    ? `⚠️ <b>${list.length === 1 ? "Needs you" : `${list.length} need you`}</b> · ${list[0].line}`
    : last
      ? `✅ All good · last acted ${ago(last.at)}${last.latencyMs != null ? ` in ${seconds(last.latencyMs)}` : ""}`
      : null;
  const mutedNow = v.chat.pausedUntil != null && v.chat.pausedUntil > Date.now();
  const lines = [
    ...(o.note ? [o.note] : []),
    ...(status ? [status] : []),
    ...(mutedNow ? [`🔕 Muted ${v.chat.pausedUntil! - Date.now() > 365 * 86_400_000 ? "until you unmute" : `until ${clock(v.chat.pausedUntil!, v.chat.tz)}`}`] : []),
    ...(ps.partial ? [`ⓘ ${esc(ps.partial)}`] : []),
  ];

  const kb = new InlineKeyboard();
  if (list[0]) kb.url(list[0].fix.label, list[0].fix.url).danger().row();
  if (!s.open && TESTNET) kb.url("🧪 Try it on Testnet ↗", ps.tryUrl).primary().row();
  kb.text(`📈 Positions · ${s.open}`, "v1:pos:0").text(`⚡ Rules · ${ruleCount}`, "v1:rules:0").row();
  kb.text("🧾 Activity", "v1:act:0:a").text(`⚙️ Settings${others > 0 ? ` · ${v.wallets.length} wallets` : ""}`, "v1:set").row();
  kb.text("🏆 Leaders", "v1:lead:l").text("🔄 Refresh", "v1:home:r").url("Open Tsuneni ↗", ps.accountUrl);

  const shown = ps.positions.slice(0, 2);
  return {
    pic: { key: picKey("home", v.label, addr, s, shown, list.length), draw: () => homeCard({ ...ps, positions: shown }, v.label, list.length) },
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
    return { pic: strip(`Positions · ${v.label}`, "No open positions", short(v.active.address)), text: `<b>Positions</b> · none open`, kb };
  }

  // the picture draws each row (range, value, PnL, next trigger): the caption is the title, and a button per row
  const kb = grid(
    new InlineKeyboard(),
    rows.map((p) => [`${p.needsYou ? "⚠️ " : p.inRange ? "" : "🔴 "}#${p.tokenId} · ${chainTag(p.chainName)}${muted.has(`${p.chainId}:${p.tokenId}`) ? " 🔕" : ""}`, `v1:p:${chainCode(p.chainKey)}:${p.tokenId}`] as [string, string]),
  );
  pager(kb, at, pages, (n) => `v1:pos:${n}`);
  if (ps.more || ps.unread) kb.url("All of them in Tsuneni ↗", ps.accountUrl).row();
  kb.text("🔄 Refresh", `v1:pos:${at}:r`).text("🏠 Home", "v1:home");
  return { pic: { key: picKey("positions", v.label, rows, at, pages), draw: () => positionsCard(rows, at, pages, v.label) }, text: `<b>Positions</b> · ${ps.summary.open} open`, kb };
}

export async function positionPanel(chatId: number, c: string, tokenId: string, fresh = false): Promise<Panel> {
  const d = await position(chainKeyOf(c), tokenId, fresh);
  const p = d.position;
  const [prices, muted] = await Promise.all([week(p), mutedPositions(chatId)]);
  const quiet = muted.has(`${p.chainId}:${p.tokenId}`);
  const last = d.actions[0] ?? null;

  // the picture has the value, PnL, the week against the range, its rules and the last action's time; the caption
  // names it and says the one thing it lacks: what needs you, else how far the price is from an edge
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
            return `${gap < 0.001 ? "Just " : ""}${below ? "below" : "above"} the range`.replace(/^b|^a/, (x) => x.toUpperCase());
          })();
  const stuck = p.rules.find((r) => r.needsYou);
  const status = p.needsYou
    ? `⚠️ Out of range${sideOf(p) ? `, ${sideOf(p)}` : ""}, and no rule acts on it`
    : !p.approved && p.rules.length
      ? "⚠️ Tsuneni isn't allowed on it, so its rules skip"
      : stuck
        ? `⚠️ ${esc(stuck.name)}: ${esc(stuck.needsYou!)}`
        : [spot ? spot.charAt(0).toUpperCase() + spot.slice(1) : null, p.fees != null && p.fees > 0 ? `fees ${p.fees < 0.01 ? "&lt;0.01" : money(p.fees)} ${esc(p.quoteSymbol)} waiting` : null, d.from ? `re-ranged from #${d.from}` : null].filter(Boolean).join(" · ");
  const lines = [`<b>#${p.tokenId}</b> · ${esc(p.pair)} ${esc(p.feeTier)} · ${esc(chainShort(p.chainName))}${quiet ? " · 🔕" : ""}`, ...(status ? [status] : [])];

  const kb = grid(
    new InlineKeyboard(),
    p.rules.slice(0, 6).map((r) => [`${ruleMark(r)} ${r.name}`, `v1:r:${c}:${r.ruleId}:${p.tokenId}`] as [string, string]),
  );
  if (p.needsYou) kb.url("＋ Keep it in range ↗", `${p.url}?add=keep`).primary().row();
  else if (!p.closed) kb.url("＋ Add a rule ↗", `${p.url}?add=1`).primary().row();
  if (last) kb.url("🧾 Last proof ↗", last.proofUrl);
  kb.text("📤 Share PnL", `v1:pnl:${c}:${p.tokenId}`).row();
  kb.text(quiet ? "🔔 Sound on" : "🔕 Silence", `v1:pm:${c}:${p.tokenId}`).text("🔄 Refresh", `v1:p:${c}:${p.tokenId}:r`).url("Open ↗", p.url).row();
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
  // the card says it all; the line is what a forward carries
  const line = `${p.pair} #${p.tokenId}: ${p.pnl ? `PnL ${signed(p.pnl.amount)} ${p.quoteSymbol}${p.pnl.pct != null ? ` (${pct(p.pnl.pct)})` : ""}` : "PnL —"}${done.length ? `, ${p.rules.length ? "its" : "earlier"} rules acted ${plural(done.length, "time")}${median != null ? ` in ${seconds(median)} (median)` : ""}` : ""}${TESTNET ? " (Testnet)" : ""}`;
  return {
    pic: { key: picKey("pnl", p, done.length, median), draw: () => pnlCard(p, done.length, median) },
    text: esc(line),
    kb: new InlineKeyboard().url("Forward ↗", `https://t.me/share/url?url=${encodeURIComponent(p.url)}&text=${encodeURIComponent(line)}`).url("Open position ↗", p.url),
  };
}

// ── Rules ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Five a page so the picture's rows stay readable on a phone; the index already sorts what needs you first. */
const RULES_PER_PAGE = 5;

export async function rulesPanel(chatId: number, page: number, fresh = false): Promise<Panel> {
  const v = await viewer(chatId);
  if (!v.active) return welcome();
  const d = await rules(v.active.address, fresh);
  if (!d.rules.length) {
    return {
      pic: strip(`Rules · ${v.label}`, "No rules yet", "Add one on a position in Tsuneni"),
      text: "<b>Rules</b> · none yet",
      kb: (TESTNET ? new InlineKeyboard().url("🧪 Try it on Testnet ↗", APP_URL).primary().row().url("Open Tsuneni ↗", d.accountUrl) : new InlineKeyboard().url("Open Tsuneni ↗", d.accountUrl).primary()).row().text("🏠 Home", "v1:home"),
    };
  }
  const pages = Math.max(1, Math.ceil(d.rules.length / RULES_PER_PAGE));
  const at = Math.min(Math.max(0, page), pages - 1);
  const shown = d.rules.slice(at * RULES_PER_PAGE, at * RULES_PER_PAGE + RULES_PER_PAGE);
  const stuck = d.rules.filter((r) => r.needsYou);
  const first = stuck[0];
  const text = [
    `<b>Rules</b> · ${d.rules.length}`,
    ...(first ? [`⚠️ ${stuck.length > 1 ? `${stuck.length} need you, first ` : ""}${esc(first.name)}${first.tokenId ? ` on #${first.tokenId}` : ""}: ${esc(first.needsYou!)}`] : []),
  ].join("\n");
  const kb = new InlineKeyboard();
  if (first) kb.url(`⚠️ Fix ${shortRule(first.name)}${first.tokenId ? ` on #${first.tokenId}` : ""} ↗`, first.positionUrl ?? d.accountUrl).danger().row();
  grid(kb, shown.map((r) => [`${ruleMark(r)} ${shortRule(r.name)}${r.tokenId ? ` #${r.tokenId}` : ""}`, `v1:r:${chainCode(r.chainKey)}:${r.ruleId}:${r.tokenId ?? "-"}`] as [string, string]));
  pager(kb, at, pages, (n) => `v1:rules:${n}`);
  kb.text("🔄 Refresh", `v1:rules:${at}:r`).text("🏠 Home", "v1:home");
  return { pic: { key: picKey("rules", v.label, shown, at, pages), draw: () => rulesCard(shown, at, pages, v.label) }, text, kb };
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
  if (!r) return { pic: strip("Rule", "Not among the rules now", "deleted, or done"), text: "That rule is gone (deleted, or done).", kb: backs(new InlineKeyboard()) };
  const paused = /paus/i.test(r.state);
  // its gas budget: the Executor on its chain holds it for this wallet (about 0.000004 ETH an action)
  const executor = r.key.split("-")[1]?.toLowerCase();
  const budget = acct?.budgets.find((b) => b.chainId === r.chainId && b.executor.toLowerCase() === executor);
  const wei = budget ? BigInt(budget.balance) : null;
  const last = acted?.find((a) => a.ruleKey === r.key) ?? null;
  const n = nextOf(r);
  // the picture: its name, its words, and chips for its state, the distance to its trigger, its gas and its last action
  const tone: Tone = r.needsYou ? "down" : paused || r.tone === "muted" || r.tone === "down" ? "muted" : r.tone === "wait" ? "wait" : "signal";
  const chips: [string, Tone][] = [
    [r.needsYou ? "Needs you" : r.state, tone],
    ...(n?.away ? [[`${n.away} away`, "muted"] as [string, Tone]] : []),
    ...(wei != null ? [(wei < LOW_BUDGET_WEI ? ["Gas low", "down"] : [`Gas ≈ ${(wei / PER_ACTION_WEI).toString()} actions`, "muted"]) as [string, Tone]] : []),
    ...(last ? [[`Acted ${ago(last.at)}`, last.outcome === "done" ? "up" : "wait"] as [string, Tone]] : []),
  ];
  const pic = strip(`Rule · ${r.tokenId ? `#${r.tokenId} · ` : ""}${chainShort(r.chainName)}`, r.name, undefined, chips, `${r.words}.`);
  const text = [`${ruleMark(r)} <b>${esc(r.name)}</b>${r.tokenId ? ` · #${r.tokenId}` : ""} · ${esc(chainShort(r.chainName))}`, ...(r.needsYou ? [`⚠️ ${esc(r.needsYou)}`] : wei != null && wei < LOW_BUDGET_WEI ? ["⚠️ Its gas budget is low: top it up in Tsuneni"] : [])].join("\n");

  // every change is signed in Tsuneni: each button opens that step there
  const kb = new InlineKeyboard();
  const base = r.positionUrl;
  if (base) {
    kb.url(r.needsYou ? "⚠️ Fix it in Tsuneni ↗" : "✏️ Edit in Tsuneni ↗", r.needsYou ? base : `${base}?rule=${r.ruleId}&do=edit`)
      .style(r.needsYou ? "danger" : "primary")
      .row();
    kb.url(paused ? "▶️ Resume ↗" : "⏸ Pause ↗", `${base}?rule=${r.ruleId}&do=${paused ? "resume" : "pause"}`).url("🗑 Delete ↗", `${base}?rule=${r.ruleId}&do=delete`).row();
  } else kb.url("Open in Tsuneni ↗", d.accountUrl).primary().row();
  if (last) kb.url("🧾 Last proof ↗", last.proofUrl).row();
  return { pic, text, kb: backs(kb) };
}

// ── Activity ─────────────────────────────────────────────────────────────────────────────────────────────────────

const ACT_PER_PAGE = 5;
const FILTERS: Record<string, { label: string; test: (a: ActionV) => boolean }> = {
  a: { label: "All", test: () => true },
  d: { label: "Acted", test: (a) => a.outcome === "done" },
  s: { label: "Skipped", test: (a) => a.outcome === "skipped" },
  f: { label: "Failed", test: (a) => a.outcome === "failed" },
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** An action as a list row: what happened ("Re-ranged #34623 → #34638", or why it skipped), then its rule, chain, time. */
export function actRow(a: ActionV, tz: number | null) {
  const [name, ...more] = a.detail.split(" · ");
  // a token order names itself by its line ("Buy WETH ≥ 7,260.9"), since it has no position
  const order = /^(Buy|Sell) /.test(more[0] ?? "");
  const rule = order ? more[0]! : name;
  const rest = order ? more.slice(1) : more;
  const what = rest.filter((x) => !/returned to wallet/.test(x)).join(" · ");
  // as the app's Activity: a row that didn't act says why, beside one chip (Not filled, Skipped, Failed)
  const unfilled = a.outcome === "skipped" && /^Not filled/.test(a.title);
  return {
    title: a.outcome === "done" ? `${a.title}${what ? ` ${what}` : ""}` : unfilled ? "Tokens sent back" : cap(actTitle(a, true)),
    sub: `${rule} · ${chainShort(chainName(a.chainId))} · ${when(a.at, tz)}`,
    seconds: a.latencyMs != null ? seconds(a.latencyMs) : null,
    outcome: a.outcome,
    label: unfilled ? "Not filled" : undefined,
    glyph: a.glyph,
  };
}

export async function activityPanel(chatId: number, page: number, filter: string, fresh = false): Promise<Panel> {
  const v = await viewer(chatId);
  if (!v.active) return welcome();
  const f = FILTERS[filter] ? filter : "a";
  const d = await activity(v.active.address, fresh);
  const list = d.actions.filter(FILTERS[f]!.test);
  const pages = Math.max(1, Math.ceil(list.length / ACT_PER_PAGE));
  const at = Math.min(Math.max(0, page), pages - 1);
  const shown = list.slice(at * ACT_PER_PAGE, at * ACT_PER_PAGE + ACT_PER_PAGE);
  const rows = shown.map((a) => actRow(a, v.chat.tz));
  const empty = d.actions.length ? "Nothing of that kind lately." : "Nothing yet: a rule's action shows here, with its proof.";
  const text = `<b>Activity</b> · ${plural(d.total, "action")}${d.median != null ? ` · median ${seconds(d.median)}` : ""}`;
  const kb = new InlineKeyboard();
  for (const [k, x] of Object.entries(FILTERS)) kb.text(k === f ? `✅ ${x.label}` : x.label, `v1:act:0:${k}`);
  kb.row();
  // one proof per row, labelled as the picture labels it (its time and seconds)
  shown.forEach((a, i) => {
    kb.url(`${ACT_MARK[a.outcome]} ${when(a.at, v.chat.tz)}${rows[i]!.seconds ? ` · ${rows[i]!.seconds}` : ""} ↗`, a.proofUrl);
    if (i % 2 === 1 || i === shown.length - 1) kb.row();
  });
  pager(kb, at, pages, (n) => `v1:act:${n}:${f}`);
  kb.text("🔄 Refresh", `v1:act:${at}:${f}:r`).text("🏠 Home", "v1:home");
  return { pic: { key: picKey("activity", v.label, rows, at, pages, f), draw: () => activityCard(rows, at, pages, v.label, empty) }, text, kb };
}

// ── Wallets ──────────────────────────────────────────────────────────────────────────────────────────────────────

export async function walletsPanel(chatId: number): Promise<Panel> {
  const v = await viewer(chatId);
  const kb = new InlineKeyboard();
  for (const w of v.wallets) {
    const on = w.address === v.active?.address;
    kb.text(`${on ? "⭐" : w.linked ? "🔗" : "👀"} ${labelOf(w)}`, `v1:w:${w.address}:use`).text("⋯ Manage", `v1:w:${w.address}:m`).row();
  }
  if (v.wallets.length < 5) kb.text("＋ Watch another address", "v1:watch").row();
  kb.url("🔗 Link from Tsuneni ↗", `${APP_URL}/settings#telegram`).row();
  kb.text("← Settings", "v1:set").text("🏠 Home", "v1:home");
  const linked = v.wallets.filter((w) => w.linked).length;
  const chips = ([[`${linked} linked`, "signal"], [`${v.wallets.length - linked} watching`, "muted"]] as [string, Tone][]).filter(([l]) => !l.startsWith("0 "));
  return {
    // the picture can't draw emoji: the marks on the buttons are said in the caption
    pic: strip("Wallets", `${v.wallets.length} of 5`, v.wallets.length >= 5 ? "stop one to watch another" : "tap one to show it on Home", chips),
    text: "<b>Wallets</b> · ⭐ on Home · 🔗 linked · 👀 watching",
    kb,
  };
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
    pic: strip("Wallet", labelOf(w), short(w.address), [[w.linked ? "Linked: every alert" : "Watching: its rules' alerts", w.linked ? "signal" : "muted"], ...(on ? [["On Home", "up"] as [string, Tone]] : [])]),
    text: `<code>${w.address}</code>`,
    kb,
  };
}

export async function unfollowAsk(chatId: number, address: string): Promise<Panel> {
  const w = (await wallets(chatId)).find((x) => x.address === address);
  const name = w ? labelOf(w) : short(address);
  return {
    pic: strip("Wallets", "Stop watching?", name === short(address) ? name : `${name} · ${short(address)}`),
    text: "Its alerts stop here. Its rules keep running.",
    kb: new InlineKeyboard().text("Stop watching", `v1:w:${address}:delok`).danger().text("Cancel", "v1:w"),
  };
}

export function watchAsk(address: string): Panel {
  return {
    pic: strip("Watch", short(address), "Read-only: watching can't touch anything"),
    text: `Watch <code>${address}</code>?`,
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
  copies: "Copies",
  digest: "Daily summary",
};
const MARK: Record<Level, string> = { on: "✅", silent: "🔕", off: "⬜" };
export const NEXT_LEVEL: Record<Level, Level> = { on: "silent", silent: "off", off: "on" };
export const NEAR_STEPS = [1, 2, 5];

export async function settingsPanel(chatId: number): Promise<Panel> {
  const { chat: c, wallets: ws } = await viewer(chatId);
  const L = (k: AlertKind): [string, string] => [`${MARK[c.levels[k]]} ${KIND_LABEL[k]}`, `v1:set:${k}`];
  const mutedNow = c.pausedUntil != null && c.pausedUntil > Date.now();
  const kb = new InlineKeyboard();
  const head = (t: string) => kb.disabled(`— ${t} —`).row();
  head("Your rules");
  grid(kb, [L("acted"), L("skipped"), L("needs"), L("budget")]);
  head("Your positions");
  grid(kb, [L("out"), L("back"), L("edge"), L("trigger"), [`✎ Near: ${c.near}%`, "v1:near"], L("moves")]);
  head("Wallets you copy");
  grid(kb, [L("copies")]);
  head("When");
  grid(kb, [L("digest"), [`✎ at ${c.dailyHour != null ? hh(localHour(c.dailyHour, c.tz)) : "09:00"}`, "v1:dg"]]);
  grid(kb, [[`${c.quiet ? "✅" : "⬜"} Quiet 22–07`, "v1:qh"], [`🕐 ${c.tz == null ? "Your time" : clock(Date.now(), c.tz)}`, "v1:tz"]]);
  grid(kb, [[mutedNow ? "🔔 Unmute" : "🔕 Mute", mutedNow ? "v1:mute:0" : "v1:mute"]]);
  head("You");
  grid(kb, [[`👛 Wallets · ${ws.length}`, "v1:w"], ["🗑 Forget me", "v1:forget"]]);
  kb.text("❓ Help", "v1:help").text("🏠 Home", "v1:home");
  const lv = (l: Level) => ALERT_KINDS.filter((k) => c.levels[k] === l).length;
  const chips = ([[`${lv("on")} with sound`, "up"], [`${lv("silent")} silent`, "muted"], [`${lv("off")} off`, "muted"]] as [string, Tone][]).filter(([l]) => !l.startsWith("0 "));
  return {
    pic: strip("Settings", "What I send you", mutedNow ? "muted" : c.quiet ? "quiet 22–07" : undefined, chips),
    text: "✅ with sound · 🔕 silent · ⬜ off",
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
    pic: strip("Settings", "What time is it?", "Times, quiet hours and the summary follow it"),
    text: "🕐 Tap the time on your clock.",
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
    pic: strip("Settings", "Daily summary", c.dailyHour != null ? `at ${hh(localHour(c.dailyHour, c.tz))}${c.tz == null ? " UTC" : ""}` : "off", [], "Value, PnL, what your rules did, what needs you"),
    text: `🗓 Pick the hour${c.tz == null ? " (UTC)" : ""}.`,
    kb,
  };
}

export async function mutePanel(chatId: number): Promise<Panel> {
  const c = await chat(chatId);
  const kb = new InlineKeyboard().text("1 hour", "v1:mute:1").text("8 hours", "v1:mute:8").row();
  if (c.tz != null) kb.text("Until 08:00", "v1:mute:m8");
  kb.text("Until I unmute", "v1:mute:ever").row();
  if (c.pausedUntil) kb.text("🔔 Unmute now", "v1:mute:0").row();
  kb.text("← Settings", "v1:set");
  const mutedNow = c.pausedUntil != null && c.pausedUntil > Date.now();
  const until = !mutedNow ? "Not muted" : c.pausedUntil! - Date.now() > 365 * 86_400_000 ? "Muted until you unmute" : `Muted until ${clock(c.pausedUntil!, c.tz)}`;
  return {
    pic: strip("Mute", until, "Alerts still arrive, without sound"),
    text: "🔕 <b>Mute</b> · for how long?",
    kb,
  };
}

export function forgetAsk(): Panel {
  return {
    pic: strip("Settings", "Forget me?", "Your rules keep running in Tsuneni"),
    text: "Deletes your wallets here, your settings and my log of what I sent.",
    kb: new InlineKeyboard().text("Forget me", "v1:forget:ok").danger().text("Cancel", "v1:set"),
  };
}

// ── Status, the live loop, help ──────────────────────────────────────────────────────────────────────────────────

export async function statusPanel(_chatId: number, alertsReadAt: number): Promise<Panel> {
  const [w, wt] = await Promise.all([why(), watcher().catch(() => null)]);
  const fuel = TESTNET ? "lREACT" : "REACT";
  const balance = wt?.balance ? Number(wt.balance) / 1e18 : null;
  const state = wt?.state ?? "unknown";
  // the picture has the measured loop, the bot beside it and the Watcher; the caption adds how fresh my alerts are
  const text = `📡 <b>Status</b> · my alerts read Tsuneni ${alertsReadAt ? ago(alertsReadAt) : "not yet"}`;
  const kb = new InlineKeyboard();
  if (TESTNET) kb.text("▶️ Run the live loop", "v1:loop").primary().row();
  kb.url("Live numbers ↗", w.url).url("Docs ↗", DOCS_URL).row();
  kb.text("🔄 Refresh", "v1:status").text("🏠 Home", "v1:home");
  const wv = { state, balance, fuel };
  return { pic: { key: picKey("status", w.median, w.bot, wv), draw: () => statusCard(w, wv) }, text, kb };
}

const LOOP_STATE: Record<string, string> = {
  ready: "ready",
  busy: "a press is on its way",
  cooldown: "cooling down",
  capped: "today's presses are used",
  "low-fuel": "paused to save the Watcher's fuel",
  off: "presses are off; the demo's rules still act",
};

/** The live loop (Testnet): one press, a real swap, Reactive's reaction, the callback, with its three transactions. */
export async function loopPanel(_chatId: number, o: { fresh?: boolean; note?: string; pressing?: boolean } = {}): Promise<Panel> {
  const d = await loop(o.fresh);
  const last = d.last;
  const label = last ? `last press ${ago(last.at)}` : "no press yet";
  // the picture has the time and the position; the caption is the state, and the three transactions are buttons
  const text = [
    ...(o.note ? [o.note] : []),
    // a press in flight says its stage in the note: the state line then only counts the presses
    `▶️ <b>Live loop</b>${o.note ? "" : ` · ${o.pressing ? "sending your press…" : LOOP_STATE[d.state]}`}${d.state === "off" ? "" : ` · ${d.usedToday} of ${d.cap} today`}`,
  ].join("\n");
  const kb = new InlineKeyboard();
  if (d.state === "ready" && !o.pressing) kb.text("▶️ Run it", "v1:loop:go").primary().row();
  else if (d.state === "cooldown" && d.nextAt) kb.text(`⏳ Next press in ${Math.max(1, Math.ceil((d.nextAt - Date.now()) / 1000))} s`, "v1:loop").row();
  else if (d.state === "off" || d.state === "capped" || d.state === "low-fuel") kb.text("🧪 See the demo wallet", "v1:demo").primary().row();
  if (last && (last.swap || last.reaction || last.callback)) {
    if (last.swap) kb.url("Swap ↗", last.swap.url);
    if (last.reaction) kb.url("Reactive ↗", last.reaction.url);
    if (last.callback) kb.url("Callback ↗", last.callback.url);
    kb.row();
  }
  if (d.proofUrl) kb.url("🧾 Proof ↗", d.proofUrl);
  kb.url("Demo position ↗", d.positionUrl).row();
  kb.text("🔄 Refresh", "v1:loop:r").text("🏠 Home", "v1:home");
  return { pic: { key: picKey("loop", d.last, d.median, d.position?.tokenId, d.position?.inRange), draw: () => loopCard(d, label) }, text, kb };
}

const WINDOWS = ["24h", "7d", "30d", "all"] as const;
const WINDOW_LABEL: Record<(typeof WINDOWS)[number], string> = { "24h": "24 h", "7d": "7 days", "30d": "30 days", all: "All time" };

/** The board: top LPs by PnL to date, or top traders by a window's PnL at today's price. A row opens the wallet's
 *  page in Tsuneni, where Follow is (following is signed there). The caption is one line: the count, the chat's own
 *  place when it is past the top five or off the board (in the top five its row carries a chip), and that a tap leads
 *  to Follow. "You" only for a wallet linked from Tsuneni; a watched one goes by its label. */
export async function leadersPanel(chatId: number, kind: "l" | "t", w: string, fresh = false): Promise<Panel> {
  const window = (WINDOWS as readonly string[]).includes(w) ? (w as (typeof WINDOWS)[number]) : "7d";
  const v = await viewer(chatId);
  const me = v.active?.address.toLowerCase();
  const d = await leaders(kind === "l" ? "lp" : "trader", window, me, fresh);
  const rows = d.rows.slice(0, 5);
  if (!rows.length) {
    // an empty window points at the nearest wider one that has trades
    let next: { w: (typeof WINDOWS)[number]; total: number } | null = null;
    if (kind === "t")
      for (const x of WINDOWS.slice(WINDOWS.indexOf(window) + 1)) {
        const t = (await leaders("trader", x, undefined).catch(() => null))?.total ?? 0;
        if (t) {
          next = { w: x, total: t };
          break;
        }
      }
    return emptyLeaders(kind, window, next);
  }
  const name = kind === "l" ? "Top LPs" : "Top traders";
  const title = kind === "l" ? "Top LPs · PnL to date" : `Top traders · ${WINDOW_LABEL[window].toLowerCase()} · PnL at today's price`;
  const kb = new InlineKeyboard();
  kb.text(kind === "l" ? "• LPs" : "LPs", "v1:lead:l").text(kind === "t" ? "• Traders" : "Traders", `v1:lead:t:${window}`).row();
  if (kind === "t") {
    for (const x of WINDOWS) kb.text(x === window ? `• ${WINDOW_LABEL[x]}` : WINDOW_LABEL[x], `v1:lead:t:${x}`);
    kb.row();
  }
  const mine = v.active?.linked ? "You" : null;
  // a row opens its wallet's page, where Follow is: following is signed in the app
  rows.forEach((r, i) => {
    kb.url(`${r.rank} · ${mine && r.wallet === me ? mine : (r.label ?? short(r.wallet))} ↗`, r.accountUrl);
    if (i % 2 === 1 || i === rows.length - 1) kb.row();
  });
  // past the top five: the app's board, on the same tab and window (search, sort, Follow on every row)
  kb.url("🏆 Whole board ↗", `${APP_URL}/copy${kind === "t" ? `?kind=traders${window === "7d" ? "" : `&window=${window}`}` : ""}`).row();
  kb.text("🔄 Refresh", `v1:lead:${kind}:${window}:r`).text("🏠 Home", "v1:home");
  const who = mine ? "you" : v.label;
  const place = !me ? "" : d.me ? (d.me.rank > rows.length ? ` · ${who} #${d.me.rank}, ${d.me.figure} USDC` : "") : ` · ${mine ? "you're" : `${v.label} is`} not on it yet`;
  const text = `🏆 <b>${name}</b> · ${d.total} on the board${place} · tap one to watch it`;
  return {
    pic: { key: picKey("leaders", kind, window, me, mine, rows.map((r) => [r.wallet, r.label, r.rank, r.figure, r.short])), draw: () => leadersCard(rows, title, me ? { wallet: me, chip: mine ?? "Watched" } : undefined) },
    text,
    kb,
  };
}

/** A board with nobody on it: the same size as a full one (so the keyboard doesn't jump), its one line, and the way on:
 *  a wider window that has trades (primary), or for LPs a position on Testnet. */
export function emptyLeaders(kind: "l" | "t", window: (typeof WINDOWS)[number], next: { w: (typeof WINDOWS)[number]; total: number } | null): Panel {
  const name = kind === "l" ? "Top LPs" : "Top traders";
  const kb = new InlineKeyboard();
  kb.text(kind === "l" ? "• LPs" : "LPs", "v1:lead:l").text(kind === "t" ? "• Traders" : "Traders", `v1:lead:t:${window}`).row();
  if (kind === "t") {
    for (const x of WINDOWS) {
      const b = kb.text(x === window ? `• ${WINDOW_LABEL[x]}` : WINDOW_LABEL[x], `v1:lead:t:${x}`);
      if (next && x === next.w) b.primary();
    }
    kb.row();
  } else if (TESTNET) kb.url("🧪 Try it on Testnet ↗", APP_URL).primary().row();
  kb.text("🔄 Refresh", `v1:lead:${kind}:${window}:r`).text("🏠 Home", "v1:home");
  const big = kind === "l" ? "No LPs yet" : window === "all" ? "No trades yet" : `No trades in ${WINDOW_LABEL[window].toLowerCase()}`;
  const sub = kind === "l" ? "Open a position in a Tsuneni pool" : next ? `${plural(next.total, "trader")} in ${WINDOW_LABEL[next.w].toLowerCase()}` : "No trades in Tsuneni's pools yet";
  return { pic: { key: picKey("leaders-empty", kind, window, sub), draw: () => emptyBoardCard(name, big, sub) }, text: `🏆 <b>${name}</b>`, kb };
}

export function helpPanel(): Panel {
  const kb = new InlineKeyboard().text("📡 Status", "v1:status");
  if (TESTNET) kb.text("▶️ Live loop", "v1:loop");
  kb.row().url("Docs ↗", `${DOCS_URL}/docs/guide/telegram`).url("Open Tsuneni ↗", APP_URL).row().text("🏠 Home", "v1:home");
  return {
    pic: strip("Help", "Always on. Nothing to run.", "Your rules run on-chain. I'm the messenger."),
    text: [
      "Your Uniswap rules run on-chain, about a second after the swap.",
      "I show them and tell you when they act, with the proof.",
      "I can't sign or move anything, and never ask for keys.",
      RUNS_ON,
      "Paste any 0x… address to watch it. Commands: ☰ Menu.",
    ].join("\n"),
    kb,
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
