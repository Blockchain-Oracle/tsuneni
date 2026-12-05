// The bot's cards, 1200×630 on white: each one a screen of the bot or an alert, in the app's look and words. The card
// carries the numbers; its caption adds at most a line the card lacks (context/product-fidelity/surfaces/telegram.md).
import encodeQR from "qr";
import type { ActionV, LeaderRowV, LoopData, PositionV, PositionsData, RuleRowV, WhyData } from "../data.ts";
import { ago, date, money, pct, price, seconds, short, shortHash, signed } from "../format.ts";
import { C, type El, type Mark, MONO, SANS, TAIL_L, type Style, type Tone, box, chainTag, chip, img, logo, markImg, pair, rangeChart, sealImg, stage, stopwatch, text, watchLine, wrench } from "./draw.ts";
import { glyphUri } from "./glyph.ts";
import { HERO, HERO_SUB } from "../words.ts";
// one picture per wallet on every surface (the app's board draws the same disc); the image copies this one file
import { walletPicture } from "../../../../packages/shared/src/board.ts";

const TESTNET = (process.env.MODE ?? "testnet") !== "mainnet";

const TOKEN: Record<string, string> = { WETH: "weth.png", ETH: "eth.png", USDC: "usdc.png", WBTC: "wbtc.png", USDG: "usdg.png", NVDA: "nvda.png", SPY: "spy.png" };
/** A token's logo, or its letter for one with none (NVDA, SPY and USDG on Robinhood Chain, WBTC on Arbitrum). */
const tokenLogo = (sym: string): Mark => (TOKEN[sym.toUpperCase()] ? logo(TOKEN[sym.toUpperCase()]!) : { mono: sym });
const CHAIN_LOGO: [RegExp, string][] = [
  [/unichain/i, "unichain.png"],
  [/arbitrum/i, "arbitrum.png"],
  [/robinhood/i, "robinhood.png"],
  [/hyper/i, "hype.png"],
];
const chainLogo = (name: string) => logo(CHAIN_LOGO.find(([re]) => re.test(name))?.[1] ?? "base.svg");
/** The chains a wallet's positions are on, as a list: "Base", "Base and Unichain", "Base, Unichain and Arbitrum". */
const chainList = (names: string[]) => {
  const u = [...new Set(names.map((n) => n.replace(/ Sepolia$/, "")))];
  return u.length < 2 ? (u[0] ?? "") : `${u.slice(0, -1).join(", ")} and ${u.at(-1)}`;
};
const pairOf = (p: PositionV, size = 52) => pair(tokenLogo(p.baseSymbol), tokenLogo(p.quoteSymbol), chainLogo(p.chainName), size);
const glyph = (kind: string, size = 40) => img(glyphUri(kind), size, { height: Math.round(size * 0.7) });

/** A token's unit with its logo, after an amount (as the app's): "◉ USDC". `size` is the logo's, about the text's. */
const unit = (sym: string, size: number, style: Style = {}) =>
  box({ alignItems: "center", gap: Math.round(size * 0.28), ...style }, markImg(tokenLogo(sym), size, { borderRadius: 999, background: "#ffffff" }), sym);

const AMOUNT = /([+−-]?\d[\d,]*(?:\.[\d₀-₉]+)?)\s(ETH|WETH|USDC)\b/g;
/** A line built as text ("+0.02 USDC · worth 1.80 USDC · …") with each amount's token logo beside it. Words stay
 *  separate boxes so the line still wraps. */
function amountLine(style: Style, s: string, size: number, byParts = false): El {
  // each run of words and amounts; `byParts` keeps every " · " part on one line, so a line breaks only between parts
  const runOf = (t: string): El[] => {
    const parts: El[] = [];
    const words = (x: string) => x.split(/(?<= )/).filter(Boolean).forEach((w) => parts.push(box({ whiteSpace: "pre" }, w)));
    let last = 0;
    for (const m of t.matchAll(AMOUNT)) {
      words(t.slice(last, m.index));
      parts.push(box({ alignItems: "center", gap: Math.round(size * 0.28) }, m[1]!, unit(m[2]!, size)));
      last = m.index! + m[0].length;
    }
    words(t.slice(last));
    return parts;
  };
  if (!byParts) return box({ flexWrap: "wrap", alignItems: "center", ...style }, ...runOf(s));
  // each part carries its dot in front; the row starts a dot's width to the left of the frame, which clips there, so
  // every line's first dot is hidden and no line ends on one
  const dot = Math.round(size * 0.95);
  return box(
    { flexDirection: "column", overflow: "hidden", ...style },
    box({ flexWrap: "wrap", alignItems: "center", marginLeft: -dot }, ...s.split(" · ").map((t) => box({ alignItems: "center" }, box({ width: dot, justifyContent: "center" }, "·"), ...runOf(t)))),
  );
}

