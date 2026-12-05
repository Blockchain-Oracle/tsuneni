// What /demo plays. The narrated film from YouTube; whenever YouTube says it can't be embedded (private, removed,
// embedding off) the captioned walk-through built from real screens of this app. Times are seconds.

export type Chapter = { at: number; title: string };

export type Film = {
  /** The YouTube id or link (NEXT_PUBLIC_DEMO_VIDEO, when set, plays another video instead). */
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
 * The narrated film (2:40, recorded 5 Dec 2026). A new cut: paste its YouTube link (or id) into `youtube` with its
 * length and chapters, then deploy. Each chapter is where that part starts on the film's timeline, in whole seconds
 * (YouTube's `start` takes no fractions), rounded down unless the part starts within a tenth of the next second.
 */
export const FILM: Film = {
  youtube: process.env.NEXT_PUBLIC_DEMO_VIDEO || "https://youtu.be/_YBe7mXH_OA",
  title: "Tsuneni: your Uniswap rules, run on-chain in about a second",
  length: "2:40",
  blurb: "Narrated, with captions: an order placed live on Mainnet, then a rule acting about a second after its swap, with its three transactions.",
  chapters: [
    { at: 0, title: "A question for traders" },
    { at: 10, title: "Howdy, Reactive team" },
    { at: 21, title: "The bot that got broken into" },
    { at: 41, title: "What Tsuneni does" },
    { at: 54, title: "How Reactive runs your rule" },
    { at: 69, title: "Live on Mainnet: buy the dip" },
    { at: 94, title: "How fast: Run it now" },
    { at: 114, title: "Against a polling bot" },
    { at: 125, title: "The Telegram alert" },
    { at: 130, title: "Everything else it does" },
    { at: 146, title: "Live now: try it yourself" },
  ],
  x: "",
};

/** Played whenever YouTube won't let the film play in an embed: 2:09, captioned, no sound, real screens of the live Testnet app and Reactscan. */
export const WALKTHROUGH = {
  src: "/demo/walkthrough.mp4",
  poster: "/demo/walkthrough-poster.jpg",
  length: "2:09",
  blurb: "Captioned, no sound: real screens of the live app on Testnet. The narrated demo plays here once YouTube lets it.",
  chapters: [
    { at: 0, title: "Tsuneni" },
    { at: 6, title: "What it is" },
    { at: 18, title: "The problem" },
    { at: 24, title: "A test wallet on both chains" },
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
