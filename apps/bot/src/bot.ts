// What the bot does with what it receives: commands, button taps ("v1:…"), typed answers and pasted addresses. It
// reads public data and keeps a few settings per chat; it never signs, and every signing step opens Tsuneni.
import { type Bot, type Context, InlineKeyboard } from "grammy";
import { type AlertKind, ALERT_KINDS, chat, follow, forget, markLinked, mute, mutePosition, mutedPositions, prompt, setActive, setDaily, setLabel, setLevel, setNear, setPanel, setPrompt, setQuiet, setTz, unfollow, useCode, wallets } from "./db.ts";
import { short } from "./format.ts";
import {
  CHAIN_ID,
  KIND_LABEL,
  NEAR_STEPS,
  NEXT_LEVEL,
  activityPanel,
  clock,
  digestPanel,
  forgetAsk,
  helpPanel,
  home,
  loopPanel,
  mutePanel,
  pnlShare,
  positionPanel,
  positionsPanel,
  rulePanel,
  rulesPanel,
  leadersPanel,
  settingsPanel,
  statusPanel,
  trouble,
  tzPanel,
  unfollowAsk,
  walletPanel,
  walletsPanel,
  watchAsk,
} from "./panels.ts";
import { type Panel, replace, send, show, tap } from "./ui.ts";
import { APP_URL, DEMO_WALLET, TESTNET } from "./words.ts";

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const FOREVER = new Date("2100-01-01T00:00:00Z");

export const seen = { alertsReadAt: 0 };

/** Home as a fresh message, pinned (silently), the old pinned one removed: `/start` and every way in. */
async function homeAnew(ctx: Context, o: { note?: string } = {}) {
  const chatId = ctx.chat!.id;
  const c = await chat(chatId);
  const p = await home(chatId, { fresh: true, note: o.note }).catch((e) => trouble(e, "v1:home"));
  // a tap on the pinned panel itself (Watch the demo wallet on the welcome) edits it: a fresh message would pin again,
  // and every pin leaves a "Tsuneni pinned …" line in the chat
  const here = ctx.callbackQuery?.message?.message_id;
  if (here && here === c.panel) {
    const id = await show(ctx, p);
    if (id === here) return;
    await ctx.api.pinChatMessage(chatId, id, { disable_notification: true }).catch(() => {});
    await ctx.api.deleteMessage(chatId, here).catch(() => {});
    return void (await setPanel(chatId, id));
  }
  const id = await send(ctx.api, chatId, p);
  await ctx.api.pinChatMessage(chatId, id, { disable_notification: true }).catch(() => {});
  if (c.panel && c.panel !== id) await ctx.api.deleteMessage(chatId, c.panel).catch(() => {});
  await setPanel(chatId, id);
}

/** Show a screen for a tap; keeps track of the pinned panel when Telegram has to send it anew. */
async function render(ctx: Context, p: Panel) {
  const chatId = ctx.chat!.id;
  const before = ctx.callbackQuery?.message?.message_id;
  const id = await show(ctx, p);
  if (before && id !== before) {
    const c = await chat(chatId);
    if (c.panel === before) await setPanel(chatId, id);
  }
}

/** A screen that may fail to load says so on the screen, with the same tap to try again. */
async function loadHere(ctx: Context, again: string, make: () => Promise<Panel>) {
  let p: Panel;
  try {
    p = await make();
  } catch (e) {
    p = trouble(e, again);
  }
  await render(ctx, p);
}

async function followAndShow(ctx: Context, address: string, o: { label?: string; linked?: boolean; note?: string }) {
  const chatId = ctx.chat!.id;
  const r = await follow(chatId, address);
  if (r === "full") return "full" as const;
  if (o.linked) await markLinked(chatId, address);
  if (o.label) await setLabel(chatId, address, o.label);
  await setActive(chatId, address);
  await homeAnew(ctx, { note: o.note });
  return r;
}

