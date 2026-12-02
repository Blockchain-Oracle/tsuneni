import type { Mode } from "./chains";

/**
 * Each mode's read-only indexer (apps/indexer on Coolify): /latency, /proof/:chainId/:requestId, /summary and /sql for
 * `@ponder/client` live queries. The Testnet one runs on an sslip.io name until the domain is bought; Mainnet's
 * arrives with the Mainnet contracts (S08).
 */
export const indexers: Record<Mode, string | null> = {
  testnet: "https://indexer-testnet.tsuneni.84.46.247.92.sslip.io",
  mainnet: null,
};