/** Range, in the app's colours. */
const rangeChip = (p: PositionV, size = 28) => (p.closed ? chip("Closed", "muted", size) : chip(p.inRange ? "In range" : "Out of range", p.inRange ? "up" : "wait", size));
const pnlText = (p: PositionV) => (p.pnl ? `${signed(p.pnl.amount)} ${p.quoteSymbol}${p.pnl.pct != null ? ` (${pct(p.pnl.pct)})` : ""}` : "PnL —");
/** Coloured by the number as written: one that reads 0.00 is never red or green. */
const pnlColor = (x: number | null | undefined) => (x == null || Math.abs(x) < 0.00005 ? C.ink2 : x > 0 ? C.up : C.down);
/** A QR code as an image (ink on paper), for a card someone else may scan. */
function qrImg(url: string, size: number): El {
  const cells = encodeQR(url, "raw", { ecc: "medium", border: 1 });
  const n = cells.length;
  let d = "";
  cells.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#ffffff"/><path d="${d}" fill="${C.ink}"/></svg>`;
  return img(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, size, { borderRadius: 10 });
}

/** First visit: what Tsuneni is, and the loop that proves it. */
export function bannerCard(medianMs: number | null): El {
  return stage(
    { testnet: TESTNET },
    // the app's hero, word for word (apps/web/src/features/home/ways-in.tsx)
    box(
      { flexDirection: "column", gap: 20 },
      box({ fontSize: 64, fontWeight: 600, letterSpacing: -2, lineHeight: 1.08, maxWidth: 1000 }, HERO),
      box({ fontSize: 30, color: C.ink2, lineHeight: 1.35, maxWidth: 940 }, HERO_SUB),
    ),
    box(
      { alignItems: "center", gap: 18, padding: "18px 24px", borderRadius: 18, background: C.card, border: `2px solid ${C.line}`, alignSelf: "flex-start" },
      img(logo("base.svg"), 34, { borderRadius: 6 }),
      box({ fontSize: 28, color: C.ink2 }, "Swap on Base"),
      box({ fontSize: 28, color: C.ink3 }, "→"),
      img(logo("reactive-mark.svg"), 34),
      box({ fontSize: 28, color: C.ink2 }, "Reactive"),
      box({ fontSize: 28, color: C.ink3 }, "→"),
      img(logo("base.svg"), 34, { borderRadius: 6 }),
      box({ fontSize: 28, color: C.ink2 }, "Callback on Base"),
      box({ fontSize: 30, fontWeight: 600, color: C.signalInk, marginLeft: 8 }, medianMs != null ? `${seconds(medianMs)} median` : "about a second"),
    ),
  );
}

/** One position as a compact row: logos, id, value, PnL, its watch line and range. */
function row(p: PositionV, width: number): El {
  return box(
    { alignItems: "center", gap: 20, width, paddingBottom: 14, borderBottom: `2px solid ${C.line}` },
    pairOf(p, 44),
    box(
      { flexDirection: "column", width: 230, gap: 2 },
      box({ fontSize: 30, fontWeight: 600 }, `#${p.tokenId}`),
      box({ fontSize: 30, color: C.ink3 }, p.chainName.replace(/ Sepolia$| Chain$/, "")),
    ),
    box(
      { flexDirection: "column", width: 250, gap: 2 },
      box({ fontSize: 30, fontWeight: 500, alignItems: "center", gap: 8 }, p.value != null ? money(p.value) : "—", p.value != null ? markImg(tokenLogo(p.quoteSymbol), 26, { borderRadius: 999, background: "#ffffff" }) : null),
      box({ fontSize: 30, color: pnlColor(p.pnl?.amount) }, p.pnl ? `${signed(p.pnl.amount)}${p.pnl.pct != null ? ` · ${pct(p.pnl.pct)}` : ""}` : "PnL —"),
    ),
    p.low != null && p.high != null ? watchLineMini(p, 260) : box({ width: 260 }),
    box({ flex: 1, justifyContent: "flex-end" }, p.needsYou ? chip("Needs you", "wait") : rangeChip(p)),
  );
}
function watchLineMini(p: PositionV, width: number): El {
  return box({ height: 60, width, overflow: "hidden" }, watchLine({ low: p.low!, high: p.high!, price: p.price, inRange: p.inRange, notches: p.notches.map((n) => n.price), width, fmt: () => "" }));
}

