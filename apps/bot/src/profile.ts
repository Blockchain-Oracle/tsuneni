// The bot's profile, set from code on every start so Telegram always matches the code: the seal as its photo (once per
// design, not on every restart), the short and long descriptions, the command menu and a plain menu button (no Mini
// App). The description picture (the 640 × 360 banner over an empty chat) can only be set in @BotFather.
import { createHash } from "node:crypto";
import { type Bot, InputFile } from "grammy";
import { swapState } from "./db.ts";
import { svgPng } from "./render/draw.ts";
import { avatarSvg } from "./render/seal.ts";
import { ABOUT, COMMANDS, DESCRIPTION } from "./words.ts";

export async function setProfile(bot: Bot): Promise<string[]> {
  const done: string[] = [];
  const step = async (name: string, f: () => Promise<unknown>) => {
    try {
      await f();
      done.push(name);
    } catch (e) {
      done.push(`${name} failed: ${String((e as Error).message ?? e).slice(0, 120)}`);
    }
  };
  await step("commands", () => bot.api.setMyCommands(COMMANDS));
  await step("short description", () => bot.api.setMyShortDescription(ABOUT));
  await step("description", () => bot.api.setMyDescription(DESCRIPTION));
  await step("menu button", () => bot.api.setChatMenuButton({ menu_button: { type: "commands" } }));
  const svg = avatarSvg(640);
  const version = createHash("sha1").update(svg).digest("hex").slice(0, 12);
  // Telegram keeps every photo a bot sets: set it only when the design changes
  if ((await swapState("bot", "profile-photo", version)) !== version)
    await step("photo", async () => bot.api.setMyProfilePhoto({ type: "static", photo: new InputFile(await svgPng(svg, 640), "tsuneni.png") }));
  return done;
}
