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
