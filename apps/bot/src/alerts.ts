// Alerts: what a followed wallet's rules did, sent once to each chat that follows it. The indexer's /recent (the latest
// Reactive actions with their proof) is read every few seconds; an action is sent when its callback has landed, and
// the message is edited in place when its Reactive leg is indexed a moment later. Only actions newer than the follow
// (and than ten minutes) are sent, so linking never floods a chat with history.
import type { Bot } from "grammy";
import { InlineKeyboard } from "grammy";
import { claim, followers, incomplete, sentMessage } from "./db.ts";
import { APP_URL, INDEXER, MODE_TAG, REACTIVE_TX, chainName, didWhat, esc, reasonText, ruleName, seconds, txUrl } from "./words.ts";

type Action = {
  id: string;
  chainId: number;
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

export const health = { lastPoll: 0, lastError: null as string | null, sent: 0 };

function message(a: Action) {
  const name = a.rule ? ruleName(a.rule) : "A rule";
  const where = `${a.tokenId && a.tokenId !== "0" ? `#${a.tokenId}` : "Your wallet"} on ${chainName(a.chainId)}`;
  const p = a.proof;
  const complete = !!(p?.originTx && p.reactiveTx && p.latencyMs != null);
  let text: string;
  if (a.status === 0) {
    const moved = a.newTokenId && a.newTokenId !== "0" && a.newTokenId !== a.tokenId ? ` → #${a.newTokenId}` : "";
    const speed = p?.latencyMs != null ? ` in <b>${seconds(Number(p.latencyMs))}</b>, from the swap to the callback` : "";
    text = `<b>${esc(name)} acted</b> · ${esc(where)}${moved}\n${didWhat(a.rule?.action ?? null)}${speed}.`;
  } else {
    const why = a.reason ? (reasonText[a.reason] ?? `reason ${a.reason}`) : "no reason given";
    text = `<b>${esc(name)} ${a.status === 1 ? "skipped" : "failed"}</b> · ${esc(where)}\n${esc(why[0]!.toUpperCase() + why.slice(1))}. Nothing moved.`;
  }
  text += `\n<i>${MODE_TAG} · your rules run on-chain without me</i>`;
  const kb = new InlineKeyboard();
  if (p?.originTx) kb.url("Swap ↗", txUrl(p.originChainId ?? a.chainId, p.originTx));
  if (p?.reactiveTx) kb.url("Reaction ↗", `${REACTIVE_TX}${p.reactiveTx}`);
  kb.url("Callback ↗", txUrl(a.chainId, a.callbackTx)).row();
  if (a.owner) kb.url("Open the proof in Tsuneni", `${APP_URL}/account/${a.owner}?action=${encodeURIComponent(a.id)}`);
  return { text, kb, complete };
}

async function recent(): Promise<Action[]> {
  const r = await fetch(`${INDEXER}/recent`, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`indexer /recent ${r.status}`);
  return (await r.json()) as Action[];
}

export async function tick(bot: Bot) {
  const [actions, follows] = await Promise.all([recent(), followers()]);
  health.lastPoll = Date.now();
  const byId = new Map(actions.map((a) => [a.id, a]));
  const now = Date.now();
  for (const a of actions) {
    const owner = a.owner?.toLowerCase();
    const chats = owner ? follows.get(owner) : undefined;
    if (!chats?.length) continue;
    const at = Number(a.callbackTimeMs ?? 0);
    if (!at || now - at > 10 * 60_000) continue;
    for (const c of chats) {
      if (at < c.since) continue;
      const key = `action:${a.id}`;
      if (!(await claim(key, c.chatId))) continue;
      const m = message(a);
      try {
        const sent = await bot.api.sendMessage(c.chatId, m.text, { parse_mode: "HTML", reply_markup: m.kb, link_preview_options: { is_disabled: true } });
        await sentMessage(key, c.chatId, sent.message_id, m.complete);
        health.sent++;
      } catch (e) {
        health.lastError = String(e).slice(0, 200);
      }
    }
  }
  // a message sent before its Reactive leg was indexed: edit it once the proof is complete
  for (const s of await incomplete()) {
    const a = byId.get(s.eventKey.replace(/^action:/, ""));
    if (!a) continue;
    const m = message(a);
    if (!m.complete) continue;
    try {
      await bot.api.editMessageText(s.chatId, s.messageId, m.text, { parse_mode: "HTML", reply_markup: m.kb, link_preview_options: { is_disabled: true } });
    } catch {
      // unchanged or deleted: either way it's settled
    }
    await sentMessage(s.eventKey, s.chatId, s.messageId, true);
  }
}

export function startAlerts(bot: Bot, everyMs = 4_000) {
  let running = false;
  const loop = async () => {
    if (running) return;
    running = true;
    try {
      await tick(bot);
      health.lastError = null;
    } catch (e) {
      health.lastError = String(e).slice(0, 200);
    } finally {
      running = false;
    }
  };
  void loop();
  return setInterval(loop, everyMs);
}
