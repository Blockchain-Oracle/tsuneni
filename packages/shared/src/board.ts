// The Leaders board's figures and ranks, and a wallet's picture: one rule for every surface (the web board, the wallet
// page, the AI connector and the Telegram pictures), so no two of them can show the same board differently.

const signed = (x: number, dp: number) =>
  `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;

/** How a board shows its figures (USDC): when any score on it is under a cent, every row keeps four decimals, so a
 *  near-tie reads as one; otherwise two. A figure that rounds to zero carries no sign ("0.0000", not "−0.0000"). */
export function boardFigure(scores: number[]): (x: number) => string {
  const dp = scores.some((x) => Math.abs(x) < 0.01) ? 4 : 2;
  const zero = 0.5 * 10 ** -dp;
  return (x) => (Math.abs(x) < zero ? (0).toFixed(dp) : signed(x, dp));
}

/** Ranks from the figures as shown: rows that read the same share a rank (1, 2, 2, 4), since an order between equal
 *  figures means nothing. `figures` in board order (best first). */
export function tiedRanks(figures: string[]): number[] {
  return figures.map((f) => figures.indexOf(f) + 1);
}

/** A wallet's picture, from its own address: two colours and an angle for a gradient disc. Lightness and saturation
 *  are fixed so every picture reads on the light and the dark theme alike; the same address always gets the same one.
 *  Hex colours, so the Telegram pictures' renderer (Satori, then resvg) draws them as the browser does. */
export function walletPicture(address: string): { from: string; to: string; angle: number } {
  const hex = address.toLowerCase().replace(/^0x/, "").padEnd(40, "0");
  const byte = (i: number) => parseInt(hex.slice(i * 2, i * 2 + 2), 16) || 0;
  // hues from bytes far apart in the address (its first and last bytes differ most between wallets)
  const h1 = Math.round(((byte(0) << 8) | byte(19)) % 360);
  const h2 = (h1 + 40 + (byte(10) % 140)) % 360;
  const angle = (byte(5) % 8) * 45;
  return { from: hslHex(h1, 0.62, 0.58), to: hslHex(h2, 0.58, 0.46), angle };
}

/** A wallet's mark: one of twelve plain shapes in one of ten colours, both picked from the address, drawn at two
 *  thirds of a disc tinted with the same colour (12 % on light, 16 % on dark). Every surface draws a wallet the same
 *  way: the app's avatar, and the bot's pictures once they move to it. Shapes are on a 24 grid. */
export const MARK_COLOURS = {
  light: ["#F50DB4", "#FFBF17", "#FF8934", "#85754A", "#0C8911", "#78E744", "#00C3A0", "#23A3FF", "#4981FF", "#4300B0"],
  dark: ["#FC74FE", "#FFF612", "#FF4D00", "#996F01", "#21C95E", "#B1F13C", "#5CFE9D", "#3ADCFF", "#0047FF", "#9E62FF"],
} as const;

export const MARK_SHAPES: readonly string[] = [
  "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16Z", // disc
  "M12 3.5 20.5 12 12 20.5 3.5 12Z", // diamond
  "M12 4.5 20 18.5H4Z", // triangle
  "M12 4l7 4v8l-7 4-7-4V8Z", // hexagon
  "M12 3c.8 4.6 4.4 8.2 9 9-4.6.8-8.2 4.4-9 9-.8-4.6-4.4-8.2-9-9 4.6-.8 8.2-4.4 9-9Z", // four-point star
  "M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5Z", // plus
  "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16Zm0 4.5a3.5 3.5 0 1 1 0 7a3.5 3.5 0 1 1 0-7Z", // ring (even-odd)
  "M4 15.5a8 8 0 0 1 16 0Z", // half disc
  "M12 3.5a4 4 0 1 0 0 8a4 4 0 1 0 0-8Zm0 9a4 4 0 1 0 0 8a4 4 0 1 0 0-8Z", // two dots
  "M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z", // rounded square
  "M5 19C5 10 10 5 19 5c0 9-5 14-14 14Z", // leaf
  "M8.5 5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7Zm7 0a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7Zm-7 7a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7Zm7 0a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7Z", // clover
];

export function walletMark(address: string): { colour: number; shape: number } {
  // FNV-1a over the lower-case address: cheap, stable, and spread well enough for ten colours × twelve shapes
  let h = 0x811c9dc5;
  for (const ch of address.toLowerCase()) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193);
  }
  const n = h >>> 0;
  return { colour: n % MARK_COLOURS.light.length, shape: Math.floor(n / MARK_COLOURS.light.length) % MARK_SHAPES.length };
}

function hslHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
