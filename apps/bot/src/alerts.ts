// Alerts: new messages (never edits of the panel), each with its next step as the first button.
//  · What a rule did, from the indexer's /recent every few seconds: acted (a picture with the latency and the three
//    transactions, edited in place when Reactive's leg is indexed a moment later), skipped, failed or stopped.
//  · What a copy did for a wallet that follows another, from the indexer's /recent-copies on the same clock: a copied
//    swap or position (the same picture, the leader's transaction first), a skip worth knowing, or what needs you.
//  · What changed, from the app's connector every minute: out of range with nothing watching, back in range, near a
//    range edge, near a trigger, a rule stopped, a gas budget running low. Sent once per change, never repeated.
//  · A daily summary at the hour each chat chose.
// Each chat picks a level per kind (on, silent, off); muting and quiet hours take the sound away, never the message.
import type { Bot } from "grammy";
import { InlineKeyboard, InputFile } from "grammy";
import { type PositionV, activity, position, positions, rules } from "./data.ts";
import { type AlertKind, type Chat, audience, chat, claim, dailyDue, followedAddresses, incomplete, mutedPositions, sentMessage, swapState, wallets } from "./db.ts";
import { esc, money, price, seconds, short, signed } from "./format.ts";
import { CHAIN_ID, chainCode, labelOf, lowBudgets } from "./panels.ts";
import { actedCard, homeCard, needsCard } from "./render/cards.ts";
import { png } from "./render/draw.ts";
import { APP_URL, DEMO_LEADER, INDEXER, REACTIVE_TX, TESTNET, chainName, didWhat, reasonText, ruleName, tokenOf, txUrl, units } from "./words.ts";
import { seen } from "./bot.ts";

type Action = {
  id: string;
  chainId: number;
  kind: "reactive" | "owner-run" | "arrival" | "baseline";
  ruleId: string | null;
  /** the rule's own key (chain, Executor, number): numbers restart with each Executor generation */
  ruleKey: string | null;
  owner: string | null;
  status: number | null;
  reason: number | null;
  tokenId: string | null;
  newTokenId: string | null;
  /** a token order's fill: "0" when it met no liquidity within its slippage and sent the tokens back */
  swappedIn: string | null;
  callbackTx: string;
  callbackTimeMs: string | null;
  proof: { originTx: string | null; originChainId: number | null; reactiveTx: string | null; latencyMs: string | null } | null;
  rule: { trigger: number; action: number; triggerChainId: number | null } | null;
};

export const health = { lastPoll: 0, lastStates: 0, lastError: null as string | null, sent: 0 };

// ── who hears what ───────────────────────────────────────────────────────────────────────────────────────────────

/** Local hour on the chat's clock (UTC when it never said). */
const localHourNow = (c: Chat) => new Date(Date.now() + (c.tz ?? 0) * 60_000).getUTCHours();
/** Should this chat get this kind, and with sound? null = not at all. */
function delivery(c: Chat, kind: AlertKind, linked: boolean): { silent: boolean } | null {
  // a wallet you only watch (not yours to fix) tells you what its rules did, nothing else
  if (!linked && kind !== "acted" && kind !== "moves" && kind !== "copies" && kind !== "digest") return null;
  const level = c.levels[kind];
  if (level === "off") return null;
  const h = localHourNow(c);
  const quiet = c.quiet && (h >= 22 || h < 7);
  return { silent: level === "silent" || !!c.pausedUntil || quiet };
}

const tag = (label: string | null) => (label ? ` #${label.replace(/[^\p{L}\p{N}_]/gu, "")}` : "");
/** An alert's caption is its notification: one line (the picture and the buttons carry the rest; every picture has the
 *  Testnet band). The rules: context/product-fidelity/surfaces/telegram.md T2, T3. */
const bare = (chain: string) => chain.replace(/ Sepolia$/, "");