/** Home: the wallet at a glance (value, PnL, what's out of range, rules on watch) and its first positions. `need` is the
 *  caption's count (positions with no rule, rules that stopped, gas owed), so the chip and the words agree. */
export function homeCard(d: PositionsData, label: string, need = d.summary.unwatched): El {
  const s = d.summary;
  return stage(
    { title: label, testnet: TESTNET, right: box({ fontSize: 30, color: C.ink3 }, short(d.address)) },
    box(
      { alignItems: "flex-end", justifyContent: "space-between" },
      box(
        { flexDirection: "column", gap: 4 },
        box({ fontSize: 30, color: C.ink3 }, s.open ? `${s.open} position${s.open === 1 ? "" : "s"}${d.positions.length ? ` on ${chainList(d.positions.map((p) => p.chainName))}` : ""}` : "No open positions"),
        box(
          { alignItems: "center", gap: 22 },
          box({ fontFamily: MONO, fontSize: 92, fontWeight: 500, letterSpacing: -4, lineHeight: 1 }, money(s.value)),
          unit(s.quote, 46, { fontSize: 40, color: C.ink3 }),
        ),
        s.open
          ? box(
              { fontSize: 30, fontWeight: 500, color: pnlColor(s.pnl), gap: 12 },
              s.pnl != null ? box({ alignItems: "center", gap: 10 }, `PnL ${signed(s.pnl)}`, unit(s.quote, 30)) : "PnL shows once a deposit is indexed",
              // the app's strip: a position with no deposit on record is left out, and the count says so
              s.pnl != null && s.pnlCount < s.open ? box({ fontWeight: 400, color: C.ink3 }, `· ${s.pnlCount} of ${s.open} positions`) : null,
            )
          : null,
      ),
      box(
        { flexDirection: "column", gap: 10, alignItems: "flex-end" },
        need ? chip(`${need} need${need === 1 ? "s" : ""} you`, "wait") : null,
        s.open ? chip(s.outOfRange ? `${s.outOfRange} out of range` : "All in range", s.outOfRange ? "wait" : "up") : null,
        s.watching ? chip(`${s.watching} rule${s.watching === 1 ? "" : "s"} watching`, "muted") : null,
      ),
    ),
    s.open
      ? box({ flexDirection: "column", gap: 14 }, ...d.positions.slice(0, 2).map((p) => row(p, 1088)))
      : box({ fontSize: 30, color: C.ink2, maxWidth: 1000 }, TESTNET ? "Try one on Testnet: a position and its rules, in one tap." : "Open one in Tsuneni and give it a rule."),
  );
}

/** A page of positions (4 at most), what needs you first. */
export function positionsCard(rows: PositionV[], page: number, pages: number, label: string): El {
  return stage(
    { title: `Positions · ${label}`, testnet: TESTNET, right: pages > 1 ? box({ fontSize: 30, color: C.ink3 }, `page ${page + 1} of ${pages}`) : null },
    box({ flex: 1, flexDirection: "column", justifyContent: "flex-start", gap: 12, marginTop: 16 }, ...rows.map((p) => row(p, 1088))),
  );
}

