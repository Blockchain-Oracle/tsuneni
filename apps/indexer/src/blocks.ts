// Block times in milliseconds. Base Sepolia reports `timestampMs` (200 ms blocks); Unichain Sepolia and Lasna only
// whole seconds. Ponder's `event.block.timestamp` is seconds, so latencies read the raw block. Each block is fetched
// once per process (and concurrent requests share one call).
import { type Hex, createPublicClient, http, toHex } from "viem";
import { BASE, EXTRA_CHAINS, LASNA, MAINNET, UNI } from "./deployments";

const rpc: Record<number, string> = {
  [BASE]: process.env[`PONDER_RPC_URL_${BASE}`] ?? (MAINNET ? "https://base-rpc.publicnode.com" : "https://base-sepolia-rpc.publicnode.com"),
  [UNI]: process.env[`PONDER_RPC_URL_${UNI}`] ?? (MAINNET ? "https://unichain-rpc.publicnode.com" : "https://sepolia.unichain.org"),
  [LASNA]: process.env[`PONDER_RPC_URL_${LASNA}`] ?? (MAINNET ? "https://mainnet-rpc.rnk.dev" : "https://lasna-rpc.rnk.dev"),
  ...Object.fromEntries(EXTRA_CHAINS.map((c) => [c.id, process.env[`PONDER_RPC_URL_${c.id}`] ?? c.rpc])),
};
const clients = new Map<number, ReturnType<typeof createPublicClient>>();
const cache = new Map<string, Promise<bigint | undefined>>();

function client(chainId: number) {
  let c = clients.get(chainId);
  if (!c) {
    const url = rpc[chainId];
    if (!url) throw new Error(`no RPC for chain ${chainId}`);
    c = createPublicClient({ transport: http(url, { retryCount: 4, retryDelay: 500 }) });
    clients.set(chainId, c);
  }
  return c;
}

export function blockTimeMs(chainId: number, block: bigint): Promise<bigint | undefined> {
  const key = `${chainId}-${block}`;
  let p = cache.get(key);
  if (!p) {
    // a public RPC can refuse a burst: retry with backoff before giving up, or the action is stored without a time
    // (and its proof without a latency) for good
    const read = async (): Promise<bigint | undefined> => {
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const b = await client(chainId).request({ method: "eth_getBlockByNumber", params: [toHex(block), false] });
          const raw = b as unknown as { timestamp: Hex; timestampMs?: Hex } | null;
          if (raw) return raw.timestampMs ? BigInt(raw.timestampMs) : BigInt(raw.timestamp) * 1000n;
        } catch {}
        await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
      }
      return undefined;
    };
    p = read().then((t) => {
      if (t == null) cache.delete(key); // try again next time
      return t;
    });
    cache.set(key, p);
  }
  return p;
}
