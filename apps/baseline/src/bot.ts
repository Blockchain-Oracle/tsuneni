// The polling-bot baseline: what an off-chain keeper does in place of Reactive. Every POLL_MS it reads the pool's
// tick over RPC; when an order rule on its own Executor instance holds, it calls `execute` itself (its key is that
// instance's proxy and watcher). Same contracts and action code as the Reactive path; only the trigger path differs.
import type { Address, Hex } from "viem";
import { base, executorAbi, pub, sleep, tickOf, wallet } from "./chain.ts";

type Rule = { version: number; trigger: number; action: number; status: number; below: number; above: number };

const BELOW = 2;
const ABOVE = 3;
const EITHER = 4;

function holds(r: Rule, tick: number): boolean {
  if (r.trigger === BELOW) return tick <= r.below;
  if (r.trigger === ABOVE) return tick >= r.above;
  if (r.trigger === EITHER) return tick <= r.below || tick >= r.above;
  return false;
}

export type BotEvent = { ruleId: bigint; tick: number; seenAt: number; hash: Hex };
/** What the bot actually did: tick reads (its observation cadence) and every RPC call it made, with the span. */
export type BotStats = { polls: number; rpcCalls: number; startedAt: number; endedAt: number };

export async function runBot(opts: {
  pollMs: number;
  executor: Address;
  poolId: Hex;
  owner: Address;
  onSend?: (e: BotEvent) => void;
  stop: () => boolean;
  stats?: BotStats;
}) {
  const st = opts.stats ?? { polls: 0, rpcCalls: 0, startedAt: 0, endedAt: 0 };
  st.startedAt = Date.now();
  const w = wallet("baseline-bot.key");
  const me = w.account.address;
  const rules = new Map<bigint, Rule>();
  const sent = new Set<bigint>();
  let requestId = BigInt(Date.now()) << 16n;
  let refreshedAt = 0;
  // our own nonce: a load-balanced RPC can answer a stale pending count between two quick sends ("nonce too low")
  let nonce = await pub.getTransactionCount({ address: me, blockTag: "pending" });
  while (!opts.stop()) {
    const started = Date.now();
    if (started - refreshedAt > 3000) {
      const ids = (await pub.readContract({ address: opts.executor, abi: executorAbi, functionName: "rulesOf", args: [opts.owner] })) as bigint[];
      st.rpcCalls++;
      for (const id of ids) {
        if (sent.has(id)) continue;
        const [, , , v] = (await pub.readContract({ address: opts.executor, abi: executorAbi, functionName: "getRule", args: [id] })) as [Address, number, number, Rule];
        st.rpcCalls++;
        if (v.status === 1) rules.set(id, v);
        else rules.delete(id);
      }
      refreshedAt = Date.now();
    }
    const tick = await tickOf(opts.poolId);
    st.polls++;
    st.rpcCalls++;
    for (const [id, r] of rules) {
      if (sent.has(id) || !holds(r, tick)) continue;
      sent.add(id);
      try {
        const hash = await w.writeContract({
          address: opts.executor,
          abi: executorAbi,
          functionName: "execute",
          args: [me, ++requestId, id, r.version, 0n, tick, tick, 0],
          gas: 700_000n,
          nonce: nonce++,
        });
        st.rpcCalls++;
        opts.onSend?.({ ruleId: id, tick, seenAt: Date.now(), hash });
      } catch (e) {
        // a bot that crashes on one failed send would miss every later order: note it, re-read the nonce, go on
        console.log(`bot: send for rule ${id} failed: ${(e instanceof Error ? e.message : String(e)).split("\n")[0]}`);
        sent.delete(id);
        nonce = await pub.getTransactionCount({ address: me, blockTag: "pending" });
      }
    }
    await sleep(Math.max(0, opts.pollMs - (Date.now() - started)));
  }
  st.endedAt = Date.now();
}

// `node src/bot.ts`: run on its own against the baseline Executor and the test pool.
if (import.meta.url === `file://${process.argv[1]}`) {
  const pollMs = Number(process.env.POLL_MS ?? 1000);
  const owner = (process.env.OWNER ?? "0xeB56Cd93bBFe22bD410D638bF37bBee915cC3664") as Address;
  console.log(`baseline bot · polling every ${pollMs} ms · executor ${base.baselineExecutor}`);
  await runBot({
    pollMs,
    executor: base.baselineExecutor,
    poolId: base.testPool.poolId,
    owner,
    onSend: (e) => console.log(`rule ${e.ruleId} at tick ${e.tick} → ${e.hash}`),
    stop: () => false,
  });
}