const askFor = (ctx: Context, text: string, placeholder: string) =>
  ctx.reply(text, { parse_mode: "HTML", reply_markup: { force_reply: true, input_field_placeholder: placeholder } });

// ── the loop press, followed to its callback ─────────────────────────────────────────────────────────────────────

type Fire = { ok: true; loop: { id: number } } | { ok: false; condition: string; error?: string };
const PRESS_WORDS: Record<string, string> = {
  busy: "A press is already on its way.",
  cooldown: "It's cooling down between presses.",
  capped: "Today's presses are used; it opens again tomorrow (UTC).",
  "low-fuel": "Paused: the Watcher keeps its fuel for everyone's rules.",
  "ip-capped": "That's your presses for today.",
  off: "The live loop is off on this deployment.",
  failed: "The press didn't go through.",
};

async function press(ctx: Context) {
  const chatId = ctx.chat!.id;
  const msg = ctx.callbackQuery!.message!;
  const secret = process.env.LOOP_BOT_SECRET;
  const r = (await fetch(`${APP_URL}/api/loop`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(secret ? { "x-tsuneni-bot": secret, "x-tsuneni-chat": String(chatId) } : {}) },
    signal: AbortSignal.timeout(30_000),
  })
    .then((x) => x.json())
    .catch((e) => ({ ok: false, condition: "failed", error: String(e) }))) as Fire;
  if (!r.ok) return PRESS_WORDS[r.condition] ?? "It didn't go through.";
  // follow it: edit the panel as it goes (sent → Reactive → callback), at most every 2.5 s, up to a minute
  const id = r.loop.id;
  let panelId = msg.message_id;
  let hadPhoto = true;
  void (async () => {
    const started = Date.now();
    let lastStatus = "";
    while (Date.now() - started < 60_000) {
      await new Promise((res) => setTimeout(res, 2_500));
      const row = (await fetch(`${APP_URL}/api/loop?id=${id}`, { signal: AbortSignal.timeout(10_000) })
        .then((x) => x.json())
        .catch(() => null)) as { status: string; latencyMs: number | null } | null;
      if (!row || row.status === lastStatus) continue;
      lastStatus = row.status;
      const done = row.status === "done" || row.status === "failed" || row.status === "slow";
      const note =
        row.status === "done"
          ? `✅ <b>Re-ranged in ${row.latencyMs != null ? `${(row.latencyMs / 1000).toFixed(1)} s` : "—"}</b>, swap to callback`
          : row.status === "sent"
            ? "⏳ The swap landed; Reactive is reacting…"
            : row.status === "failed"
              ? "✖️ Your press didn't complete"
              : row.status === "slow"
                ? "🐢 Slower than usual; the proof shows when it lands"
                : "⏳ Sending your press…";
      try {
        const p = await loopPanel(chatId, { fresh: true, note, pressing: !done });
        panelId = await replace(ctx.api, chatId, panelId, hadPhoto, p);
        hadPhoto = !!p.pic;
      } catch {
        // the panel was deleted or the read failed: the next status tries again
      }
      if (done) return;
    }
  })();
  return "Pressed: a real swap is on its way";
}

// ── taps ─────────────────────────────────────────────────────────────────────────────────────────────────────────

