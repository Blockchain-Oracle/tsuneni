// Tsuneni's Telegram messenger. Long polling (nothing inbound to secure), a /health for Coolify, alerts from the
// indexer every few seconds. Without a token it stays up and says so on /health, so the service can be deployed first.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { autoRetry } from "@grammyjs/auto-retry";
import { apiThrottler } from "@grammyjs/transformer-throttler";
import { Bot } from "grammy";
import { health, startAlerts } from "./alerts.ts";
import { ABOUT, COMMANDS, DESCRIPTION, registerCommands } from "./commands.ts";
import { db } from "./db.ts";

const token = process.env.TELEGRAM_BOT_TOKEN ?? (process.env.TELEGRAM_BOT_TOKEN_FILE ? readFileSync(process.env.TELEGRAM_BOT_TOKEN_FILE, "utf8").trim() : "");
const state = { telegram: "no token" as string, username: null as string | null };

createServer((req, res) => {
  if (req.url !== "/health") {
    res.writeHead(404).end();
    return;
  }
  const body = { ok: true, telegram: state.telegram, username: state.username, lastPoll: health.lastPoll, lastError: health.lastError, sent: health.sent };
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
}).listen(Number(process.env.PORT ?? 3000));

if (!token) {
  console.log("no TELEGRAM_BOT_TOKEN: /health is up, the bot waits for a token");
} else {
  await db();
  const bot = new Bot(token);
  bot.api.config.use(autoRetry({ maxRetryAttempts: 3, maxDelaySeconds: 30 }));
  bot.api.config.use(apiThrottler());
  registerCommands(bot);
  bot.catch((e) => {
    health.lastError = String(e.error).slice(0, 200);
  });
  const me = await bot.api.getMe();
  state.username = me.username;
  // the profile, once per start (cheap, and keeps BotFather's copy in step with the code)
  await bot.api.setMyCommands(COMMANDS).catch(() => {});
  await bot.api.setMyShortDescription(ABOUT).catch(() => {});
  await bot.api.setMyDescription(DESCRIPTION).catch(() => {});
  startAlerts(bot);
  state.telegram = "polling";
  console.log(`@${me.username} polling`);
  await bot.start({ drop_pending_updates: false, allowed_updates: ["message", "callback_query"] });
}
