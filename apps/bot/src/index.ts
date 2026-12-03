// Tsuneni's Telegram bot. Long polling (nothing inbound to secure), a /health for Coolify, alerts on their own clocks.
// Without a token it stays up and says so on /health, so the service can be deployed first.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { autoRetry } from "@grammyjs/auto-retry";
import { apiThrottler } from "@grammyjs/transformer-throttler";
import { Bot, GrammyError } from "grammy";
import { health, startAlerts } from "./alerts.ts";
import { wire } from "./bot.ts";
import { db } from "./db.ts";
import { setProfile } from "./profile.ts";
import { BOT } from "./words.ts";

const token = process.env.TELEGRAM_BOT_TOKEN ?? (process.env.TELEGRAM_BOT_TOKEN_FILE ? readFileSync(process.env.TELEGRAM_BOT_TOKEN_FILE, "utf8").trim() : "");
const state = { telegram: "no token" as string, username: null as string | null, profile: [] as string[] };

createServer((req, res) => {
  if (req.url !== "/health") {
    res.writeHead(404).end();
    return;
  }
  const body = { ok: true, telegram: state.telegram, username: state.username, profile: state.profile, lastPoll: health.lastPoll, lastStates: health.lastStates, lastError: health.lastError, sent: health.sent };
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
}).listen(Number(process.env.PORT ?? 3000));

if (!token) {
  console.log("no TELEGRAM_BOT_TOKEN: /health is up, the bot waits for a token");
} else {
  await db();
  const bot = new Bot(token);
  bot.api.config.use(autoRetry({ maxRetryAttempts: 3, maxDelaySeconds: 30 }));
  bot.api.config.use(apiThrottler());
  wire(bot);
  bot.catch((e) => {
    // "message is not modified" and friends are part of editing panels in place, not failures
    if (e.error instanceof GrammyError && /not modified|query is too old/i.test(e.error.description)) return;
    health.lastError = String(e.error).slice(0, 200);
    console.error(e.error);
  });
  const me = await bot.api.getMe();
  state.username = me.username ?? null;
  if (me.username) BOT.username = me.username;
  state.profile = await setProfile(bot);
  startAlerts(bot);
  // A deploy starts the new container while the old one still polls, and Telegram lets one poller in at a time (409).
  // The old one stops polling on SIGTERM; the new one waits its turn instead of crashing.
  let stopping = false;
  for (const signal of ["SIGTERM", "SIGINT"] as const)
    process.once(signal, () => {
      stopping = true;
      void bot.stop().finally(() => process.exit(0));
    });
  console.log(`@${me.username} starting · profile: ${state.profile.join(", ")}`);
  while (!stopping) {
    try {
      state.telegram = "polling";
      await bot.start({ drop_pending_updates: false, allowed_updates: ["message", "callback_query"] });
      break;
    } catch (e) {
      if (!(e instanceof GrammyError && e.error_code === 409)) throw e;
      state.telegram = "waiting for the previous instance to stop polling";
      await new Promise((r) => setTimeout(r, 5_000));
    }
  }
}
