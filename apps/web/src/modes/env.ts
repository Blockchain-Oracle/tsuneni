// Build-time settings both modes read. Kept apart from the configs so mainnet.ts and testnet.ts can share them.
import { indexers } from "@tsuneni/shared";

export type Mode = "testnet" | "mainnet";

/** The mode this deployment serves first (NEXT_PUBLIC_MODE, read at build time). The server always renders it; the
 *  browser can switch to the other in place (Settings → Testnet mode). */
export const BUILD_MODE: Mode = process.env.NEXT_PUBLIC_MODE === "mainnet" ? "mainnet" : "testnet";

/** Each mode's own index. NEXT_PUBLIC_INDEXER_URL still points the build's own mode somewhere else (a local index). */
export function indexerFor(mode: Mode): string {
  const own = mode === "testnet" ? process.env.NEXT_PUBLIC_INDEXER_URL_TESTNET : process.env.NEXT_PUBLIC_INDEXER_URL_MAINNET;
  return own || (mode === BUILD_MODE ? process.env.NEXT_PUBLIC_INDEXER_URL : undefined) || indexers[mode] || "";
}

/** The cookie that remembers a browser's mode, and the URL parameter that sets it (`?mode=mainnet`). */
export const MODE_COOKIE = "tsuneni-mode";