/** One position: value, PnL, the price over time against its range with every trigger, its rules, its last action. */
export function positionCard(p: PositionV, prices: number[], last: ActionV | null): El {
  const triggers = [...p.notches, ...p.keepNotches].map((n) => n.price);
  return stage(
    { title: `#${p.tokenId}`, testnet: TESTNET, right: chainTag(chainLogo(p.chainName), p.chainName) },
    box(
      { alignItems: "center", gap: 22 },
      pairOf(p, 54),
      box(
        { flexDirection: "column", gap: 2 },
        box(
          { alignItems: "center", gap: 16 },
          box({ fontFamily: MONO, fontSize: 62, fontWeight: 500, letterSpacing: -3, lineHeight: 1 }, p.value != null ? money(p.value) : "—"),
          p.value != null ? unit(p.quoteSymbol, 36, { fontSize: 32, color: C.ink3 }) : null,
        ),
        p.pnl ? amountLine({ fontSize: 30, fontWeight: 500, color: pnlColor(p.pnl.amount) }, `PnL ${pnlText(p)} since ${date(p.pnl.since)}`, 30) : box({ fontSize: 30, fontWeight: 500 }, "PnL —"),
      ),
      box({ flex: 1, justifyContent: "flex-end", gap: 10 }, rangeChip(p)),
    ),
    p.low != null && p.high != null
      ? box(
          { flexDirection: "column", gap: 6 },
          // a pool the index keeps no prices for (the live loop's, a Try pool) has only the price now: say so, not "7 days"
          box(
            { fontSize: 30, color: C.ink3 },
            prices.length > 1
              ? `Last 7 days, ${price(Math.min(...prices))} to ${price(Math.max(...prices))}`
              : "The price now (no week of prices for this pool)",
          ),
          rangeChart({ prices: prices.length ? prices : p.price ? [p.price] : [], low: p.low, high: p.high, inRange: p.inRange, triggers, width: 1088, height: 170, fmt: price }),
        )
      : null,
    box(
      { justifyContent: "space-between", alignItems: "flex-end" },
      box(
        { flexDirection: "column", gap: 8, maxWidth: 700 },
        ...(p.rules.length
          ? // the app's list line while it watches ("Keep 4,518.7 · +7.0%"), else the rule and its state
            p.rules.slice(0, 2).map((r) =>
              box(
                { alignItems: "center", gap: 12, fontSize: 30 },
                glyph(r.glyph, 38),
                box({ fontWeight: 600 }, r.state === "Watching" ? r.short : r.name),
                r.state === "Watching" ? null : box({ color: C.ink3 }, `· ${r.state}`),
              ),
            )
          : [box({ fontSize: 30, color: C.wait }, "No rule watches this position")]),
      ),
      last && last.latencyMs != null ? box({ flexDirection: "column", alignItems: "flex-start", gap: 4 }, box({ fontSize: 30, color: C.ink3 }, `Last action ${ago(last.at)}`), stopwatch(last.latencyMs, [!!last.swap, !!last.reaction, true], 44)) : null,
    ),
  );
}

/** A rule acted: what it did, how fast (swap → Reactive → callback), and the three transactions. */
export function actedCard(o: {
  glyph: string;
  ruleName: string;
  headline: string;
  chainName: string;
  latencyMs: number | null;
  precision: "ms" | "s";
  swap: string | null;
  reaction: string | null;
  callback: string;
  position: PositionV | null;
  beside?: string | null;
  /** a cross-chain Move: the chain it left for (the position here is gone until the arrival) */
  dest?: string | null;
  /** the first transaction's name: "Swap" for a rule, "Theirs" for a copy (the leader's own transaction) */
  originLabel?: string;
}): El {
  const p = o.dest ? null : o.position;
  return stage(
    { testnet: TESTNET, right: chainTag(chainLogo(o.chainName), o.chainName) },
    box(
      { justifyContent: "space-between", alignItems: "flex-start" },
      box(
        { flexDirection: "column", gap: 10 },
        box({ alignItems: "center", gap: 12, fontSize: 30, color: C.signalInk, fontWeight: 600 }, glyph(o.glyph, 40), o.ruleName),
        amountLine({ fontSize: 58, fontWeight: 600, letterSpacing: -2 }, o.headline.split(" · ")[0]!, 50),
        o.headline.includes(" · ") ? amountLine({ fontSize: 30, color: C.ink2, marginTop: -6 }, o.headline.split(" · ").slice(1).join(" · "), 28) : null,
        stopwatch(o.latencyMs, [!!o.swap, !!o.reaction, true], 110, o.precision),
      ),
      p
        ? box(
            { flexDirection: "column", alignItems: "flex-end", gap: 12 },
            pairOf(p, 56),
            o.beside ? chip("Beside the price", "wait") : rangeChip(p),
            // "All USDC · earns again under 4,272.6": one short line per part, so the column stays narrow
            ...(o.beside ? o.beside.split(" · ").map((t) => box({ fontSize: 26, color: C.ink3 }, t)) : []),
          )
        : o.dest
          ? // the hop: from this chain to the next (the headline says through Across; the arrival alert shows the new position)
            box({ alignItems: "center", gap: 18 }, img(chainLogo(o.chainName), 72), box({ fontSize: 44, color: C.ink3 }, "→"), img(chainLogo(o.dest), 72))
          : null,
    ),
    box(
      { gap: 34, fontFamily: MONO, fontSize: 28, color: C.ink2 },
      box({ gap: 10 }, box({ fontFamily: SANS, color: C.ink3 }, o.originLabel ?? "Swap"), o.swap ? shortHash(o.swap) : "—"),
      box({ gap: 10 }, box({ fontFamily: SANS, color: C.ink3 }, "Reactive"), o.reaction ? shortHash(o.reaction) : "indexing…"),
      box({ gap: 10 }, box({ fontFamily: SANS, color: C.ink3 }, "Callback"), shortHash(o.callback)),
    ),
  );
}

