// Block times in milliseconds. Base Sepolia reports `timestampMs` (200 ms blocks); Unichain Sepolia and Lasna only
// whole seconds. Ponder's `event.block.timestamp` is seconds, so latencies read the raw block. Each block is fetched
// once per process (and concurrent requests share one call).
import { type Hex, createPublicClient, http, toHex } from "viem";
import { BASE, LASNA, UNI } from "./deployments";

const rpc: Record<number, string> = {
  [BASE]: process.env.PONDER_RPC_URL_84532 ?? "https://base-sepolia-rpc.publicnode.com",
  [UNI]: process.env.PONDER_RPC_URL_1301 ?? "https://sepolia.unichain.org",
  [LASNA]: process.env.PONDER_RPC_URL_5318007 ?? "https://lasna-rpc.rnk.dev",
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
    p = client(chainId)
      .request({ method: "eth_getBlockByNumber", params: [toHex(block), false] })
      .then((b) => {
        const raw = b as unknown as { timestamp: Hex; timestampMs?: Hex } | null;
        if (!raw) return undefined;
        return raw.timestampMs ? BigInt(raw.timestampMs) : BigInt(raw.timestamp) * 1000n;
      })
      .catch(() => {
        cache.delete(key); // try again next time
        return undefined;
      });
    cache.set(key, p);
  }
  return p;
}
