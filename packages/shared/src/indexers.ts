import type { Mode } from "./chains";

/**
 * Each mode's read-only indexer (apps/indexer on Coolify): /latency, /proof/:chainId/:requestId, /summary and /sql for
 * `@ponder/client` live queries. Both run on tsuneni.xyz (the server's sslip.io names still answer too); Mainnet's reads the contracts
 * deployed on 4 Dec 2026 (packages/shared/addresses/mainnet.json).
 */
export const indexers: Record<Mode, string | null> = {
  testnet: "https://indexer.tsuneni.xyz",
  mainnet: "https://indexer-mainnet.tsuneni.xyz",
};