async function onTap(ctx: Context) {
  const data = ctx.callbackQuery?.data ?? "";
  const chatId = ctx.chat?.id;
  if (!chatId) return void (await ctx.answerCallbackQuery().catch(() => {}));
  // "v1:o:…" (from an alert): open the screen as a new message, so the alert stays in the chat
  let parts = data.split(":");
  const asNew = parts[1] === "o";
  if (asNew) parts = ["v1", ...parts.slice(2)];
  const [v, what, a, b, c] = parts;
  if (v !== "v1") {
    await ctx.answerCallbackQuery({ text: "That screen is old: here's a fresh Home." }).catch(() => {});
    return homeAnew(ctx);
  }
  const fresh = (x?: string) => x === "r";
  /** A screen, and when it was a Refresh, a toast that says it is current. */
  const reload = async (again: string, make: () => Promise<Panel>, refreshed: boolean) => {
    await load(ctx, again, make);
    if (refreshed) return `Up to date · ${clock(Date.now(), (await chat(chatId)).tz)}`;
  };

  const load = (_: Context, again: string, make: () => Promise<Panel>) => (asNew ? panelCommand(ctx, again, make) : loadHere(ctx, again, make));

  await tap(ctx, async () => {
    switch (what) {
      case "pq": {
        // quiet a position from its alert: the alert stays as it is
        const chainId = CHAIN_ID[a as keyof typeof CHAIN_ID]!;
        const on = !(await mutedPositions(chatId)).has(`${chainId}:${b}`);
        await mutePosition(chatId, chainId, b!, on);
        return on ? `#${b} silenced (its screen turns sound back on)` : `#${b} has sound again`;
      }
      case "qk": {
        if (!(ALERT_KINDS as readonly string[]).includes(a ?? "")) return;
        await setLevel(chatId, a as AlertKind, "off");
        return `${KIND_LABEL[a as AlertKind]} alerts off (⚙️ Settings)`;
      }
      case "x":
        return;
      case "home":
        return reload("v1:home", () => home(chatId, { fresh: fresh(a) }), fresh(a));
      case "pos":
        return reload(data, () => positionsPanel(chatId, Number(a) || 0, fresh(b)), fresh(b));
      case "p":
        return reload(data, () => positionPanel(chatId, a!, b!, fresh(c)), fresh(c));
      case "pnl": {
        const p = await pnlShare(a!, b!);
        await send(ctx.api, chatId, p);
        return "PnL card below: forward it";
      }
      case "pm": {
        const chainId = CHAIN_ID[a as keyof typeof CHAIN_ID]!;
        const on = !(await mutedPositions(chatId)).has(`${chainId}:${b}`);
        await mutePosition(chatId, chainId, b!, on);
        await load(ctx, data, () => positionPanel(chatId, a!, b!));
        return on ? `#${b} silenced` : `#${b} has sound again`;
      }
      case "rules":
        return reload(data, () => rulesPanel(chatId, Number(a) || 0, fresh(b)), fresh(b));
      case "lead":
        return reload(data, () => leadersPanel(chatId, a === "t" ? "t" : "l", b ?? "7d", fresh(c)), fresh(c));
      case "r":
        return load(ctx, data, () => rulePanel(chatId, a!, b!, c ?? "-"));
      case "act":
        return reload(data, () => activityPanel(chatId, Number(a) || 0, b ?? "a", fresh(c)), fresh(c));
      case "w": {
        if (!a) return load(ctx, "v1:w", () => walletsPanel(chatId));
        if (b === "use") {
          await setActive(chatId, a);
          await load(ctx, "v1:home", () => home(chatId));
          return "Home shows this wallet now";
        }
        if (b === "ren") {
          await setPrompt(chatId, "rename", a);
          await askFor(ctx, `A name for <code>${short(a)}</code>? (up to 24 letters)`, "Main, Whale LP…");
          return;
        }
        if (b === "m") return load(ctx, "v1:w", () => walletPanel(chatId, a));
        if (b === "del") return load(ctx, "v1:w", () => unfollowAsk(chatId, a));
        if (b === "delok") {
          await unfollow(chatId, a);
          const c0 = await chat(chatId);
          if (c0.active === a) await setActive(chatId, null);
          await load(ctx, "v1:w", () => walletsPanel(chatId));
          return "Stopped watching it";
        }
        return;
      }
      case "watch": {
        if (a && ADDRESS.test(a)) {
          const r = await followAndShow(ctx, a, { note: `👀 Watching <code>${short(a)}</code>` });
          if (r === "full") return void (await ctx.answerCallbackQuery({ text: "I watch 5 wallets already: stop one in ⚙️ Settings → Wallets first.", show_alert: true }));
          return;
        }
        await setPrompt(chatId, "watch");
        await askFor(ctx, "Send the 0x… address to watch.", "0x…");
        return;
      }
      case "demo": {
        const r = await followAndShow(ctx, DEMO_WALLET, { label: "Demo wallet", note: "🧪 Watching the demo wallet" });
        if (r === "full") return void (await ctx.answerCallbackQuery({ text: "I watch 5 wallets already: stop one in ⚙️ Settings → Wallets first.", show_alert: true }));
        return;
      }
      case "set": {
        if (a && (ALERT_KINDS as readonly string[]).includes(a)) {
          const kind = a as AlertKind;
          const c0 = await chat(chatId);
          const next = NEXT_LEVEL[c0.levels[kind]];
          await setLevel(chatId, kind, next);
          if (kind === "digest" && next !== "off" && c0.dailyHour == null) await setDaily(chatId, (9 - Math.round((c0.tz ?? 0) / 60) + 24) % 24);
          if (kind === "digest" && next === "off") await setDaily(chatId, null);
          await load(ctx, "v1:set", () => settingsPanel(chatId));
          return `${KIND_LABEL[kind]}: ${next === "on" ? "on, with sound" : next}`;
        }
        return load(ctx, "v1:set", () => settingsPanel(chatId));
      }
      case "near": {
        const c0 = await chat(chatId);
        const next = NEAR_STEPS[(NEAR_STEPS.indexOf(c0.near) + 1) % NEAR_STEPS.length]!;
        await setNear(chatId, next);
        await load(ctx, "v1:set", () => settingsPanel(chatId));
        return `"Near" is within ${next}% now`;
      }
      case "qh": {
        const c0 = await chat(chatId);
        if (!c0.quiet && c0.tz == null) return load(ctx, "v1:set", async () => tzPanel("q"));
        await setQuiet(chatId, !c0.quiet);
        await load(ctx, "v1:set", () => settingsPanel(chatId));
        return c0.quiet ? "Quiet hours off" : "Quiet hours on: 22:00–07:00, without sound";
      }
      case "tz": {
        if (a == null) return load(ctx, "v1:set", async () => tzPanel("s"));
        if (a.startsWith("h")) return load(ctx, "v1:tz", async () => tzPanel(b ?? "s", Number(a.slice(1)) || 0));
        const minutes = Number(a);
        if (!Number.isFinite(minutes)) return;
        const c0 = await chat(chatId);
        // the daily summary stays at the same hour on the person's clock
        if (c0.dailyHour != null) {
          const local = (c0.dailyHour + Math.round((c0.tz ?? 0) / 60) + 24) % 24;
          await setDaily(chatId, (local - Math.round(minutes / 60) + 48) % 24);
        }
        await setTz(chatId, minutes);
        if (b === "q") await setQuiet(chatId, true);
        await load(ctx, "v1:set", () => settingsPanel(chatId));
        return `Your time: ${clock(Date.now(), minutes)}${b === "q" ? " · quiet hours on" : ""}`;
      }
      case "dg": {
        if (a == null) return load(ctx, "v1:dg", () => digestPanel(chatId));
        if (a === "off") {
          await setDaily(chatId, null);
          await setLevel(chatId, "digest", "off");
        } else {
          await setDaily(chatId, Number(a));
          const c0 = await chat(chatId);
          if (c0.levels.digest === "off") await setLevel(chatId, "digest", "on");
        }
        await load(ctx, "v1:set", () => settingsPanel(chatId));
        return a === "off" ? "Daily summary off" : "Daily summary set";
      }
      case "mute": {
        if (a == null) return load(ctx, "v1:mute", () => mutePanel(chatId));
        const c0 = await chat(chatId);
        let until: Date | null = null;
        if (a === "1" || a === "8") until = new Date(Date.now() + Number(a) * 3_600_000);
        else if (a === "ever") until = FOREVER;
        else if (a === "m8") {
          const tz = c0.tz ?? 0;
          const local = new Date(Date.now() + tz * 60_000);
          const next = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + (local.getUTCHours() >= 8 ? 1 : 0), 8, 0) - tz * 60_000;
          until = new Date(next);
        }
        await mute(chatId, until);
        await load(ctx, "v1:set", () => settingsPanel(chatId));
        return until ? (until === FOREVER ? "Muted until you unmute" : `Muted until ${clock(until.getTime(), c0.tz)}`) : "Unmuted";
      }
      case "status":
        return load(ctx, "v1:status", () => statusPanel(chatId, seen.alertsReadAt));
      case "loop": {
        if (!TESTNET) return "The live loop is on Testnet";
        if (a === "go") {
          const said = await press(ctx);
          if (said.startsWith("Pressed")) await load(ctx, "v1:loop", () => loopPanel(chatId, { fresh: true, pressing: true }));
          return said;
        }
        return reload("v1:loop", () => loopPanel(chatId, { fresh: true }), a === "r");
      }
      case "help":
        return load(ctx, "v1:help", async () => helpPanel());
      case "forget": {
        if (a !== "ok") return load(ctx, "v1:forget", async () => forgetAsk());
        const c0 = await chat(chatId);
        if (c0.panel) await ctx.api.unpinChatMessage(chatId, c0.panel).catch(() => {});
        await forget(chatId);
        await render(ctx, { text: "🗑 Forgotten. /start to begin again.", kb: new InlineKeyboard() });
        return "Forgotten";
      }
      default:
        await homeAnew(ctx);
        return "That screen is old: here's a fresh Home";
    }
  });
}