// reasons a rule can't fix on its own: the owner has to do something
const NEEDS: Record<number, { fix: string; to: (a: Action) => string }> = {
  5: { fix: "Top up the gas budget", to: () => `${APP_URL}/settings#permissions` },
  6: { fix: "It left your wallet: the rule stops", to: (a) => posUrl(a) },
  7: { fix: "Allow Tsuneni on it again", to: (a) => posUrl(a) },
  17: { fix: "Top up the token or renew the allowance", to: () => `${APP_URL}/settings#permissions` },
  19: { fix: "Renew the rule", to: (a) => `${posUrl(a)}${a.ruleId ? `?rule=${a.ruleId}&do=renew` : ""}` },
};
const posUrl = (a: Action) => (a.tokenId && a.tokenId !== "0" ? `${APP_URL}/positions/v4/${a.chainId === CHAIN_ID.u ? "unichain" : "base"}/${a.tokenId}` : `${APP_URL}/portfolio/${a.owner}`);
const proofUrl = (a: Action) => `${APP_URL}/portfolio/${a.owner}?action=${encodeURIComponent(a.id)}`;
const codeOf = (chainId: number) => (chainId === CHAIN_ID.u ? "u" : "b");

/** A token order that reported done with nothing swapped: no fill, so it is told as a skip. */
const unfilled = (a: Action) => a.status === 0 && a.swappedIn === "0";

function kindOf(a: Action): AlertKind | null {
  if (a.kind === "baseline" || a.kind === "owner-run") return null; // the comparison bot, and the owner's own Act now
  if (a.kind === "arrival" || (a.status === 0 && a.rule?.action === 6)) return "moves";
  if (unfilled(a)) return "skipped";
  if (a.status === 0) return "acted";
  if (a.status === 2) return "needs";
  return a.reason != null && NEEDS[a.reason] ? "needs" : "skipped";
}

// ── what a rule did ──────────────────────────────────────────────────────────────────────────────────────────────

/** The position an action left (a re-range's new id), for the card's pair and range, when the app can read it. */
async function positionAfter(a: Action): Promise<PositionV | null> {
  const id = a.newTokenId && a.newTokenId !== "0" ? a.newTokenId : a.tokenId;
  if (!id || id === "0") return null;
  return (await position(a.chainId === CHAIN_ID.u ? "unichain" : "base", id, true).catch(() => null))?.position ?? null;
}

