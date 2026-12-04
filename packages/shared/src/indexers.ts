import type { Mode } from "./chains";

/**
 * Each mode's read-only indexer (apps/indexer on Coolify): /latency, /proof/:chainId/:requestId, /summary and /sql for
 * `@ponder/client` live queries. Both run on sslip.io names until the domain is bought; Mainnet's reads the contracts
 * deployed on 4 Dec 2026 (packages/shared/addresses/mainnet.json).
 */
export const indexers: Record<Mode, string | null> = {
  testnet: "https://indexer-testnet.tsuneni.84.46.247.92.sslip.io",
  mainnet: "https://indexer-mainnet.tsuneni.84.46.247.92.sslip.io",
};
