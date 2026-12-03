// How a screen reaches the chat. A screen is one message (a picture with its caption, or text) with its buttons, edited
// in place as the person taps around, the way trading bots keep one panel. Pictures are rendered once per content and
// re-used by Telegram's file id, so a Refresh that changes nothing uploads nothing.
import { createHash } from "node:crypto";
import { type Api, type Context, GrammyError, InlineKeyboard, InputFile } from "grammy";
import type { El } from "./render/draw.ts";
import { png } from "./render/draw.ts";

/** A picture: a key for its content (the same key, the same picture), how to draw it, and its size (1200×630 unless
 *  said: the strip on a screen of words is shorter). */
export type Pic = { key: string; draw: () => El; size?: { width: number; height: number } };
export type Panel = { text: string; kb: InlineKeyboard; pic?: Pic };

const CAPTION = 1024;
const TEXT = 4096;

/** What Telegram counts against its limits: the text after it parses the HTML (tags and link targets out, an entity
 *  as one character). Counting the raw HTML cut Home's last lines with 300 characters to spare. */
const shown = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&(?:#\d+|#x[0-9a-f]+|[a-z]+);/gi, "x").length;

/** Cut to Telegram's limit on a line break, never inside a tag, and never ending on a divider. */
export function fit(text: string, max: number): string {
  if (shown(text) <= max) return text;
  const out: string[] = [];
  let n = 0;
  for (const l of text.split("\n")) {
    if (n + shown(l) + 1 > max - 2) break;
    out.push(l);
    n += shown(l) + 1;
  }
  while (out.length && /^[─\s]*$/.test(out.at(-1)!)) out.pop();
  return `${out.join("\n")}\n…`;
}

export const picKey = (...parts: unknown[]) => createHash("sha1").update(JSON.stringify(parts)).digest("hex").slice(0, 20);

// content key → Telegram file id (a picture uploaded once is sent again by id)
const fileIds = new Map<string, string>();
function remember(key: string, msg: { photo?: { file_id: string }[] } | true) {
  if (msg === true || !msg.photo?.length) return;
  fileIds.set(key, msg.photo.at(-1)!.file_id);
  if (fileIds.size > 400) fileIds.delete(fileIds.keys().next().value!);
}
async function media(pic: Pic): Promise<string | InputFile> {
  return fileIds.get(pic.key) ?? new InputFile(await png(pic.draw(), pic.size), `${pic.key}.png`);
}

/** Telegram draws its own corner arrow on a link button: the label's "↗" would make two. */
function tidy(kb: InlineKeyboard): InlineKeyboard {
  for (const row of kb.inline_keyboard) for (const b of row) if ("url" in b) b.text = b.text.replace(/\s*↗$/, "");
  return kb;
}

const notModified = (e: unknown) => e instanceof GrammyError && /not modified/i.test(e.description);
const cantEdit = (e: unknown) => e instanceof GrammyError && /can't be edited|not found|no text in the message|no media|message to edit/i.test(e.description);

/** Send a screen as a new message; the message id. */
export async function send(api: Api, chatId: number, p: Panel, opts: { silent?: boolean } = {}): Promise<number> {
  if (p.pic) {
    const m = await api.sendPhoto(chatId, await media(p.pic), { caption: fit(p.text, CAPTION), parse_mode: "HTML", reply_markup: tidy(p.kb), disable_notification: opts.silent });
    remember(p.pic.key, m);
    return m.message_id;
  }
  const m = await api.sendMessage(chatId, fit(p.text, TEXT), { parse_mode: "HTML", reply_markup: tidy(p.kb), link_preview_options: { is_disabled: true }, disable_notification: opts.silent });
  return m.message_id;
}

/** Replace a message with a screen: edit it in place when Telegram allows, else send it new and drop the old one. */
export async function replace(api: Api, chatId: number, messageId: number, hadPhoto: boolean, p: Panel): Promise<number> {
  try {
    if (p.pic) {
      const m = await api.editMessageMedia(chatId, messageId, { type: "photo", media: await media(p.pic), caption: fit(p.text, CAPTION), parse_mode: "HTML" }, { reply_markup: tidy(p.kb) });
      remember(p.pic.key, m);
      return messageId;
    }
    if (!hadPhoto) {
      await api.editMessageText(chatId, messageId, fit(p.text, TEXT), { parse_mode: "HTML", reply_markup: tidy(p.kb), link_preview_options: { is_disabled: true } });
      return messageId;
    }
  } catch (e) {
    if (notModified(e)) return messageId;
    if (!cantEdit(e)) throw e;
  }
  // a picture can't become text (and an old message can't be edited): a fresh message, the old one removed
  const id = await send(api, chatId, p, { silent: true });
  await api.deleteMessage(chatId, messageId).catch(() => {});
  return id;
}

/** Show a screen for a tap: in place of the tapped message, or new for a command. */
export async function show(ctx: Context, p: Panel): Promise<number> {
  const msg = ctx.callbackQuery?.message;
  if (msg) return replace(ctx.api, msg.chat.id, msg.message_id, !!("photo" in msg && msg.photo), p);
  return send(ctx.api, ctx.chat!.id, p);
}

/**
 * Answer a tap: Telegram spins the button until it's answered, which is the loading state while a screen is read.
 * Answered at once with a toast when there is one, else when the work is done (or after 4 s, so it never hangs).
 */
export async function tap(ctx: Context, work: () => Promise<string | void>) {
  let answered = false;
  const answer = (text?: string, alert = false) => {
    if (answered) return;
    answered = true;
    return ctx.answerCallbackQuery(text ? { text, show_alert: alert } : undefined).catch(() => {});
  };
  const slow = setTimeout(() => void answer("Reading Tsuneni…"), 4_000);
  try {
    const toast = await work();
    await answer(toast || undefined);
  } catch (e) {
    await answer(`Couldn't read it: ${String((e as Error)?.message ?? e).slice(0, 150)}`, true);
    throw e;
  } finally {
    clearTimeout(slow);
  }
}

/** Buttons, two to a row. */
export function grid(kb: InlineKeyboard, buttons: [string, string][], perRow = 2) {
  buttons.forEach(([label, data], i) => {
    kb.text(label, data);
    if ((i + 1) % perRow === 0 && i < buttons.length - 1) kb.row();
  });
  if (buttons.length) kb.row();
  return kb;
}

/** Old screens' do-nothing taps (headings and page numbers are disabled buttons now). */
export const NOOP = "v1:x";

/** ◀ 1 / 3 ▶ under a paged list (only with more than one page); an end with nowhere to go has no arrow. */
export function pager(kb: InlineKeyboard, page: number, pages: number, to: (p: number) => string) {
  if (pages <= 1) return kb;
  if (page > 0) kb.text("◀", to(page - 1));
  kb.disabled(`${page + 1} / ${pages}`);
  if (page < pages - 1) kb.text("▶", to(page + 1));
  return kb.row();
}
