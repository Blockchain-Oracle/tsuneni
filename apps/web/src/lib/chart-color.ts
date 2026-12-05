// A colour at an opacity in a form the charts' canvas library parses. It reads hex, rgb() and rgba(), but not
// color-mix(): a bar coloured with color-mix threw "Failed to parse color" on every paint (found 2026-12-04, the
// volume chart's dimmed bars).

/** The text colour that reads on a filled tag of `color`: near-black on a light fill (dark mode's bright green and
 *  gold), white on a deep one. */
export function inkOn(color: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return "#ffffff";
  const n = parseInt(m[1]!, 16);
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  // the contrast of white against it vs near-black (#131313, L ≈ 0.0065) against it
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.0565 ? "#ffffff" : "#131313";
}

/** "#ff5b2e" at 0.55 → "rgba(255, 91, 46, 0.55)"; any other form comes back as it is. */
export function fade(color: string, alpha: number): string {
  const c = color.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c);
  const hex = short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : c;
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (m) {
    const n = parseInt(m[1]!, 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(c);
  return rgb ? `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})` : c;
}
