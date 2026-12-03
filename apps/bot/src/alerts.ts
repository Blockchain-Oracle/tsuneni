// Alerts: new messages (never edits of the panel), each with its next step as the first button.
//  · What a rule did, from the indexer's /recent every few seconds: acted (a picture with the latency and the three
//    transactions, edited in place when Reactive's leg is indexed a moment later), skipped, failed or stopped.
//  · What changed, from the app's connector every minute: out of range with nothing watching, back in range, near a
//    range edge, near a trigger, a rule stopped, a gas budget running low. Sent once per change, never repeated.
//  · A daily summary at the hour each chat chose.
// Each chat picks a level per kind (on, silent, off); muting and quiet hours take the sound away, never the message.
import type { Bot } from "grammy";
import { InlineKeyboard, InputFile } from "grammy";
import { type PositionV, activity, position, positions, rules } from "./data.ts";
import { type AlertKind, type Chat, audience, chat, claim, dailyDue, followedAddresses, incomplete, mutedPositions, sentMessage, swapState, wallets } from "./db.ts";
import { esc, money, price, seconds, short, signed } from "./format.ts";
import { CHAIN_ID, MODE_NAME, chainCode, labelOf, lowBudgets } from "./panels.ts";
import { actedCard, homeCard, needsCard } from "./render/cards.ts";
import { png } from "./render/draw.ts";
import { APP_URL, INDEXER, REACTIVE_TX, TESTNET, chainName, didWhat, reasonText, ruleName, txUrl } from "./words.ts";
import { seen } from "./bot.ts";

type Action = {
  id: string;
  chainId: number;
  kind: "reactive" | "owner-run" | "arrival" | "baseline";
  ruleId: string | null;
  owner: string | null;
  status: number | null;
  reason: number | null;
  tokenId: string | null;
  newTokenId: string | null;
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
  if (!linked && kind !== "acted" && kind !== "moves" && kind !== "digest") return null;
  const level = c.levels[kind];
  if (level === "off") return null;
  const h = localHourNow(c);
  const quiet = c.quiet && (h >= 22 || h < 7);
  return { silent: level === "silent" || !!c.pausedUntil || quiet };
}

const tag = (label: string | null) => (label ? ` #${label.replace(/[^\p{L}\p{N}_]/gu, "")}` : "");
const foot = TESTNET ? `\n<i>${MODE_NAME}</i>` : "";

// reasons a rule can't fix on its own: the owner has to do something
const NEEDS: Record<number, { fix: string; to: (a: Action) => string }> = {
  5: { fix: "Top up the gas budget", to: () => `${APP_URL}/settings#permissions` },
  6: { fix: "It left your wallet: the rule stops", to: (a) => posUrl(a) },
  7: { fix: "Allow Tsuneni on it again", to: (a) => posUrl(a) },
  17: { fix: "Top up the token or renew the allowance", to: () => `${APP_URL}/settings#permissions` },
  19: { fix: "Renew the rule", to: (a) => `${posUrl(a)}${a.ruleId ? `?rule=${a.ruleId}&do=renew` : ""}` },
};
const posUrl = (a: Action) => (a.tokenId && a.tokenId !== "0" ? `${APP_URL}/position/${a.chainId === CHAIN_ID.u ? "unichain" : "base"}/${a.tokenId}` : `${APP_URL}/account/${a.owner}`);
const proofUrl = (a: Action) => `${APP_URL}/account/${a.owner}?action=${encodeURIComponent(a.id)}`;
const codeOf = (chainId: number) => (chainId === CHAIN_ID.u ? "u" : "b");

