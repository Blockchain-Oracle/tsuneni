// Create's backtest (the app spec "Create position": "backtester or its condition"): replay the pool's indexed
// price history against the range you chose, the same width centred on the price at the start, and against the rules
// you're adding. Only what the history shows: time in range, how often Follow the price would have re-ranged, and
// whether the exit would have fired. No fee or PnL estimate (that needs every position's liquidity over time).

export type PricePoint = { time: number; price: number }; // seconds, displayed price

export type Backtest = {
  /** seconds of history replayed, and how many swaps */
  span: number;
  swaps: number;
  since: number;
  /** without rules: the share of the time the price sat inside the range opened at the start */
  inRangeShare: number;
  /** with Follow the price: re-ranges, and the share of time in range (each re-range centres a new range) */
  reRanges: number;
  keptShare: number;
  /** with the exit (a fall of exitPct from the open price): when it would have closed the position, if it would */
  exitAt: number | null;
};

/** Needs at least a day and 20 swaps of history; replays at most the last `maxDays`. */
export const MIN_HISTORY_S = 86_400;
export const MIN_SWAPS = 20;

/** `waitS` and `maxPerDay` are the Keep rule's own (Create saves the defaults: 60 s, 6 a day): a crossing re-ranges only
 *  once the price has stayed out that long, and at most that many times a UTC day. The rules stop at the exit (the
 *  position is closed); the no-rules range keeps counting. */
export function backtest(
  points: PricePoint[],
  lowPct: number,
  highPct: number,
  opts: { keep: boolean; bufferPct: number; exitPct: number | null; now: number; maxDays: number; waitS: number; maxPerDay: number },
): Backtest | null {
  const from = opts.now - opts.maxDays * 86_400;
  const pts = points.filter((p) => p.time >= from && p.price > 0).sort((a, b) => a.time - b.time);
  if (pts.length < MIN_SWAPS) return null;
  const since = pts[0]!.time;
  const span = opts.now - since;
  if (span < MIN_HISTORY_S) return null;

  const rangeAt = (p: number) => ({ lo: p * (1 - lowPct / 100), hi: p * (1 + highPct / 100) });
  const p0 = pts[0]!.price;
  const fixed = rangeAt(p0);
  let kept = rangeAt(p0);
  let inFixed = 0;
  let inKept = 0;
  let reRanges = 0;
  let exitAt: number | null = null;
  const exitLevel = opts.exitPct != null ? p0 * (1 - opts.exitPct / 100) : null;
  const buf = opts.bufferPct / 100;

  let outSince: number | null = null; // when the price first went past an edge (the wait runs from here)
  let day = -1;
  let doneToday = 0;

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    // each price holds until the next swap (the last one until now)
    const until = i + 1 < pts.length ? pts[i + 1]!.time : opts.now;
    const dt = Math.max(0, until - p.time);
    // the exit closes the position here: from then on the rules have nothing to act on (the no-rules range, which
    // has no exit, keeps counting)
    if (exitLevel != null && exitAt == null && p.price <= exitLevel) exitAt = p.time;
    if (p.price >= fixed.lo && p.price <= fixed.hi) inFixed += dt;
    if (opts.keep && exitAt == null) {
      // past an edge by more than the buffer, and still past it after the wait: re-centre on the price (if today's
      // re-ranges allow)
      const out = p.price < kept.lo * (1 - buf) || p.price > kept.hi * (1 + buf);
      if (!out) outSince = null;
      else {
        outSince ??= p.time;
        // a later swap, or no swap at all, can complete the wait: it acts at the first price seen after it
        const due = outSince + opts.waitS;
        const at = Math.max(p.time, due);
        if (at <= until) {
          const d = Math.floor(at / 86_400);
          if (d !== day) {
            day = d;
            doneToday = 0;
          }
          if (doneToday < opts.maxPerDay) {
            kept = rangeAt(p.price);
            reRanges++;
            doneToday++;
            outSince = null;
            // in the new range only from the re-range on: the wait before it was spent outside the old one
            inKept += until - at;
            continue;
          }
        }
      }
      if (p.price >= kept.lo && p.price <= kept.hi) inKept += dt;
    }
  }
  return { span, swaps: pts.length, since, inRangeShare: inFixed / span, reRanges, keptShare: opts.keep ? inKept / span : inFixed / span, exitAt };
}
