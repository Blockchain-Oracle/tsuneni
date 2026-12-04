// The app's rule glyphs (apps/web/src/components/marks/rule-glyph.tsx), as SVG for the bot's pictures: a 20 × 14 line
// diagram of what a rule does, in the signal colour.
const PATHS: Record<string, string> = {
  keep: `<path d="M1 9.5h5v-4h6v-3h7" stroke-opacity="0.45"/><path d="M1 12.5h5v-4h6v-3h7" stroke-opacity="0.45"/><path d="M1 11c2.5 0 3.5-3.5 6-3.5S10 4 13 4s4 .5 6 0"/>`,
  "exit-falls": `<path d="M1 10.5h18" stroke-dasharray="2 2" stroke-opacity="0.55"/><path d="M1 3c3 0 4 2 6 2.5S10 4 12 6.5s3 6 7 6.5"/>`,
  "exit-rises": `<path d="M1 3.5h18" stroke-dasharray="2 2" stroke-opacity="0.55"/><path d="M1 11c3 0 4-2 6-2.5S10 10 12 7.5s3-6 7-6.5"/>`,
  either: `<path d="M1 2h18M1 12h18" stroke-dasharray="2 2" stroke-opacity="0.55"/><path d="M1 7c2 0 3-2 5-2s3 4 5 4 3-3 4-3 2 1 4 1"/>`,
  trailing: `<path d="M1 12c3-1 4-6 7-8.5S11 3 12 4.5"/><path d="M8 6.5h4v2h3v2h4" stroke-opacity="0.55"/><path d="M12 4.5c1.5 2 3 5 7 8"/>`,
  fees: `<path d="M10 1.5c-1.6 2.2-2.4 3.4-2.4 4.4a2.4 2.4 0 0 0 4.8 0c0-1-.8-2.2-2.4-4.4z"/><path d="M3 9v3.5h14V9"/>`,
  move: `<path d="M1 4h6M1 9h6" stroke-opacity="0.55"/><path d="M13 6h6M13 11h6"/><path d="M7.5 6.5c2-2.5 3.5-2.5 5 0"/><path d="M11 5l1.6 1.6L10.8 7.6"/>`,
  rebalance: `<path d="M5 12.5V4M14 12.5V7" stroke-opacity="0.55"/><path d="M2 8h16" stroke-dasharray="2 2"/><path d="M5 8v4.5M14 8v4.5"/>`,
  "price-trigger": `<path d="M1 7h8" stroke-dasharray="2 2" stroke-opacity="0.55"/><path d="M1 11c2 0 3-6 5-8"/><path d="M11 7h7M15.5 4.5L18 7l-2.5 2.5"/>`,
  order: `<path d="M1 10.5h18" stroke-dasharray="2 2" stroke-opacity="0.55"/><path d="M1 3c4 0 5 3 8 4s5 2 6 4.5"/><circle cx="15.6" cy="10.6" r="1.6" fill="currentColor" stroke="none"/>`,
  // a copy (the app's copy mark): a second sheet behind, a plus on the front one
  copy: `<rect x="6.5" y="1" width="12" height="9" rx="1.5"/><path d="M3.5 4.5v7a1.5 1.5 0 0 0 1.5 1.5h10" stroke-opacity="0.55"/><path d="M12.5 3.2v4.6M10.2 5.5h4.6"/>`,
  "order-rises": `<path d="M1 3.5h18" stroke-dasharray="2 2" stroke-opacity="0.55"/><path d="M1 11c4 0 5-3 8-4s5-2 6-4.5"/><circle cx="15.6" cy="3.4" r="1.6" fill="currentColor" stroke="none"/>`,
};

const uris = new Map<string, string>();
/** A glyph as a data URI (any kind the app knows; Follow the price when unknown). */
export function glyphUri(kind: string, color = "#b8330e"): string {
  const key = `${kind}:${color}`;
  const hit = uris.get(key);
  if (hit) return hit;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 14" width="40" height="28" fill="none" color="${color}" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${PATHS[kind] ?? PATHS.keep}</svg>`;
  const uri = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  uris.set(key, uri);
  return uri;
}