/** A rule stopped and needs its owner: why, and the fix. */
export function needsCard(o: { glyph: string; ruleName: string; tokenId: string; chainName: string; why: string; fix: string }): El {
  return stage(
    { testnet: TESTNET, right: chainTag(chainLogo(o.chainName), o.chainName) },
    box(
      { flexDirection: "column", gap: 14 },
      box({ alignItems: "center", gap: 12, fontSize: 30, color: C.down, fontWeight: 600 }, img(glyphUri(o.glyph, C.down), 40, { height: 28 }), `${o.ruleName} · #${o.tokenId}`),
      box({ fontSize: 64, fontWeight: 600, letterSpacing: -2 }, "Needs you"),
      box({ fontSize: 32, color: C.ink2, maxWidth: 1040, textWrap: "balance" }, o.why),
    ),
    box({ alignItems: "center", gap: 14, padding: "16px 22px", borderRadius: 16, background: C.downSoft, color: C.down, fontSize: 28, fontWeight: 500, alignSelf: "flex-start" }, `Fix: ${o.fix}`),
  );
}

/** Is it running: the measured loop, a polling bot beside it, the Watcher. */
export function statusCard(w: WhyData, watcher: { state: string; balance: number | null; fuel: string }): El {
  return stage(
    { title: "Status", testnet: TESTNET },
    box(
      { justifyContent: "space-between", alignItems: "flex-end", width: "100%" },
      box(
        { flexDirection: "column", gap: 8 },
        box({ fontSize: 30, color: C.ink3 }, "Measured median"),
        stopwatch(w.median?.ms ?? null, [true, true, true], 120),
        box({ fontSize: 30, color: C.ink2 }, w.median ? `p90 ${seconds(w.median.p90)} · ${w.median.samples} loops on Base` : "—"),
      ),
      box(
        { flexDirection: "column", gap: 12, alignItems: "flex-end" },
        box({ alignItems: "center", gap: 12, fontSize: 30 }, img(logo("reactive-mark.svg"), 36), TESTNET ? "Watcher on Reactive Lasna" : "Watcher on Reactive"),
        chip(watcher.state, watcher.state === "active" ? "up" : "down", 28),
        box({ alignItems: "baseline", gap: 8, fontSize: 30, color: C.ink2 }, watcher.balance != null ? `fuel ${watcher.balance.toFixed(2)}` : "fuel —", box({ fontFamily: MONO, fontSize: 28, alignItems: "baseline" }, ...(watcher.fuel.startsWith("l") ? [box({ fontFamily: TAIL_L, fontWeight: 500 }, "l"), watcher.fuel.slice(1)] : [watcher.fuel]))),
      ),
    ),
    w.bot ? box({ fontSize: 30, color: C.ink2 }, `A bot polling every ${seconds(w.bot.pollMs)}: p90 ${seconds(w.bot.p90Ms)}, and a server to run`) : null,
  );
}

/** The live loop (Testnet): its state and the latest press, with the three legs. */
export function loopCard(d: LoopData, label: string): El {
  const last = d.last;
  const done = last?.status === "done" && last.latencyMs != null;
  return stage(
    { title: "The live loop", testnet: TESTNET, right: chainTag(logo("base.svg"), d.chain.name) },
    box(
      { justifyContent: "space-between", alignItems: "flex-end" },
      box(
        { flexDirection: "column", gap: 8 },
        box({ fontSize: 30, color: C.ink3 }, done ? label.charAt(0).toUpperCase() + label.slice(1) : "Measured median"),
        stopwatch(done ? last!.latencyMs : (d.median?.ms ?? null), done ? [!!last!.swap, !!last!.reaction, !!last!.callback] : [true, true, true], 120),
      ),
      d.position ? box({ flexDirection: "column", alignItems: "flex-end", gap: 10 }, pairOf(d.position, 52), box({ fontSize: 30, color: C.ink2 }, `#${d.position.tokenId} · Follow the price`)) : null,
    ),
    box({ fontSize: 30, color: C.ink2 }, "One press: a real swap, and its rule re-ranges it on-chain."),
  );
}

