// The bot's commands. It reads only public data (the indexer) and can't act: linking needs no signature.
import { type Bot, InlineKeyboard } from "grammy";
import { follow, followsOf, forget, mute, unfollow, useCode } from "./db.ts";
import { APP_URL, INDEXER, MODE_TAG, chainKey, chainName, esc, ruleName, seconds, shortAddr } from "./words.ts";

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const STATUS: Record<number, string> = { 1: "watching", 2: "paused", 3: "next step, waiting", 4: "done", 5: "deleted", 6: "stopped", 7: "waiting for its position" };

export const COMMANDS = [
  { command: "start", description: "Home: link a wallet, or see yours" },
  { command: "positions", description: "Your positions and their rules" },
  { command: "rules", description: "Your rules, what needs you first" },
  { command: "status", description: "Is Tsuneni on? Latency and the Watcher" },
  { command: "mute", description: "Quiet for 8 hours (/unmute to undo)" },
  { command: "help", description: "What I do, and what I can't" },
];

export const ABOUT = "Tells you when your Tsuneni rules act on your Uniswap positions, with the proof. Your rules run on-chain without me.";
export const DESCRIPTION =
  "Tsuneni runs your own rules on your Uniswap positions on-chain, about a second after the swap. I'm the messenger, not a keeper: nothing waits on me, and I can't touch your positions.\n\nLink a wallet in Tsuneni (Settings → Telegram, one tap) or send /watch 0x… Then I tell you when a rule acts, with its latency and three transactions, and when one skips or fails, and why.\n\nTestnet: test funds only.";