function kindOf(a: Action): AlertKind | null {
  if (a.kind === "baseline" || a.kind === "owner-run") return null; // the comparison bot, and the owner's own Act now
  if (a.kind === "arrival" || (a.status === 0 && a.rule?.action === 6)) return "moves";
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
  const rule = p?.rules.find((r) => r.ruleId === a.ruleId);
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

  if (a.status === 0) {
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
    // Keep in range without a swap re-mints the same width just beside the price, all in one token, so the new position
    // starts out of range on purpose: said the way the app's proof sheet says it (the price isn't inside the new range)
    const beside = a.rule?.action === 1 && !!moved && p && !p.closed && !p.inRange && p.price != null && p.low != null && p.high != null ? p : null;
    const above = !!beside && beside.price! > beside.high!;
    const besideLine = beside
      ? `Placed beside the price, all in ${esc(above ? beside.quoteSymbol : beside.baseSymbol)}, so no swap was needed. It earns again once ${esc(beside.baseSymbol)} is back ${above ? "under" : "over"} ${price(above ? beside.high! : beside.low!)} ${esc(beside.quoteSymbol)}.`
      : null;
    const text = [
      `✅ <b>${esc(headline)}</b>${nameBit} · ${esc(chainName(a.chainId))}`,
      latency != null ? `<b>${seconds(latency)}</b> from the swap to the callback${unichain ? " (Unichain's blocks count whole seconds)" : ""}, on-chain.${hashtag}` : `On-chain; its latency shows once Reactive's leg is indexed.${hashtag}`,
      besideLine,
      foot,
    ]
      .filter((l) => l != null)
      .join("\n");
    const draw = () => actedCard({ glyph, ruleName: name, headline, chainName: chainName(a.chainId), latencyMs: latency, precision: unichain ? "s" : "ms", swap: pr?.originTx ?? null, reaction: pr?.reactiveTx ?? null, callback: a.callbackTx, position: p, beside: !!beside });
    return { text, kb, complete, draw };
  }

  const why = a.reason === 8 ? (a.rule?.action === 5 ? "price moved past your order's limit" : "price moved past the drift limit") : a.reason ? (reasonText[a.reason] ?? `reason ${a.reason}`) : "no reason given";
  const Why = why[0]!.toUpperCase() + why.slice(1);
  const need = a.reason != null ? NEEDS[a.reason] : undefined;
  if (a.status === 2 || need) {
    const fix = need?.fix ?? "See what happened";
    kb.url(`⚠️ ${fix} ↗`, need ? need.to(a) : proofUrl(a)).danger().row();
    if (onPosition) kb.text("📈 Position", `v1:o:p:${codeOf(a.chainId)}:${a.tokenId}`).text("🔕 Silence", `v1:pq:${codeOf(a.chainId)}:${a.tokenId}`);
    const text = [`⚠️ <b>${esc(name)} on ${esc(where)} needs you</b> · ${esc(chainName(a.chainId))}`, `${esc(Why)}${a.status === 2 ? ": the action failed" : ""}. Nothing moved.${hashtag}`, foot].join("\n");
    const draw = () => needsCard({ glyph, ruleName: name, tokenId: a.tokenId && a.tokenId !== "0" ? a.tokenId : "—", chainName: chainName(a.chainId), why: `${Why}. Nothing moved.`, fix });
    return { text, kb, complete: true, draw };
  }
  kb.url("Why ↗", proofUrl(a)).text("Turn off skip alerts", "v1:qk:skipped");
  const text = [`⏭ <b>${esc(name)} skipped</b> · ${esc(where)} · ${esc(chainName(a.chainId))}`, `${esc(Why)}. Nothing moved.${hashtag}`, foot].join("\n");
  return { text, kb, complete: true, draw: null };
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
        if (kind === "needs" && a.ruleId) await swapState(owner, `rule:${a.chainId}:${a.ruleId}`, "needs");
      } catch (e) {
        health.lastError = String(e).slice(0, 200);
      }
    }
  }
  // an acted alert sent before Reactive's leg was indexed: redraw it once the proof is complete
  for (const s of await incomplete()) {
    const a = byId.get(s.eventKey.replace(/^action:/, ""));
    if (!a) continue;
    // the chat's own name for the wallet, so the redrawn alert keeps its hashtag
    const label = a.owner ? ((await audience(a.owner.toLowerCase()).catch(() => [])).find((f) => f.chatId === s.chatId)?.label ?? null) : null;
    const m = await message(a, label).catch(() => null);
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
    const range = p.low != null && p.high != null ? `${price(p.low)}–${price(p.high)} ${esc(p.quoteSymbol)}` : "its range";
    const prev = await swapState(address, `pos:${pk}`, p.closed ? "closed" : p.inRange ? "in" : "out");
    if (prev === "in" && !p.inRange && !p.closed && !hasKeep) {
      await tell(
        bot,
        address,
        "out",
        (label) => ({
          text: `🔴 <b>#${p.tokenId} is out of range</b> · ${esc(p.pair)} · ${esc(p.chainName)}\nPrice ${p.price != null ? price(p.price) : "—"} left ${range}: it earns no fees until it's back, and no rule keeps it in range.${tag(label)}${foot}`,
          kb: posButton(new InlineKeyboard().url("＋ Keep it in range ↗", `${p.url}?add=keep`).primary().row()),
        }),
        pk,
      );
    }
    if (prev === "out" && p.inRange) {
      await tell(bot, address, "back", (label) => ({ text: `🟢 <b>#${p.tokenId} is back in range</b> · ${esc(p.pair)} · ${esc(p.chainName)}\nPrice ${p.price != null ? price(p.price) : "—"} in ${range}: it earns fees again.${tag(label)}${foot}`, kb: posButton(new InlineKeyboard()) }), pk);
    }
    for (const near of thresholds) {
      // near a range edge (only when no Keep in range watches it)
      if (!hasKeep && p.inRange && p.price != null && p.low != null && p.high != null) {
        const d = Math.min(nearPct(p.price, p.low), nearPct(p.high, p.price));
        const was = await swapState(address, `edge:${pk}:${near}`, d <= near ? "near" : "far");
        if (was === "far" && d <= near)
          await tell(bot, address, "edge", (label) => ({
            text: `🟠 <b>#${p.tokenId} is within ${d.toFixed(1)}% of its range edge</b> · ${esc(p.pair)} · ${esc(p.chainName)}\nPrice ${price(p.price!)} in ${range}. No rule keeps it in range.${tag(label)}${foot}`,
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
            text: `🎯 <b>${esc(r?.name ?? "A rule")} on #${p.tokenId} is ${d.toFixed(1)}% from its trigger</b> · ${esc(p.chainName)}\nPrice ${price(p.price!)}, trigger ${price(n.price)} ${esc(p.quoteSymbol)}. Reactive acts on the swap that crosses it.${tag(label)}${foot}`,
            kb: posButton(new InlineKeyboard().url("✏️ Edit in Tsuneni ↗", r ? `${p.url}?rule=${r.ruleId}&do=edit` : p.url).row()),
          }), pk);
        }
      }
    }
  }
  // a rule that stopped and needs its owner (the action alert may already have said so)
  for (const r of rs?.rules ?? []) {
    const was = await swapState(address, `rule:${r.chainId}:${r.ruleId}`, r.needsYou ? "needs" : "ok");
    if (was === "ok" && r.needsYou)
      await tell(
        bot,
        address,
        "needs",
        (label) => ({
          text: `⚠️ <b>${esc(r.name)}${r.tokenId ? ` on #${r.tokenId}` : ""} needs you</b> · ${esc(r.chainName)}\n${esc(r.needsYou!)}.${tag(label)}${foot}`,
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
          text: `⛽ <b>Gas budget low on ${esc(chainName(chainId))}</b>\n${(Number(b.balance) / 1e18).toFixed(6)} ETH left: about ${Math.floor(Number(b.balance) / 4e12)} actions. When it's empty, your rules there skip until you top it up.${tag(label)}${foot}`,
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
      const text = [
        `🗓 <b>Your day</b> · ${esc(label)} · ${MODE_NAME}`,
        `📈 ${s.open} position${s.open === 1 ? "" : "s"} · ${s.open - s.outOfRange} in range${s.outOfRange ? ` · ${s.outOfRange} out` : ""}`,
        `💰 ${money(s.value)} ${esc(s.quote)}${s.pnl != null ? ` · PnL ${signed(s.pnl)} ${esc(s.quote)}` : ""}`,
        `⚡ In the last 24 hours: ${done.length} action${done.length === 1 ? "" : "s"}${day.length > done.length ? `, ${day.length - done.length} skipped or failed` : ""}${done.length ? `, fastest ${seconds(Math.min(...done.map((a) => a.latencyMs ?? Infinity).filter(Number.isFinite)))}` : ""}`,
        ...(needs.length ? [`⚠️ ${needs.map((p) => `#${p.tokenId}`).join(", ")} out of range with no rule watching`] : []),
        foot,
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