/** Share: a position's PnL, the receipt kind (proof, not promotion): its rules, its range, and a QR to it. */
export function pnlCard(p: PositionV, actions: number, medianMs: number | null): El {
  const big = p.pnl?.pct != null ? pct(p.pnl.pct) : p.pnl ? signed(p.pnl.amount) : "—";
  const tone = p.pnl?.pct != null ? (big.startsWith("+") ? C.up : big.startsWith("−") ? C.down : C.ink2) : pnlColor(p.pnl?.amount);
  return stage(
    { testnet: TESTNET, right: chainTag(chainLogo(p.chainName), p.chainName) },
    box(
      { justifyContent: "space-between", alignItems: "flex-start" },
      box(
        { flexDirection: "column", gap: 14 },
        box(
          { alignItems: "center", gap: 20 },
          pairOf(p, 56),
          box({ flexDirection: "column" }, box({ fontSize: 34, fontWeight: 600 }, `${p.pair} · #${p.tokenId}`), box({ fontSize: 30, color: C.ink3 }, p.pnl ? `since ${date(p.pnl.since)}` : "")),
        ),
        // the hero figure in the sans: a monospace's full-width "1" and "." open gaps at this size ("+1 . 1%")
        box({ fontFamily: SANS, fontSize: 140, fontWeight: 600, letterSpacing: -4, lineHeight: 1, color: tone }, big),
        amountLine({ fontSize: 30, color: C.ink2, maxWidth: 820 }, `${p.pnl ? `${signed(p.pnl.amount)} ${p.quoteSymbol} · ` : ""}worth ${p.value != null ? money(p.value) : "—"} ${p.quoteSymbol}${actions ? ` · ${actions} rule action${actions === 1 ? "" : "s"}${medianMs != null ? `, median ${seconds(medianMs)}` : ""}` : ""}`, 30, true),
        ...(p.rules.length
          ? [box({ alignItems: "center", gap: 12, fontSize: 30 }, glyph(p.rules[0]!.glyph, 38), box({ fontWeight: 600 }, p.rules[0]!.name), box({ color: C.ink3 }, `· ${p.rules[0]!.state}${p.rules.length > 1 ? ` · +${p.rules.length - 1} more` : ""}`))]
          : []),
      ),
      box({ flexDirection: "column", alignItems: "center", gap: 8 }, qrImg(p.url, 190), box({ fontSize: 28, color: C.ink3 }, "Open in Tsuneni")),
    ),
    p.low != null && p.high != null ? watchLine({ low: p.low, high: p.high, price: p.price, inRange: p.inRange, notches: [...p.notches, ...p.keepNotches].map((n) => n.price), width: 1088, fmt: price }) : null,
  );
}

/** A list row (Rules, Activity): a mark, a title over a line, an optional middle pair, and chips at the right. */
function listRow(o: { mark?: El | null; title: string; tail?: string; badge?: El | null; sub: string; mid?: [string, string] | null; right: (El | null)[]; titleWidth?: number }, width: number): El {
  return box(
    { alignItems: "center", gap: 18, width, paddingBottom: 10, borderBottom: `2px solid ${C.line}` },
    o.mark ?? null,
    box(
      { flexDirection: "column", width: o.titleWidth ?? (o.mid ? 470 : 720), gap: 2 },
      o.tail || o.badge
        ? // a name first, its address quieter after it, then a chip (You)
          box(
            { alignItems: "center", gap: 12, lineHeight: 1.15 },
            box({ fontSize: 30, fontWeight: 600 }, clipWords(o.title, 24)),
            o.tail ? box({ fontSize: 28, color: C.ink3 }, o.tail) : null,
            o.badge ?? null,
          )
        : amountLine({ fontSize: 30, fontWeight: 600, lineHeight: 1.15 }, clipWords(o.title, o.mid ? 28 : 42), 28),
      box({ fontSize: 26, color: C.ink3, lineHeight: 1.15 }, clipWords(o.sub, o.mid ? 34 : 52)),
    ),
    o.mid ? box({ flexDirection: "column", width: 300, gap: 2, lineHeight: 1.15 }, box({ fontSize: 30 }, o.mid[0]), box({ fontSize: 26, color: C.ink3 }, o.mid[1])) : null,
    box({ flex: 1, justifyContent: "flex-end", alignItems: "center", gap: 14 }, ...o.right),
  );
}
/** A list under a card's header: it fills the card from the top (a short last page stays up, never sinks to the foot). */
const listBox = (...rows: El[]) => box({ flex: 1, flexDirection: "column", justifyContent: "flex-start", gap: 8, marginTop: 20 }, ...rows);
const pageTag = (page: number, pages: number) => (pages > 1 ? box({ fontSize: 30, color: C.ink3 }, `page ${page + 1} of ${pages}`) : null);

