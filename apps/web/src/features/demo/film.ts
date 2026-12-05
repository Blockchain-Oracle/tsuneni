// What /demo plays. The narrated film once it's on YouTube; until then (and whenever YouTube says it can't be embedded:
// private, removed, embedding off) the captioned walk-through built from real screens of this app. Times are seconds.

export type Chapter = { at: number; title: string };

export type Film = {
  /** The YouTube id or link. Empty until the video is published (NEXT_PUBLIC_DEMO_VIDEO also sets it). */
  youtube: string;
  title: string;
  /** "2:58": shown over the chapters, and the end a shared `?t=` must fall before. */
  length: string;
  /** One line under the player. */
  blurb: string;
  /** Moments to jump to (/demo?t=<at>), in order. Empty: the player takes the full width. */
  chapters: Chapter[];
  /** The same film posted on X, if it is. */
  x?: string;
};

/**
 * The narrated film. Paste its YouTube link (or id) into `youtube` once it's published, with its length and chapters,
 * then deploy: /demo plays it, and the walk-through steps aside.
 */
export const FILM: Film = {
  youtube: process.env.NEXT_PUBLIC_DEMO_VIDEO ?? "",
  title: "Tsuneni: your Uniswap rules, run on-chain in about a second",
  length: "",
  blurb: "A rule set on a Uniswap position acts about a second after the swap that crosses it, with the proof on three explorers.",
  chapters: [],
  x: "",
};

/** Played until the film is up: 2:09, captioned, no sound, real screens of the live Testnet app and Reactscan. */
export const WALKTHROUGH = {
  src: "/demo/walkthrough.mp4",
  poster: "/demo/walkthrough-poster.jpg",
  length: "2:09",
  blurb: "Captioned walk-through, no sound: real screens of the live app on Testnet, and a re-range on Base Sepolia in 800 ms.",
  chapters: [
    { at: 0, title: "Tsuneni" },
    { at: 6, title: "What it is" },
    { at: 18, title: "The problem" },
    { at: 24, title: "A test wallet, funded on both chains" },
    { at: 36, title: "A position and its rules" },
    { at: 42, title: "Add a rule" },
    { at: 48, title: "Another pool's price" },
    { at: 60, title: "The proof: 800 ms" },
    { at: 72, title: "Checked on Reactive's explorer" },
    { at: 78, title: "Orders" },
    { at: 84, title: "Manage a position" },
    { at: 96, title: "How fast, against a bot" },
    { at: 102, title: "Every pool" },
    { at: 114, title: "Your permissions and budgets" },
    { at: 120, title: "Live now on Testnet" },
  ] satisfies Chapter[],
} as const;

/** A YouTube watch, share, embed or Shorts link, or a bare id → the id; null for anything else. */
export function youtubeId(v: string | undefined | null): string | null {
  if (!v) return null;
  const m = v.match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{11})/);
  return m?.[1] ?? (/^[\w-]{11}$/.test(v.trim()) ? v.trim() : null);
}

/** Through YouTube's no-cookie player, so nothing is stored until Play; `start` jumps there and plays. */
export const embedUrl = (id: string, start: number | null) =>
  `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1${start === null ? "" : `&start=${start}&autoplay=1`}`;
export const watchUrl = (id: string, start?: number | null) => `https://youtu.be/${id}${start ? `?t=${start}` : ""}`;
/** YouTube's oEmbed answers 200 only for a video anyone with the link can play in an embed. */
export const oembedUrl = (id: string) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;

/** "2:58" → 178; null for an empty or malformed length. */
export function seconds(length: string): number | null {
  const m = /^(\d+):([0-5]\d)$/.exec(length.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** 65 → "1:05". */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
