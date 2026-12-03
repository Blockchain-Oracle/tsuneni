// Rules a test wallet's positions had when Keep it moved them to your own wallet (`position-kept`): remembered in this
// browser, so each moved position can offer "Set up the same rules", signed by your wallet. Cleared one by one as
// they're set up, or dismissed.
import type { RuleRow } from "@/lib/indexer";

const STORE = "tsuneni.kept.v1";

type Kept = Record<string, RuleRow[]>; // "chainId-tokenId" → its rules

function read(): Kept {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "{}") as Kept;
  } catch {
    return {};
  }
}

export function saveKept(rules: RuleRow[]) {
  const all = read();
  for (const r of rules) {
    const k = `${r.chainId}-${r.tokenId}`;
    all[k] = [...(all[k] ?? []).filter((x) => x.id !== r.id), r];
  }
  localStorage.setItem(STORE, JSON.stringify(all));
}

export function keptFor(chainId: number, tokenId: string): RuleRow[] {
  return read()[`${chainId}-${tokenId}`] ?? [];
}

export function forgetKept(chainId: number, tokenId: string, ruleId?: string) {
  const all = read();
  const k = `${chainId}-${tokenId}`;
  all[k] = ruleId ? (all[k] ?? []).filter((r) => r.id !== ruleId) : [];
  if (!all[k]!.length) delete all[k];
  localStorage.setItem(STORE, JSON.stringify(all));
}