/** A page of rules (5 at most), what needs you first: each with its next trigger and its state. */
export function rulesCard(rows: RuleRowV[], page: number, pages: number, label: string): El {
  return stage(
    { title: `Rules · ${label}`, testnet: TESTNET, right: pageTag(page, pages) },
    listBox(
      ...rows.map((r) => {
        const [at, away] = r.next ? r.next.replace(/\u00a0/g, " ").split(" · ") : [null, null];
        const tone: Tone = r.needsYou ? "down" : (r.tone as Tone);
        return listRow(
          {
            mark: glyph(r.glyph, 40),
            title: r.name,
            sub: `${r.tokenId ? `#${r.tokenId} · ` : ""}${r.chainName.replace(/ Sepolia$| Chain$/, "")}`,
            mid: at ? [at, away ? (/^at /.test(away) ? away : `${away} away`) : "next trigger"] : null,
            right: [chip(r.needsYou ? "Needs you" : r.state, tone, 26)],
          },
          1088,
        );
      }),
    ),
  );
}

/** A page of what the rules did (5 at most), newest first: what, where and when, how fast, and how it ended. */
export function activityCard(
  rows: { title: string; sub: string; seconds: string | null; outcome: ActionV["outcome"]; label?: string; glyph?: string | null }[],
  page: number,
  pages: number,
  label: string,
  empty: string,
): El {
  // as the app's Activity rows: an acted row carries its verb and no chip; the rest one chip (Not filled, Skipped, Failed)
  const OUT: Record<ActionV["outcome"], [string, Tone]> = { done: ["Done", "up"], skipped: ["Skipped", "wait"], failed: ["Failed", "down"], unknown: ["Unknown", "muted"] };
  return stage(
    { title: `Activity · ${label}`, testnet: TESTNET, right: pageTag(page, pages) },
    rows.length
      ? listBox(
          // each row leads with its rule's glyph, as the app's Activity does
          ...rows.map((a) =>
            listRow(
              {
                mark: glyph(a.glyph ?? "keep", 38),
                title: a.title,
                sub: a.sub,
                right: [a.seconds ? box({ fontSize: 30, color: C.ink2 }, a.seconds) : null, a.outcome === "done" && !a.label ? null : chip(a.label ?? OUT[a.outcome][0], OUT[a.outcome][1], 26)],
              },
              1088,
            ),
          ),
        )
      : box({ fontSize: 34, color: C.ink2 }, empty),
  );
}

/** The top five: rank (#1 in the signal colour), the wallet's picture, its label or short address, a few facts, its
 *  figure in USDC. Figures and ranks come from the connector as every surface shows them (four decimals under a cent,
 *  equal figures sharing a rank). The chat's own wallet carries a chip: You when linked from Tsuneni, Watched when only
 *  watched. */
export function leadersCard(rows: LeaderRowV[], title: string, me?: { wallet: string; chip: string }): El {
  return stage(
    { title, testnet: TESTNET },
    listBox(
      ...rows.map((r) =>
        listRow(
          {
            mark: box(
              { alignItems: "center", gap: 14 },
              box({ width: 44, justifyContent: "center", fontSize: 34, fontWeight: 500, fontFamily: MONO, color: r.rank === 1 ? C.signalInk : C.ink3 }, String(r.rank)),
              walletDisc(r.wallet, 46),
            ),
            title: r.label ?? short(r.wallet),
            tail: r.label ? short(r.wallet) : undefined,
            badge: me && r.wallet === me.wallet ? chip(me.chip, me.chip === "You" ? "signal" : "muted", 22) : null,
            sub: r.short,
            titleWidth: 640,
            right: [
              box({ alignItems: "center", gap: 8, fontSize: 32, fontWeight: 600, color: pnlColor(r.score) }, r.figure, unit("USDC", 26, { color: C.ink2, fontSize: 26, fontWeight: 500 })),
            ],
          },
          1088,
        ),
      ),
    ),
  );
}