// ── typed messages ───────────────────────────────────────────────────────────────────────────────────────────────

async function onText(ctx: Context) {
  const chatId = ctx.chat!.id;
  const text = (ctx.message?.text ?? "").trim();
  const asked = await prompt(chatId);
  if (asked?.kind === "watch") {
    if (!ADDRESS.test(text)) return void (await askFor(ctx, "That isn't an address: 0x and 40 characters.", "0x…"));
    await setPrompt(chatId, null);
    const r = await followAndShow(ctx, text, { note: `👀 Watching <code>${short(text)}</code>` });
    if (r === "full") await ctx.reply("I watch 5 wallets already: stop one in ⚙️ Settings → Wallets first.");
    return;
  }
  if (asked?.kind === "rename" && asked.arg) {
    const name = text.replace(/[<>]/g, "").slice(0, 24).trim();
    if (!name) return void (await askFor(ctx, "Send a short name, up to 24 letters.", "Main"));
    await setPrompt(chatId, null);
    await setLabel(chatId, asked.arg, name);
    const id = await send(ctx.api, chatId, await walletsPanel(chatId));
    void id;
    return;
  }
  const addr = text.match(/0x[0-9a-fA-F]{40}/)?.[0];
  if (addr) return void (await send(ctx.api, chatId, watchAsk(addr)));
  await ctx.reply("I don't chat: it's all on Home.", { reply_markup: new InlineKeyboard().text("🏠 Home", "v1:home").text("❓ Help", "v1:help") });
}