export async function message(a: Action, label: string | null) {
  const p = await positionAfter(a);
  const rule = p?.rules.find((r) => r.key === a.ruleKey);
  const name = rule?.name ?? (a.rule ? ruleName(a.rule) : "A rule");
  const glyph = rule?.glyph ?? (a.rule?.action === 1 ? "keep" : a.rule?.action === 2 ? (a.rule.trigger === 5 ? "trailing" : "exit-falls") : a.rule?.action === 3 || a.rule?.action === 4 ? "fees" : a.rule?.action === 5 ? "order" : a.rule?.action === 6 ? "move" : "keep");
  const onPosition = !!(a.tokenId && a.tokenId !== "0");
  const where = onPosition ? `#${a.tokenId}` : (label ?? "your wallet");
  const hashtag = onPosition ? tag(label) : ""; // a token rule already names its wallet in the title
  const pr = a.proof;
  const complete = !!(pr?.originTx && pr.reactiveTx && pr.latencyMs != null);
  const latency = pr?.latencyMs != null ? Number(pr.latencyMs) : null;
  const unichain = a.chainId === CHAIN_ID.u;
  const kb = new InlineKeyboard();

  if (a.status === 0 && !unfilled(a)) {
    const moved = a.newTokenId && a.newTokenId !== "0" && a.newTokenId !== a.tokenId ? ` → #${a.newTokenId}` : "";
    const other = chainName(a.chainId === CHAIN_ID.u ? CHAIN_ID.b : CHAIN_ID.u).replace(/ Sepolia$/, "");
    const headline =
      a.kind === "arrival"
        ? `Arrived on ${chainName(a.chainId).replace(/ Sepolia$/, "")} as #${a.newTokenId && a.newTokenId !== "0" ? a.newTokenId : a.tokenId}`
        : a.rule?.action === 6 && !moved
          ? `Moved ${where} to ${other} · arriving through Across`
          : `${didWhat(a.rule?.action ?? null)} ${where}${moved}`;
    const nameBit = a.kind === "arrival" || a.rule?.action === 6 || a.rule?.action === 7 ? "" : ` · ${esc(name)}`;
    if (pr?.originTx) kb.url("Swap ↗", txUrl(pr.originChainId ?? a.chainId, pr.originTx));
    if (pr?.reactiveTx) kb.url("Reactive ↗", `${REACTIVE_TX}${pr.reactiveTx}`);
    kb.url("Callback ↗", txUrl(a.chainId, a.callbackTx)).row();
    kb.url("🧾 See the proof ↗", proofUrl(a)).primary().row();
    const tid = (a.newTokenId && a.newTokenId !== "0" ? a.newTokenId : a.tokenId) ?? "";
    const leftChain = a.kind !== "arrival" && a.rule?.action === 6 && !moved; // a cross-chain Move: the arrival alert opens the new one
    if (tid && tid !== "0" && !leftChain) kb.text("📈 Position", `v1:o:p:${codeOf(a.chainId)}:${tid}`).text("📤 Share", `v1:pnl:${codeOf(a.chainId)}:${tid}`).text("🔕 Silence", `v1:pq:${codeOf(a.chainId)}:${tid}`);
    // Follow the price without a swap re-mints the same width just beside the price, all in one token, so the new position
    // starts out of range on purpose: said the way the app's proof sheet says it (the price isn't inside the new range)
    const beside = a.rule?.action === 1 && !!moved && p && !p.closed && !p.inRange && p.price != null && p.low != null && p.high != null ? p : null;
    const above = !!beside && beside.price! > beside.high!;
    const besideNote = beside ? `All ${above ? beside.quoteSymbol : beside.baseSymbol} · earns again ${above ? "under" : "over"} ${price(above ? beside.high! : beside.low!)} ${beside.quoteSymbol}` : null;
    // the notification: what it did and how fast; the rule, chain, three transactions and "beside the price" are on the card
    const text = `✅ <b>${esc(headline.split(" · ")[0]!)}</b> · ${latency != null ? `<b>${seconds(latency)}</b>` : "timing soon"}${hashtag}`;
    const draw = () => actedCard({ glyph, ruleName: name, headline, chainName: chainName(a.chainId), latencyMs: latency, precision: unichain ? "s" : "ms", swap: pr?.originTx ?? null, reaction: pr?.reactiveTx ?? null, callback: a.callbackTx, position: p, beside: besideNote, dest: leftChain ? chainName(a.chainId === CHAIN_ID.u ? CHAIN_ID.b : CHAIN_ID.u) : null });
    return { text, kb, complete, draw };
  }

  const why = unfilled(a) ? "no liquidity within its slippage, the tokens went back" : a.reason === 8 ? (a.rule?.action === 5 ? "price moved past your order's limit" : "price moved past the drift limit") : a.reason ? (reasonText[a.reason] ?? `reason ${a.reason}`) : "no reason given";
  const Why = why[0]!.toUpperCase() + why.slice(1);
  const need = a.reason != null ? NEEDS[a.reason] : undefined;
  if (a.status === 2 || need) {
    const fix = need?.fix ?? "See what happened";
    kb.url(`⚠️ ${fix} ↗`, need ? need.to(a) : proofUrl(a)).danger().row();
    if (onPosition) kb.text("📈 Position", `v1:o:p:${codeOf(a.chainId)}:${a.tokenId}`).text("🔕 Silence", `v1:pq:${codeOf(a.chainId)}:${a.tokenId}`);
    const text = `⚠️ <b>${esc(name)} on ${esc(where)} needs you</b>: ${esc(why)}${a.status === 2 ? ", the action failed" : ""}${hashtag}`;
    const draw = () => needsCard({ glyph, ruleName: name, tokenId: a.tokenId && a.tokenId !== "0" ? a.tokenId : "—", chainName: chainName(a.chainId), why: `${Why}. Nothing moved.`, fix });
    return { text, kb, complete: true, draw };
  }
  kb.url("Why ↗", proofUrl(a)).text("Turn off skip alerts", "v1:qk:skipped");
  const text = `⏭ <b>${esc(name)} ${unfilled(a) ? "not filled" : "skipped"}</b> on ${esc(where)}: ${esc(why)}${hashtag}`;
  return { text, kb, complete: true, draw: null };
}

// ── what a copy did ──────────────────────────────────────────────────────────────────────────────────────────────

