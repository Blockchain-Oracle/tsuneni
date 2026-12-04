import { OTHER_MODE_URL } from "@/modes/testnet";

/** The same page in the other mode's app: a list, or a page about one address, keeps its path and its query (a tab,
 *  a window, a sort); a position or a pool is a different object on the other mode's chains, so it lands on Pools.
 *  Null when the other app isn't deployed. `search` is the page's own query (location.search), read at click time. */
export function otherModeHref(pathname: string, connected: boolean, search = ""): string | null {
  if (!OTHER_MODE_URL) return null;
  const keep = /^\/(pools|leaders|status|settings|demo|ai|privacy|terms|account\/0x[0-9a-fA-F]{40})?\/?$/.test(pathname);
  const path = keep ? pathname : /^\/(position|pool)\//.test(pathname) ? "/pools" : "/";
  const q = new URLSearchParams(keep ? search : "");
  q.delete("via");
  // ?via=switch (only for a connected wallet): the other app opens the wallet list on arrival if the wallet doesn't
  // reconnect there on its own; a visitor with no wallet just lands on the page
  if (connected) q.set("via", "switch");
  const qs = q.toString();
  return `${OTHER_MODE_URL.replace(/\/$/, "")}${path}${qs ? `?${qs}` : ""}`;
}