// ── commands ─────────────────────────────────────────────────────────────────────────────────────────────────────

async function panelCommand(ctx: Context, again: string, make: () => Promise<Panel>) {
  let p: Panel;
  try {
    p = await make();
  } catch (e) {
    p = trouble(e, again);
  }
  await send(ctx.api, ctx.chat!.id, p);
}

export function wire(bot: Bot) {
  bot.command("start", async (ctx) => {
    const payload = ctx.match?.trim() ?? "";
    const chatId = ctx.chat.id;
    if (payload.startsWith("l_")) {
      const r = await useCode(payload.slice(2), chatId);
      if ("error" in r) {
        await ctx.reply(
          r.error === "used" ? "That link was already used. Make a new one in Tsuneni → Settings → Telegram." : "That link has run out. Make a new one in Tsuneni → Settings → Telegram.",
          { reply_markup: new InlineKeyboard().url("Open Settings ↗", `${APP_URL}/settings#telegram`) },
        );
        return;
      }
      const f = await followAndShow(ctx, r.address, {
        linked: true,
        note: "✅ Linked: I'll tell you when its rules act",
      });
      if (f === "full") await ctx.reply("I watch 5 wallets already: stop one in ⚙️ Settings → Wallets, then link again.");
      return;
    }
    if (payload === "demo") return void (await followAndShow(ctx, DEMO_WALLET, { label: "Demo wallet", note: "🧪 Watching the demo wallet" }));
    if (payload === "loop" && TESTNET) return panelCommand(ctx, "v1:loop", () => loopPanel(chatId, { fresh: true }));
    if (payload === "positions") return panelCommand(ctx, "v1:pos:0", () => positionsPanel(chatId, 0, true));
    if (payload === "leaders") return panelCommand(ctx, "v1:lead:l", () => leadersPanel(chatId, "l", "7d", true));
    const pos = payload.match(/^p_([bu])_(\d{1,20})$/);
    if (pos) return panelCommand(ctx, `v1:p:${pos[1]}:${pos[2]}`, () => positionPanel(chatId, pos[1]!, pos[2]!));
    await homeAnew(ctx);
  });
  bot.command("positions", (ctx) => panelCommand(ctx, "v1:pos:0", () => positionsPanel(ctx.chat.id, 0, true)));
  bot.command("rules", (ctx) => panelCommand(ctx, "v1:rules:0", () => rulesPanel(ctx.chat.id, 0, true)));
  bot.command("leaders", (ctx) => panelCommand(ctx, "v1:lead:l", () => leadersPanel(ctx.chat.id, "l", "7d", true)));
  bot.command("activity", (ctx) => panelCommand(ctx, "v1:act:0:a", () => activityPanel(ctx.chat.id, 0, "a", true)));
  bot.command("settings", (ctx) => panelCommand(ctx, "v1:set", () => settingsPanel(ctx.chat.id)));
  bot.command("mute", (ctx) => panelCommand(ctx, "v1:mute", () => mutePanel(ctx.chat.id)));
  bot.command("unmute", async (ctx) => {
    await mute(ctx.chat.id, null);
    await ctx.reply("🔔 Unmuted");
  });
  bot.command("status", (ctx) => panelCommand(ctx, "v1:status", () => statusPanel(ctx.chat.id, seen.alertsReadAt)));
  bot.command("loop", (ctx) => panelCommand(ctx, "v1:loop", () => loopPanel(ctx.chat.id, { fresh: true })));
  bot.command("help", (ctx) => panelCommand(ctx, "v1:help", async () => helpPanel()));
  bot.command("watch", async (ctx) => {
    const a = ctx.match?.trim() ?? "";
    if (!ADDRESS.test(a)) {
      await setPrompt(ctx.chat.id, "watch");
      return void (await askFor(ctx, "Send the 0x… address to watch.", "0x…"));
    }
    const r = await followAndShow(ctx, a, { note: `👀 Watching <code>${short(a)}</code>` });
    if (r === "full") await ctx.reply("I watch 5 wallets already: stop one in ⚙️ Settings → Wallets first.");
  });
  bot.command("unwatch", async (ctx) => {
    const a = ctx.match?.trim().toLowerCase() ?? "";
    const ws = await wallets(ctx.chat.id);
    const hit = ws.find((w) => w.address === a);
    if (!hit) return panelCommand(ctx, "v1:w", () => walletsPanel(ctx.chat.id));
    await send(ctx.api, ctx.chat.id, await unfollowAsk(ctx.chat.id, hit.address));
  });
  bot.command("forget", (ctx) => panelCommand(ctx, "v1:forget", async () => forgetAsk()));
  bot.on("callback_query:data", onTap);
  bot.on("message:text", onText);
}