type Account = {
  positions: { chainId: number; tokenId: string; state: string; pool: string | null }[];
  rules: { chainId: number; ruleId: string; trigger: number; action: number; status: number; tokenId: string | null; triggerChainId: number | null; executor: string }[];
};
async function account(address: string): Promise<Account | null> {
  const r = await fetch(`${INDEXER}/account/${address}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  return r?.ok ? ((await r.json()) as Account) : null;
}

async function summary(address: string): Promise<string> {
  const a = await account(address);
  if (!a) return `${shortAddr(address)}: I can't read it right now.`;
  const open = a.positions.filter((p) => p.state === "open");
  const watching = a.rules.filter((r) => r.status === 1);
  const needs = a.rules.filter((r) => r.status === 6);
  return `<code>${shortAddr(address)}</code> on ${MODE_TAG}: ${open.length} position${open.length === 1 ? "" : "s"}, ${watching.length} rule${watching.length === 1 ? "" : "s"} watching${needs.length ? `, <b>${needs.length} stopped and needing you</b>` : ""}.`;
}

export function registerCommands(bot: Bot) {
  bot.command("start", async (ctx) => {
    const payload = ctx.match?.trim() ?? "";
    if (payload.startsWith("l_")) {
      const r = await useCode(payload.slice(2), ctx.chat.id);
      if ("error" in r) {
        await ctx.reply("That link has run out. Make a new one in Tsuneni → Settings → Telegram.", {
          reply_markup: new InlineKeyboard().url("Open Settings ↗", `${APP_URL}/settings#telegram`),
        });
        return;
      }
      const f = await follow(ctx.chat.id, r.address);
      if (f === "full") {
        await ctx.reply("I already follow five wallets for you. /settings lists them; /unwatch 0x… frees one.");
        return;
      }
      await ctx.reply(`<b>Linked.</b> I'll tell you here when your rules act, skip or fail.\n${await summary(r.address)}\n\nI never ask for a seed phrase, a private key or a Telegram code.`, {
        parse_mode: "HTML",
        reply_markup: new InlineKeyboard().text("Your positions", "positions").text("Rules", "rules"),
      });
      return;
    }
    const mine = await followsOf(ctx.chat.id);
    if (mine.length) {
      const lines = await Promise.all(mine.map(summary));
      await ctx.reply(lines.join("\n"), { parse_mode: "HTML", reply_markup: new InlineKeyboard().text("Your positions", "positions").text("Rules", "rules") });
      return;
    }
    await ctx.reply(
      "I tell you what your Tsuneni rules did on Uniswap, with the proof: the swap, Reactive's reaction and the callback.\n\nLink your wallet in Tsuneni (one tap), or send <code>/watch 0x…</code> to follow any address.",
      { parse_mode: "HTML", reply_markup: new InlineKeyboard().url("Link my wallet in Tsuneni ↗", `${APP_URL}/settings#telegram`) },
    );
  });

  bot.command("watch", async (ctx) => {
    const a = ctx.match?.trim() ?? "";
    if (!ADDRESS.test(a)) return void (await ctx.reply("Send it like this: /watch 0x… (a wallet address)."));
    const f = await follow(ctx.chat.id, a);
    if (f === "full") return void (await ctx.reply("I already follow five wallets for you. /unwatch 0x… frees one."));
    await ctx.reply(`${f === "already" ? "Already following." : "Following."} ${await summary(a)}`, { parse_mode: "HTML" });
  });

  bot.command("unwatch", async (ctx) => {
    const a = ctx.match?.trim() ?? "";
    if (!ADDRESS.test(a)) return void (await ctx.reply("Send it like this: /unwatch 0x…"));
    await unfollow(ctx.chat.id, a);
    await ctx.reply(`Stopped following ${shortAddr(a)}.`);
  });

  const positions = async (chatId: number) => {
    const mine = await followsOf(chatId);
    if (!mine.length) return { text: "I'm not following a wallet yet. Link one in Tsuneni → Settings → Telegram, or send /watch 0x…", kb: undefined };
    const kb = new InlineKeyboard();
    const lines: string[] = [];
    for (const address of mine) {
      const a = await account(address);
      if (!a) {
        lines.push(`<code>${shortAddr(address)}</code>: can't read it right now.`);
        continue;
      }
      const open = a.positions.filter((p) => p.state === "open");
      lines.push(`<b><code>${shortAddr(address)}</code></b>: ${open.length ? "" : "no open positions"}`);
      for (const p of open.slice(0, 8)) {
        const rules = a.rules.filter((r) => r.chainId === p.chainId && r.tokenId === p.tokenId && r.status === 1);
        lines.push(`• #${p.tokenId} · ${chainName(p.chainId)} · ${rules.length ? rules.map((r) => ruleName(r)).join(", ") : "no rules"}`);
        kb.url(`#${p.tokenId} ↗`, `${APP_URL}/position/${chainKey(p.chainId)}/${p.tokenId}`);
      }
    }
    return { text: lines.join("\n"), kb };
  };
  bot.command("positions", async (ctx) => {
    const p = await positions(ctx.chat.id);
    await ctx.reply(p.text, { parse_mode: "HTML", reply_markup: p.kb });
  });
  bot.callbackQuery("positions", async (ctx) => {
    await ctx.answerCallbackQuery();
    const p = await positions(ctx.chat!.id);
    await ctx.reply(p.text, { parse_mode: "HTML", reply_markup: p.kb });
  });

  const rules = async (chatId: number) => {
    const mine = await followsOf(chatId);
    if (!mine.length) return "I'm not following a wallet yet. Link one in Tsuneni → Settings → Telegram, or send /watch 0x…";
    const lines: string[] = [];
    for (const address of mine) {
      const a = await account(address);
      if (!a) continue;
      const live = a.rules.filter((r) => [1, 2, 3, 6, 7].includes(r.status));
      // what needs you first, then the rest
      live.sort((x, y) => Number(y.status === 6) - Number(x.status === 6));
      lines.push(`<b><code>${shortAddr(address)}</code></b>: ${live.length ? "" : "no rules"}`);
      for (const r of live.slice(0, 15)) {
        const where = r.tokenId && r.tokenId !== "0" ? `#${r.tokenId}` : "wallet";
        const remote = r.triggerChainId && r.triggerChainId !== r.chainId ? ` (price on ${chainName(r.triggerChainId)})` : "";
        lines.push(`• ${r.status === 6 ? "<b>needs you</b> · " : ""}${esc(ruleName(r))}${remote} · ${where} · ${chainName(r.chainId)} · ${STATUS[r.status] ?? r.status}`);
      }
    }
    return lines.join("\n");
  };
  bot.command("rules", async (ctx) => void (await ctx.reply(await rules(ctx.chat.id), { parse_mode: "HTML" })));
  bot.callbackQuery("rules", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply(await rules(ctx.chat!.id), { parse_mode: "HTML" });
  });

  bot.command("status", async (ctx) => {
    const [w, l] = await Promise.all([
      fetch(`${INDEXER}/watcher`, { signal: AbortSignal.timeout(10_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`${INDEXER}/latency`, { signal: AbortSignal.timeout(10_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    const base = (l?.indexed as { pair: string; samples: number; medianMs: number; p90Ms: number }[] | undefined)?.find((x) => x.pair.startsWith("84532->84532"));
    const lines = [
      `<b>Tsuneni on ${MODE_TAG}</b>`,
      w ? `Watcher: ${w.state ?? "?"} · ${(Number(w.balance ?? 0) / 1e18).toFixed(3)} ${MODE_TAG === "Mainnet" ? "REACT" : "lREACT"} · debt ${(Number(w.debt ?? 0) / 1e18).toFixed(3)}` : "Watcher: can't read it right now",
      base ? `Swap → callback on Base Sepolia: median ${seconds(base.medianMs)}, p90 ${seconds(base.p90Ms)} over ${base.samples} loops` : "Latency: can't read it right now",
    ];
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML", reply_markup: new InlineKeyboard().url("Live status ↗", `${APP_URL}/status`) });
  });

  bot.command("mute", async (ctx) => {
    await mute(ctx.chat.id, new Date(Date.now() + 8 * 3600_000));
    await ctx.reply("Quiet for 8 hours. /unmute to hear from me again sooner.");
  });
  bot.command("unmute", async (ctx) => {
    await mute(ctx.chat.id, null);
    await ctx.reply("Back on.");
  });
  bot.command("settings", async (ctx) => {
    const mine = await followsOf(ctx.chat.id);
    await ctx.reply(
      `${mine.length ? `Following: ${mine.map((a) => `<code>${shortAddr(a)}</code>`).join(", ")}.` : "Not following a wallet."}\n/unwatch 0x… stops one. /forget deletes everything I keep about you (your chat id and these addresses).`,
      { parse_mode: "HTML" },
    );
  });
  bot.command("forget", async (ctx) => {
    await forget(ctx.chat.id);
    await ctx.reply("Done: I keep nothing about you now.");
  });
  bot.command("help", async (ctx) => {
    await ctx.reply(
      "I tell you what your Tsuneni rules did, with the three transactions behind each one. I can't act on your positions, and your rules run on-chain without me.\n\n/start · link or see your wallets\n/positions · /rules · /status\n/watch 0x… · /unwatch 0x…\n/mute · /unmute · /settings · /forget\n\nI never ask for a seed phrase, a private key or a Telegram code.",
    );
  });
}
