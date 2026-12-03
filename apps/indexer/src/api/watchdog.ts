// Restarts the indexer when a chain stops advancing.
//
// Ponder 0.18 keeps a WebSocket `newHeads` subscription that the provider has stopped feeding (no close, no error): live
// indexing then waits for a block forever while /health and /ready stay 200. Upstream calls it a known, unhandled case
// (ponder-sh/ponder#2286, #2264; the fix, #2389, is unmerged as of 0.18.9). Base Sepolia sat on one block for hours
// that way (2026-12-03) until the container was restarted by hand. A failing Coolify health check would not help:
// Coolify 4.7 marks an unhealthy app but never restarts it, and Traefik stops routing to it.
//
// So once a minute this compares each chain's indexed block (Ponder's /status) with the chain's own head (asked over the
// RPC the indexer uses). When one is more than STALL_RESTART_MINUTES behind and hasn't moved since the last look, it
// sends Ponder SIGTERM: Ponder releases its schema lock and exits 0, and Docker's restart policy (unless-stopped) starts
// the same container again, which resumes the same schema from its checkpoint. Off unless STALL_RESTART_MINUTES is set
// (the image sets it), so `ponder dev` never restarts itself.
import { publicClients } from "ponder:api";
import type { PublicClient } from "viem";

const minutes = Number(process.env.STALL_RESTART_MINUTES ?? 0);
const CHECK_MS = 60_000;
const self = `http://127.0.0.1:${process.env.PORT ?? "42069"}`;
const clients = publicClients as unknown as Record<string, PublicClient>;

type Status = Record<string, { id: number; block: { number: number; timestamp: number } }>;

/** The block each chain stood at on the previous look. */
const lastSeen = new Map<string, number>();

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms).unref()),
  ]);
}

/** Says which chain is stalled, or nothing. */
async function check(): Promise<string | undefined> {
  // Not ready = still backfilling or recovering (a deploy's ~100 s backfill, a restart's catch-up): nothing to judge.
  const ready = await fetch(`${self}/ready`, { signal: AbortSignal.timeout(10_000) });
  if (!ready.ok) {
    lastSeen.clear();
    return;
  }
  const status = (await (await fetch(`${self}/status`, { signal: AbortSignal.timeout(10_000) })).json()) as Status;
  for (const [chain, { block }] of Object.entries(status)) {
    const before = lastSeen.get(chain);
    lastSeen.set(chain, block.number);
    // Still moving (catching up after the historical sync stops 180 s short of the head, or a slow RPC): leave it.
    if (before === undefined || block.number !== before) continue;
    const client = clients[chain];
    if (!client) continue;
    // If the RPC can't say where the chain is, don't judge: a restart during an RPC outage would only take the API
    // offline (Ponder needs the RPC to start), and Ponder already exits on its own after 10 minutes of failed blocks.
    const head = await within(client.getBlock({ blockTag: "latest" }), 30_000).catch(() => undefined);
    if (!head) continue;
    const behind = Number(head.timestamp) - block.timestamp;
    if (behind > minutes * 60) {
      return `${chain} has stayed at block ${block.number}, ${Math.round(behind / 60)} min behind its head ${head.number}`;
    }
  }
}

export function startStallWatchdog() {
  const g = globalThis as { tsuneniStallWatchdog?: boolean };
  if (!(minutes > 0) || g.tsuneniStallWatchdog) return;
  g.tsuneniStallWatchdog = true;
  console.warn(`Stall watchdog: restarts the indexer when a chain's indexed block stops ${minutes} min or more behind its head`);

  const tick = async () => {
    const stalled = await check().catch(() => undefined);
    if (!stalled) {
      setTimeout(tick, CHECK_MS).unref();
      return;
    }
    console.error(`Stall watchdog: ${stalled}. Shutting down so Docker restarts the indexer.`);
    process.kill(process.pid, "SIGTERM");
    // Ponder forces its own exit 5 s into a shutdown; this is only for a shutdown that never finishes.
    setTimeout(() => process.exit(1), 20_000).unref();
  };
  setTimeout(tick, CHECK_MS).unref();
}