/** A wallet's picture: the gradient disc made from its address, with a hairline ring so a pale one holds its edge. */
function walletDisc(address: string, size: number): El {
  const p = walletPicture(address);
  return box({ width: size, height: size, borderRadius: size, border: `2px solid ${C.line}`, backgroundImage: `linear-gradient(${p.angle}deg, ${p.from}, ${p.to})` });
}

/** A board with nobody on it, at a full board's size: its one line large, and where to look instead under it. */
export function emptyBoardCard(title: string, big: string, sub: string): El {
  return stage(
    { title, testnet: TESTNET },
    box(
      { flex: 1, flexDirection: "column", justifyContent: "center", gap: 14, paddingBottom: 30 },
      box({ fontSize: 58, fontWeight: 600, letterSpacing: -1.5, lineHeight: 1.05 }, big),
      box({ fontSize: 30, color: C.ink3 }, sub),
    ),
  );
}

export const STRIP = { width: 1200, height: 360 } as const;
const clipWords = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The strip on a screen of words (Rules, Activity, Wallets, Settings, Help…): what it is, its one number, a few chips.
 *  Every screen of the panel is a picture so a tap edits the one pinned message: Telegram can't edit a picture into
 *  plain text, and the fresh message it would take drops the pin. */
export function stripCard(o: { title: string; big: string; line?: string; sub?: string; chips?: [string, Tone][] }): El {
  return stage(
    { title: clipWords(o.title, 44), testnet: TESTNET },
    box(
      { flexDirection: "column", gap: 10 },
      box({ fontSize: 58, fontWeight: 600, letterSpacing: -1.5, lineHeight: 1.05 }, clipWords(o.big, 32)),
      o.line ? box({ fontSize: 30, color: C.ink2, marginTop: -2, maxWidth: 1088, lineHeight: 1.25 }, clipWords(o.line, 120)) : null,
      o.sub || o.chips?.length
        ? box(
            { alignItems: "center", gap: 14 },
            ...(o.chips ?? []).slice(0, 4).map(([l, t]) => chip(l, t, 26)),
            o.sub ? box({ fontSize: 28, color: C.ink2 }, clipWords(o.sub, o.chips?.length ? 40 : 70)) : null,
          )
        : null,
    ),
  );
}

/** The empty-chat picture (BotFather's description picture, 640×360): the seal, the promise, the loop. */
export function descriptionPicture(medianMs: number | null): El {
  return box(
    { width: "100%", height: "100%", flexDirection: "column", background: C.bg, color: C.ink, fontFamily: SANS },
    TESTNET
      ? box(
          { height: 26, background: C.testnetSoft, borderBottom: `1px solid ${C.testnetLine}`, alignItems: "center", justifyContent: "center", gap: 6, fontSize: 13, color: C.testnetInk },
          wrench(13, C.testnet),
          box({ fontWeight: 600 }, "Testnet"),
          box({}, "·"),
          box({}, "test funds, test prices"),
        )
      : null,
    box(
      { flex: 1, flexDirection: "column", justifyContent: "space-between", padding: "22px 34px 26px" },
      box({ alignItems: "center", gap: 12, fontSize: 24, fontWeight: 600 }, sealImg(36), "Tsuneni"),
      box({ flexDirection: "column", gap: 10 }, box({ fontSize: 32, fontWeight: 600, letterSpacing: -1, lineHeight: 1.1 }, HERO), box({ fontSize: 17, color: C.ink2, lineHeight: 1.35 }, HERO_SUB)),
      box(
        { alignItems: "center", gap: 8, fontSize: 16, color: C.ink2 },
        img(logo("base.svg"), 18, { borderRadius: 4 }),
        "Swap on Base",
        box({ color: C.ink3 }, "→"),
        img(logo("reactive-mark.svg"), 18),
        "Reactive",
        box({ color: C.ink3 }, "→"),
        img(logo("base.svg"), 18, { borderRadius: 4 }),
        "Callback on Base",
        box({ fontWeight: 600, color: C.signalInk, marginLeft: 4 }, medianMs != null ? `${seconds(medianMs)} median` : ""),
      ),
    ),
  );
}

export { text };