type Copy = {
  id: string;
  chainId: number;
  owner: string | null;
  leader: string | null;
  /** 8 positions · 9 swaps */
  action: number | null;
  closing: boolean | null;
  state: "sent" | "held" | "done" | "skipped" | "failed";
  status: number | null;
  reason: number | null;
  tokenId: string | null;
  leaderTokenId: string | null;
  spent: string | null;
  got: string | null;
  tokenIn: string | null;
  tokenOut: string | null;
  originTx: string | null;
  originChainId: number | null;
  reactiveTx: string | null;
  callbackTx: string | null;
  callbackTimeMs: string | null;
  latencyMs: string | null;
  precision: string | null;
};

// skips that are the follow working as set (a direction or pool it doesn't copy, dust and gifts under its minimum, a
// copy already closed): told nowhere, or a stranger's gifts would reach Telegram
const QUIET_COPY = new Set([37, 39, 40, 43]);
// skips only the follower can fix: the copy budget, the Permit2 allowance, the token balance
const COPY_NEEDS: Record<number, string> = { 5: "Top up the copy budget", 17: "Top up the token or renew the allowance", 38: "Renew the allowance" };

function copyKind(c: Copy): AlertKind | null {
  if (c.state === "done") return "copies";
  if (c.state === "failed" || (c.reason != null && COPY_NEEDS[c.reason])) return "needs";
  if (c.state === "skipped" && !(c.reason != null && QUIET_COPY.has(c.reason))) return "skipped";
  return null; // still on its way, or held
}

const leaderName = (c: Copy) => (c.leader && c.leader.toLowerCase() === DEMO_LEADER ? "the demo trader" : c.leader ? short(c.leader) : "a wallet");
const copyProof = (c: Copy) => `${APP_URL}/portfolio/${c.owner}?action=${encodeURIComponent(`copy:${c.id}`)}`;

/** A swap copy's two sides: "Bought 0.0000582 WETH" and "for 0.25 USDC" (USDC sold is a buy of the other token). */
function swapSides(c: Copy): { head: string; sub: string } | null {
  const tin = tokenOf(c.chainId, c.tokenIn);
  const tout = tokenOf(c.chainId, c.tokenOut);
  if (!tin || !tout || !c.spent || c.spent === "0") return null;
  const paid = `${units(c.spent, tin.decimals)} ${tin.symbol}`;
  const got = `${units(c.got ?? "0", tout.decimals)} ${tout.symbol}`;
  return tin.symbol === "USDC" ? { head: `Bought ${got}`, sub: `for ${paid}` } : { head: `Sold ${paid}`, sub: `for ${got}` };
}

