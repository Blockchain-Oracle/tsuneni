// How Explore writes value. Every figure is in USDC. On Mainnet USDC is dollars, so cells read "$38.4K" as the
// reference does. On Testnet it's a test token worth nothing: the cells drop the sign and the column header names the
// unit (`UNIT`), so no Testnet figure reads as money.
import { IS_TESTNET } from "@/modes/testnet";

/** The unit a column header names on Testnet (" · USDC"); nothing on Mainnet, where every cell carries "$". */
export const unitNote = () => (IS_TESTNET ? " · USDC" : "");

/** "$38.4K", "$1.21", "$0.003" on Mainnet; the same without "$" on Testnet. */
export function money(x: number | null | undefined, o: { compact?: boolean } = {}): string {
  if (x == null || !Number.isFinite(x)) return "—";
  const sign = x < 0 ? "−" : "";
  const a = Math.abs(x);
  let body: string;
  if (o.compact !== false && a >= 1000) body = a.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: a >= 1e6 ? 2 : 1 });
  else if (a === 0) body = "0";
  else if (a < 0.01) body = a < 0.0001 ? "<0.0001" : a.toPrecision(2);
  else body = a.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${sign}${IS_TESTNET ? "" : "$"}${body}`;
}

/** A figure in the stable token where no column header names the unit: "$1.2K" on Mainnet, "1.2K USDC" on Testnet
 *  (test tokens are no money). */
export function stable(x: number | null | undefined, o: { compact?: boolean } = {}): string {
  const v = money(x, o);
  return IS_TESTNET && v !== "—" ? `${v} USDC` : v;
}

/** A move as the reference writes it: the size, with the direction carried by a triangle and colour beside it. */
export function moveOf(now: number | null | undefined, then: number | null | undefined): number | null {
  if (now == null || then == null || !Number.isFinite(now) || !Number.isFinite(then) || then === 0) return null;
  return ((now - then) / then) * 100;
}