export async function copyMessage(c: Copy, label: string | null) {
  const who = leaderName(c);
  const hashtag = tag(label);
  const kb = new InlineKeyboard();
  const pr = { originTx: c.originTx, reactiveTx: c.reactiveTx, latencyMs: c.latencyMs };
  const latency = pr.latencyMs != null ? Number(pr.latencyMs) : null;
  const complete = !!(pr.originTx && pr.reactiveTx && latency != null);
  const lp = c.action === 8;
  const tid = c.tokenId && c.tokenId !== "0" ? c.tokenId : null;

  if (c.state === "done") {
    const sides = lp ? null : swapSides(c);
    const head = lp ? (c.closing ? `Closed your copy${tid ? ` #${tid}` : ""}` : `Copied a position${tid ? ` as #${tid}` : ""}`) : (sides?.head ?? "Copied a swap");
    const sub = lp ? (c.closing ? `${who} closed theirs` : `${who} opened one`) : `${sides ? `${sides.sub} · ` : ""}copying ${who}`;
    if (pr.originTx) kb.url("Theirs ↗", txUrl(c.originChainId ?? c.chainId, pr.originTx));
    if (pr.reactiveTx) kb.url("Reactive ↗", `${REACTIVE_TX}${pr.reactiveTx}`);
    if (c.callbackTx) kb.url("Copy ↗", txUrl(c.chainId, c.callbackTx));
    kb.row().url("🧾 See the proof ↗", copyProof(c)).primary().row();
    if (lp && tid && !c.closing) kb.text("📈 Position", `v1:o:p:${codeOf(c.chainId)}:${tid}`).text("🔕 Silence", `v1:pq:${codeOf(c.chainId)}:${tid}`);
    const opened = lp && tid && !c.closing ? ((await position(c.chainId === CHAIN_ID.u ? "unichain" : "base", tid, true).catch(() => null))?.position ?? null) : null;
    const text = `🪞 <b>${esc(head)}</b> · ${lp ? esc(sub) : `copied ${esc(who)}`} · ${latency != null ? `<b>${seconds(latency)}</b>` : "timing soon"}${hashtag}`;
    const draw = () =>
      actedCard({
        glyph: "copy",
        ruleName: lp ? "Copy · positions" : "Copy · swaps",
        headline: `${head} · ${sub}`,
        chainName: chainName(c.chainId),
        latencyMs: latency,
        precision: c.precision === "s" || c.chainId === CHAIN_ID.u ? "s" : "ms",
        swap: pr.originTx,
        reaction: pr.reactiveTx,
        callback: c.callbackTx ?? "",
        position: opened,
        originLabel: "Theirs",
      });
    return { text, kb, complete, draw };
  }

  // a copy's slippage is measured from the leader's fill, and a copy isn't "armed": its own words for 32
  const why = c.reason === 32 ? "the pool couldn't fill it within your slippage of their price" : c.reason != null ? (reasonText[c.reason] ?? `reason ${c.reason}`) : "no reason given";
  const what = lp ? (c.closing ? "closing a copy" : "a position copy") : "a swap copy";
  const fix = c.reason != null ? COPY_NEEDS[c.reason] : undefined;
  if (c.state === "failed" || fix) {
    kb.url(`⚠️ ${fix ?? "See what happened"} ↗`, fix ? `${APP_URL}/portfolio/${c.owner}?tab=copying` : copyProof(c)).danger().row();
    kb.url("Why ↗", copyProof(c));
    const text = `⚠️ <b>Copying ${esc(who)} needs you</b>: ${esc(why)}${c.state === "failed" ? ", the copy failed" : ""}${hashtag}`;
    return { text, kb, complete: true, draw: null };
  }
  kb.url("Why ↗", copyProof(c)).text("Turn off skip alerts", "v1:qk:skipped");
  const text = `⏭ <b>Skipped ${what}</b> of ${esc(who)}: ${esc(why)}${hashtag}`;
  return { text, kb, complete: true, draw: null };
}

/** The latest copies; an indexer from before copy trading answers 404, which is simply none. */
async function recentCopies(): Promise<Copy[]> {
  const r = await fetch(`${INDEXER}/recent-copies`, { signal: AbortSignal.timeout(10_000) });
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(`indexer /recent-copies ${r.status}`);
  return (await r.json()) as Copy[];
}

async function recent(): Promise<Action[]> {
  const r = await fetch(`${INDEXER}/recent`, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`indexer /recent ${r.status}`);
  return (await r.json()) as Action[];
}

async function deliver(bot: Bot, chatId: number, m: { text: string; kb: InlineKeyboard; draw: (() => ReturnType<typeof actedCard>) | null }, silent: boolean) {
  if (m.draw) {
    const sent = await bot.api.sendPhoto(chatId, new InputFile(await png(m.draw()), "tsuneni.png"), { caption: m.text, parse_mode: "HTML", reply_markup: m.kb, disable_notification: silent });
    return sent.message_id;
  }
  const sent = await bot.api.sendMessage(chatId, m.text, { parse_mode: "HTML", reply_markup: m.kb, disable_notification: silent, link_preview_options: { is_disabled: true } });
  return sent.message_id;
}

export async function tickActions(bot: Bot) {
  const actions = await recent();
  health.lastPoll = Date.now();
  seen.alertsReadAt = health.lastPoll;
  const byId = new Map(actions.map((a) => [a.id, a]));
  const now = Date.now();
  for (const a of actions) {
    const kind = kindOf(a);
    const owner = a.owner?.toLowerCase();
    if (!kind || !owner) continue;
    const at = Number(a.callbackTimeMs ?? 0);
    if (!at || now - at > 10 * 60_000) continue;
    const chats = await audience(owner);
    for (const f of chats) {
      if (at < f.since) continue;
      const c = await chat(f.chatId);
      const how = delivery(c, kind, f.linked);
      if (!how) continue;
      // a silenced position's alerts still come, without sound (🔕 means silent everywhere; nothing is dropped)
      const silent = how.silent || (!!a.tokenId && (await mutedPositions(f.chatId)).has(`${a.chainId}:${a.tokenId}`));
      const key = `action:${a.id}`;
      if (!(await claim(key, f.chatId))) continue;
      try {
        const m = await message(a, f.label);
        const id = await deliver(bot, f.chatId, m, silent);
        await sentMessage(key, f.chatId, id, m.complete);
        health.sent++;
        // a stop it already told about isn't told again by the state check
        if (kind === "needs" && a.ruleKey) await swapState(owner, `rule:${a.ruleKey}`, "needs");
      } catch (e) {
        health.lastError = String(e).slice(0, 200);
      }
    }
  }
  // what copies did, on the same clock (a follower's own wallet, or one a chat watches)
  const copies = await recentCopies().catch((e) => {
    health.lastError = `copies: ${String(e).slice(0, 180)}`;
    return [] as Copy[];
  });
  const copyById = new Map(copies.map((c) => [c.id, c]));
  for (const c of copies) {
    const kind = copyKind(c);
    const owner = c.owner?.toLowerCase();
    if (!kind || !owner) continue;
    const at = Number(c.callbackTimeMs ?? 0);
    if (!at || now - at > 10 * 60_000) continue;
    for (const f of await audience(owner)) {
      if (at < f.since) continue;
      const how = delivery(await chat(f.chatId), kind, f.linked);
      if (!how) continue;
      const silent = how.silent || (c.action === 8 && !!c.tokenId && (await mutedPositions(f.chatId)).has(`${c.chainId}:${c.tokenId}`));
      const key = `copy:${c.id}`;
      if (!(await claim(key, f.chatId))) continue;
      try {
        const m = await copyMessage(c, f.label);
        const id = await deliver(bot, f.chatId, m, silent);
        await sentMessage(key, f.chatId, id, m.complete);
        health.sent++;
      } catch (e) {
        health.lastError = String(e).slice(0, 200);
      }
    }
  }
  // an acted or copied alert sent before Reactive's leg was indexed: redraw it once the proof is complete
  for (const s of await incomplete()) {
    const c = s.eventKey.startsWith("copy:") ? copyById.get(s.eventKey.slice(5)) : undefined;
    const a = c ? undefined : byId.get(s.eventKey.replace(/^action:/, ""));
    const owner = (a?.owner ?? c?.owner)?.toLowerCase();
    if ((!a && !c) || !owner) continue;
    // the chat's own name for the wallet, so the redrawn alert keeps its hashtag
    const label = (await audience(owner).catch(() => [])).find((f) => f.chatId === s.chatId)?.label ?? null;
    const m = await (a ? message(a, label) : copyMessage(c!, label)).catch(() => null);
    if (!m?.complete || !m.draw) continue;
    try {
      await bot.api.editMessageMedia(s.chatId, s.messageId, { type: "photo", media: new InputFile(await png(m.draw()), "tsuneni.png"), caption: m.text, parse_mode: "HTML" }, { reply_markup: m.kb });
    } catch {
      // unchanged or deleted: either way it's settled
    }
    await sentMessage(s.eventKey, s.chatId, s.messageId, true);
  }
}

// ── what changed ─────────────────────────────────────────────────────────────────────────────────────────────────

async function tell(bot: Bot, address: string, kind: AlertKind, build: (label: string | null) => { text: string; kb: InlineKeyboard }, tokenKey?: string) {
  for (const f of await audience(address)) {
    const c = await chat(f.chatId);
    const how = delivery(c, kind, f.linked);
    if (!how) continue;
    const silent = how.silent || (!!tokenKey && (await mutedPositions(f.chatId)).has(tokenKey));
    const m = build(f.label);
    try {
      await bot.api.sendMessage(f.chatId, m.text, { parse_mode: "HTML", reply_markup: m.kb, disable_notification: silent, link_preview_options: { is_disabled: true } });
      health.sent++;
    } catch (e) {
      health.lastError = String(e).slice(0, 200);
    }
  }
}

const nearPct = (a: number, b: number) => (Math.abs(a - b) / b) * 100;

async function checkAddress(bot: Bot, address: string) {
  const [ps, rs, low, thresholds] = await Promise.all([
    positions(address, true),
    rules(address, true).catch(() => null),
    lowBudgets(address).catch(() => null),
    audience(address).then(async (fs) => [...new Set(await Promise.all(fs.map(async (f) => (await chat(f.chatId)).near)))]),
  ]);
  for (const p of ps.positions) {
    const pk = `${p.chainId}:${p.tokenId}`;
    const c = chainCode(p.chainKey);
    const posButton = (kb: InlineKeyboard) => kb.text("📈 Position", `v1:o:p:${c}:${p.tokenId}`).text("🔕 Silence", `v1:pq:${c}:${p.tokenId}`);
    const hasKeep = p.rules.some((r) => r.glyph === "keep" && r.tone === "signal");
    const range = p.low != null && p.high != null ? `${price(p.low)}–${price(p.high)} ${esc(p.quoteSymbol)}${TESTNET ? " (test prices)" : ""}` : "its range";
    const prev = await swapState(address, `pos:${pk}`, p.closed ? "closed" : p.inRange ? "in" : "out");
    if (prev === "in" && !p.inRange && !p.closed && !hasKeep) {
      await tell(
        bot,
        address,
        "out",
        (label) => ({
          text: `🔴 <b>#${p.tokenId} is out of range</b> · ${esc(bare(p.chainName))} · no fees, no rule on it${tag(label)}`,
          kb: posButton(new InlineKeyboard().url("＋ Keep it in range ↗", `${p.url}?add=keep`).primary().row()),
        }),
        pk,
      );
    }
    if (prev === "out" && p.inRange) {
      await tell(bot, address, "back", (label) => ({ text: `🟢 <b>#${p.tokenId} is back in range</b> · ${esc(bare(p.chainName))} · earning again${tag(label)}`, kb: posButton(new InlineKeyboard()) }), pk);
    }
    for (const near of thresholds) {
      // near a range edge (only when no Follow the price watches it)
      if (!hasKeep && p.inRange && p.price != null && p.low != null && p.high != null) {
        const d = Math.min(nearPct(p.price, p.low), nearPct(p.high, p.price));
        const was = await swapState(address, `edge:${pk}:${near}`, d <= near ? "near" : "far");
        if (was === "far" && d <= near)
          await tell(bot, address, "edge", (label) => ({
            text: `🟠 <b>#${p.tokenId} is ${d.toFixed(1)}% from its range edge</b> · ${range} · no rule on it${tag(label)}`,
            kb: posButton(new InlineKeyboard().url("＋ Keep it in range ↗", `${p.url}?add=keep`).primary().row()),
          }), pk);
      }
      // near a rule's trigger (an exit, a trailing stop, an order)
      if (p.price != null && p.notches.length) {
        const n = p.notches.reduce((best, x) => (nearPct(p.price!, x.price) < nearPct(p.price!, best.price) ? x : best));
        const d = nearPct(p.price, n.price);
        const was = await swapState(address, `trig:${pk}:${near}`, d <= near ? "near" : "far");
        if (was === "far" && d <= near) {
          const r = p.rules.find((x) => x.glyph === n.kind) ?? p.rules[0];
          await tell(bot, address, "trigger", (label) => ({
            text: `🎯 <b>${esc(r?.name ?? "A rule")} on #${p.tokenId} is ${d.toFixed(1)}% from its trigger</b> · ${price(n.price)} ${esc(p.quoteSymbol)}${TESTNET ? " (test price)" : ""}${tag(label)}`,
            kb: posButton(new InlineKeyboard().url("✏️ Edit in Tsuneni ↗", r ? `${p.url}?rule=${r.ruleId}&do=edit` : p.url).row()),
          }), pk);
        }
      }
    }
  }
  // a rule that stopped and needs its owner (the action alert may already have said so)
  for (const r of rs?.rules ?? []) {
    const was = await swapState(address, `rule:${r.key}`, r.needsYou ? "needs" : "ok");
    if (was === "ok" && r.needsYou)
      await tell(
        bot,
        address,
        "needs",
        (label) => ({
          text: `⚠️ <b>${esc(r.name)}${r.tokenId ? ` on #${r.tokenId}` : ""} needs you</b>: ${esc(r.needsYou!)}${tag(label)}`,
          kb: new InlineKeyboard().url("⚠️ Fix it in Tsuneni ↗", r.positionUrl ?? rs!.accountUrl).danger(),
        }),
        r.tokenId ? `${r.chainId}:${r.tokenId}` : undefined,
      );
  }
  // a gas budget under ≈ 10 actions on a chain with rules running
  if (low) {
    const lowOn = new Set(low.map((x) => x.chainId));
    for (const chainId of [CHAIN_ID.b, CHAIN_ID.u]) {
      const was = await swapState(address, `budget:${chainId}`, lowOn.has(chainId) ? "low" : "ok");
      if (was === "ok" && lowOn.has(chainId)) {
        const b = low.find((x) => x.chainId === chainId)!;
        await tell(bot, address, "budget", (label) => ({
          text: `⛽ <b>Gas budget low on ${esc(bare(chainName(chainId)))}</b> · about ${Math.floor(Number(b.balance) / 4e12)} actions left${tag(label)}`,
          kb: new InlineKeyboard().url("⛽ Top up ↗", `${APP_URL}/settings#permissions`).primary(),
        }));
      }
    }
  }
}

export async function tickStates(bot: Bot) {
  for (const address of await followedAddresses()) {
    try {
      await checkAddress(bot, address);
    } catch (e) {
      health.lastError = `state ${short(address)}: ${String(e).slice(0, 160)}`;
    }
  }
  health.lastStates = Date.now();
}

// ── the daily summary ────────────────────────────────────────────────────────────────────────────────────────────

export async function tickDigest(bot: Bot) {
  const due = await dailyDue(new Date().getUTCHours());
  for (const chatId of due) {
    try {
      const c = await chat(chatId);
      const ws = await wallets(chatId);
      const w = ws.find((x) => x.address === c.active) ?? ws[0];
      if (!w) continue;
      const how = delivery(c, "digest", true);
      if (!how) continue;
      const label = labelOf(w);
      const [ps, act] = await Promise.all([positions(w.address, true), activity(w.address, true).catch(() => null)]);
      const day = (act?.actions ?? []).filter((a) => Date.now() - a.at < 86_400_000);
      const done = day.filter((a) => a.outcome === "done");
      const s = ps.summary;
      const needs = ps.positions.filter((p) => p.needsYou);
      // the picture is Home's (value, PnL, positions): the caption is the day's actions and what needs you
      const fastest = done.map((a) => a.latencyMs ?? Infinity).filter(Number.isFinite);
      const text = [
        `🗓 <b>Your day</b> · ${esc(label)} · ${done.length} action${done.length === 1 ? "" : "s"}${day.length > done.length ? `, ${day.length - done.length} skipped` : ""}${fastest.length ? `, fastest ${seconds(Math.min(...fastest))}` : ""}`,
        ...(needs.length ? [`⚠️ ${needs.map((p) => `#${p.tokenId}`).join(", ")} out of range with no rule`] : []),
      ].join("\n");
      const shown = ps.positions.slice(0, 2);
      await bot.api.sendPhoto(chatId, new InputFile(await png(homeCard({ ...ps, positions: shown }, label)), "tsuneni.png"), {
        caption: text,
        parse_mode: "HTML",
        disable_notification: how.silent,
        reply_markup: new InlineKeyboard().text("📈 Positions", "v1:o:pos:0").text("🧾 Activity", "v1:o:act:0:a"),
      });
      health.sent++;
    } catch (e) {
      health.lastError = `digest: ${String(e).slice(0, 160)}`;
    }
  }
}

// ── the clocks ───────────────────────────────────────────────────────────────────────────────────────────────────

function every(ms: number, work: () => Promise<void>) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await work();
    } catch (e) {
      health.lastError = String(e).slice(0, 200);
    } finally {
      running = false;
    }
  };
  void run();
  return setInterval(run, ms);
}

export function startAlerts(bot: Bot) {
  every(4_000, () => tickActions(bot));
  every(60_000, () => tickStates(bot));
  every(5 * 60_000, () => tickDigest(bot));
}

