// Granting a test wallet its funds: read what it holds on each chain, reserve a grant for every line below its
// threshold (within the day's limits), and let one worker per chain send the queued grants in batches through
// TestnetFunder with the operator key. Server only.
import { type Address, type Hex, createPublicClient, createWalletClient, erc20Abi, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia, unichainSepolia } from "viem/chains";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { testnetFunderAbi } from "@tsuneni/shared/abis/testnetFunder";
import { type ChainConfig, chainList } from "@/modes/testnet";
import { TRY_GRANT, TRY_LIMITS } from "@/modes/try";
import { ledger } from "./db";

const funderAbi = testnetFunderAbi;

const viemChain = (c: ChainConfig) => (c.id === unichainSepolia.id ? unichainSepolia : baseSepolia);
const reader = (c: ChainConfig) => createPublicClient({ chain: viemChain(c), transport: http(c.rpc) });

export type ChainGrant = {
  chainId: number;
  /** queued · sent · done · failed: a grant · limit: today's top-ups used · funded: nothing needed ·
   *  empty: the reserve is at the judge-link floor · down: no funder, or the chain couldn't be read */
  status: "queued" | "sent" | "done" | "failed" | "limit" | "funded" | "empty" | "down";
  tx?: string | null;
  error?: string | null;
  /** grants counted against today's limit (TRY_LIMITS.topUpsPerDay, reset 00:00 UTC); on the status read only */
  usedToday?: number;
};

export type FundingResult =
  | { ok: true; chains: ChainGrant[] }
  | { ok: false; condition: "try-ip-limit" | "faucet-down" | "funding-check-failed" };

/** What each line needs to reach its grant again, if it fell below its threshold. */
async function needs(c: ChainConfig, wallet: Address) {
  const r = reader(c);
  const weth = c.tokens.find((t) => t.symbol === "WETH")!.address;
  const usdc = c.tokens.find((t) => t.symbol === "USDC")!.address;
  const [eth, wethBal, usdcBal, budget, rules] = await Promise.all([
    r.getBalance({ address: wallet }),
    r.readContract({ address: weth, abi: erc20Abi, functionName: "balanceOf", args: [wallet] }),
    r.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf", args: [wallet] }),
    r.readContract({ address: c.executor, abi: executorAbi, functionName: "budget", args: [wallet] }) as Promise<bigint>,
    r.readContract({ address: c.executor, abi: executorAbi, functionName: "rulesOf", args: [wallet] }) as Promise<readonly bigint[]>,
  ]);
  const top = (have: bigint, line: { grant: bigint; below: bigint }) => (have < line.below ? line.grant - have : 0n);
  // On a chain with no rules yet, the gas budget is sent as wallet ETH: the first rule there adds it to the budget in
  // the same transaction (every way of saving a rule tops a short budget up). A direct grant is a BudgetChanged event
  // the Watcher pays a reaction for, and most visitors use one chain. A chain with rules gets its budget directly, so
  // those rules keep acting.
  const lazy = budget < TRY_GRANT.budget.below && rules.length === 0;
  const ethLine = lazy ? { grant: TRY_GRANT.eth.grant + TRY_GRANT.budget.grant, below: TRY_GRANT.eth.below + TRY_GRANT.budget.grant } : TRY_GRANT.eth;
  return {
    eth: top(eth, ethLine),
    weth: top(wethBal, TRY_GRANT.weth),
    usdc: top(usdcBal, TRY_GRANT.usdc),
    budget: lazy ? 0n : top(budget, TRY_GRANT.budget),
  };
}

async function reserveOf(c: ChainConfig) {
  const [eth, weth, usdc] = await reader(c).readContract({ address: c.funder!, abi: funderAbi, functionName: "reserve" });
  return { eth, weth, usdc };
}

/** Public Try stops while the reserve holds only the judge link's wallets (the first-run flow "The reserve"), and a
 *  grant is queued only when what's left above that floor covers it (else `try-reserve-empty`, never a failed send). */
function covers(r: { eth: bigint; weth: bigint; usdc: bigint } | null, need: { eth: bigint; weth: bigint; usdc: bigint; budget: bigint }, judge = false) {
  if (!r) return false;
  // the judge link draws on what public Try leaves held back
  const n = judge ? 0n : TRY_LIMITS.reserveFloorWallets;
  return (
    r.eth >= n * (TRY_GRANT.eth.grant + TRY_GRANT.budget.grant) + need.eth + need.budget &&
    r.weth >= n * TRY_GRANT.weth.grant + need.weth &&
    r.usdc >= n * TRY_GRANT.usdc.grant + need.usdc
  );
}

/** Reserve today's grants for a test wallet (idempotent: a grant still on its way is returned, not doubled). */
export async function requestFunding(wallet: Address, ip: string, opts: { judge?: boolean; verified?: boolean } = {}): Promise<FundingResult> {
  const sql = await ledger();
  const operator = process.env.TRY_OPERATOR_KEY;
  if (!sql || !operator) return { ok: false, condition: "faucet-down" };
  const address = wallet.toLowerCase();
  const chains = chainList.filter((c) => c.funder);
  if (!chains.length) return { ok: false, condition: "faucet-down" };
  // balances and reserves first, outside the transaction (RPC calls don't belong inside a lock)
  const [need, stock] = await Promise.all([
    Promise.all(chains.map((c) => needs(c, wallet).catch(() => null))),
    Promise.all(chains.map((c) => reserveOf(c).catch(() => null))),
  ]);

  // a grant stuck "sent" would block this wallet's next one: settle it first
  await Promise.all(chains.map((c) => reconcile(c.id, address).catch(() => {})));

  const result = await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${address}))`;
    const [known] = await tx`select judge from try_ledger.wallets where address = ${address}`;
    // the judge link's exemptions hold for at most TRY_LIMITS.judgeWallets wallets (one lock for the count)
    let judge = !!opts.judge;
    if (judge && !known?.judge) {
      await tx`select pg_advisory_xact_lock(hashtext('try-judge-wallets'))`;
      const [{ n }] = await tx`select count(*)::int as n from try_ledger.wallets where judge`;
      judge = n < TRY_LIMITS.judgeWallets;
      // the last slot went to another request meanwhile: this one skipped the human check, so it can't go on as an
      // ordinary visit either
      if (!judge && !opts.verified) return { ok: false as const, condition: "funding-check-failed" as const };
    }
    if (!known) {
      // one IP's new wallets are counted and inserted under one lock, so concurrent ones can't each pass the cap
      await tx`select pg_advisory_xact_lock(hashtext(${`try-ip:${ip}`}))`;
      const [{ n }] = await tx`select count(*)::int as n from try_ledger.wallets
        where ip = ${ip} and day = (now() at time zone 'utc')::date`;
      if (n >= TRY_LIMITS.walletsPerIpPerDay && !judge) return { ok: false as const, condition: "try-ip-limit" as const };
      // marked a judge wallet below, only once a grant is queued (a slot isn't spent on a request that funds nothing)
      await tx`insert into try_ledger.wallets (address, ip) values (${address}, ${ip})`;
    }
    const out: ChainGrant[] = [];
    for (let i = 0; i < chains.length; i++) {
      const c = chains[i]!;
      const n = need[i];
      if (!n) {
        out.push({ chainId: c.id, status: "down" });
        continue;
      }
      const [pending] = await tx`select status, tx from try_ledger.grants
        where address = ${address} and chain_id = ${c.id} and status in ('queued', 'sent')
        order by id desc limit 1`;
      if (pending) {
        out.push({ chainId: c.id, status: pending.status, tx: pending.tx });
        continue;
      }
      if (n.eth + n.weth + n.usdc + n.budget === 0n) {
        out.push({ chainId: c.id, status: "funded" });
        continue;
      }
      if (!covers(stock[i], n, judge)) {
        out.push({ chainId: c.id, status: "empty" });
        continue;
      }
      const [{ used }] = await tx`select count(*)::int as used from try_ledger.grants
        where address = ${address} and chain_id = ${c.id} and status <> 'failed'
          and day = (now() at time zone 'utc')::date`;
      if (used >= TRY_LIMITS.topUpsPerDay) {
        out.push({ chainId: c.id, status: "limit" });
        continue;
      }
      await tx`insert into try_ledger.grants (address, chain_id, eth, weth, usdc, budget)
        values (${address}, ${c.id}, ${n.eth.toString()}, ${n.weth.toString()}, ${n.usdc.toString()}, ${n.budget.toString()})`;
      out.push({ chainId: c.id, status: "queued" });
    }
    if (judge && !known?.judge && out.some((g) => g.status === "queued")) await tx`update try_ledger.wallets set judge = true where address = ${address}`;
    return { ok: true as const, chains: out };
  });
  if (result.ok) for (const g of result.chains) if (g.status === "queued") kick(g.chainId);
  return result;
}

/** The latest grant per chain for a wallet (the checklist polls this). Each poll also unsticks the wallet's grants:
 *  one left "sent" gets its receipt read (the worker stopped waiting, or the server restarted), and one still queued
 *  restarts its chain's worker (after a restart nothing else would until another visitor asked). */
export async function fundingStatus(wallet: Address): Promise<ChainGrant[] | null> {
  const sql = await ledger();
  if (!sql) return null; // not configured: the route answers faucet-down
  const address = wallet.toLowerCase();
  const read = () => sql`select distinct on (chain_id) chain_id, status, tx, error from try_ledger.grants
    where address = ${address} order by chain_id, id desc`;
  let rows = await read();
  const sent = rows.filter((r) => r.status === "sent").map((r) => r.chain_id as number);
  if (sent.length) {
    await Promise.all(sent.map((chainId) => reconcile(chainId, address).catch(() => {})));
    rows = await read();
  }
  for (const r of rows) if (r.status === "queued") kick(r.chain_id as number);
  // the same count requestFunding checks against TRY_LIMITS.topUpsPerDay
  const today = await sql`select chain_id, count(*)::int as used from try_ledger.grants
    where address = ${address} and status <> 'failed' and day = (now() at time zone 'utc')::date group by chain_id`;
  const used = new Map(today.map((t) => [t.chain_id as number, t.used as number]));
  return rows.map((r) => ({ chainId: r.chain_id as number, status: r.status, tx: r.tx, error: r.error, usedToday: used.get(r.chain_id as number) ?? 0 }));
}

/** Settles grants left "sent" for 30 s or more from their receipts. A transaction the node no longer knows after
 *  10 minutes was dropped: failed, so the wallet can be funded again (never while it might still land). */
async function reconcile(chainId: number, address?: string) {
  const sql = await ledger();
  const c = chainList.find((x) => x.id === chainId);
  if (!sql || !c) return;
  const rows = address
    ? await sql`select id, tx, extract(epoch from now() - updated_at)::int as age from try_ledger.grants
        where status = 'sent' and chain_id = ${chainId} and address = ${address} and updated_at < now() - interval '30 seconds'`
    : await sql`select id, tx, extract(epoch from now() - updated_at)::int as age from try_ledger.grants
        where status = 'sent' and chain_id = ${chainId} and updated_at < now() - interval '30 seconds' limit 50`;
  const r = reader(c);
  for (const g of rows) {
    if (!g.tx) continue;
    const receipt = await r.getTransactionReceipt({ hash: g.tx as Hex }).catch(() => null);
    if (receipt) {
      await sql`update try_ledger.grants set status = ${receipt.status === "success" ? "done" : "failed"}, updated_at = now() where tx = ${g.tx}`;
      continue;
    }
    if ((g.age as number) < 600) continue;
    const known = await r.getTransaction({ hash: g.tx as Hex }).catch(() => null);
    if (!known) await sql`update try_ledger.grants set status = 'failed', error = 'dropped: never mined', updated_at = now() where tx = ${g.tx}`;
  }
}

// ---------------------------------------------------------------- one worker per chain

const running = new Set<number>();

function kick(chainId: number) {
  if (running.has(chainId)) return;
  running.add(chainId);
  void work(chainId)
    .catch(() => {})
    .finally(() => running.delete(chainId));
}

/** Sends the chain's queued grants in batches. One process, one worker per chain: the operator's nonce never races. */
async function work(chainId: number) {
  const sql = await ledger();
  const key = process.env.TRY_OPERATOR_KEY as Hex | undefined;
  const c = chainList.find((x) => x.id === chainId);
  if (!sql || !key || !c?.funder) return;
  const wallet = createWalletClient({ account: privateKeyToAccount(key), chain: viemChain(c), transport: http(c.rpc) });
  const r = reader(c);
  for (;;) {
    const rows = await sql`select id, address, eth, weth, usdc, budget from try_ledger.grants
      where chain_id = ${chainId} and status = 'queued' order by id limit ${TRY_LIMITS.batch}`;
    if (!rows.length) return;
    const ids = rows.map((x) => x.id as string);
    let hash: Hex;
    try {
      hash = await wallet.writeContract({
        address: c.funder,
        abi: funderAbi,
        functionName: "fund",
        args: [
          rows.map((x) => ({
            wallet: x.address as Address,
            eth: BigInt(x.eth),
            weth: BigInt(x.weth),
            usdc: BigInt(x.usdc),
            budget: BigInt(x.budget),
          })),
        ],
      });
    } catch (e) {
      const why = e instanceof Error ? e.message.slice(0, 300) : "send failed";
      await sql`update try_ledger.grants set status = 'failed', error = ${why}, updated_at = now() where id in ${sql(ids)}`;
      continue;
    }
    // the hash is stored before anything waits on it, so a restart can reconcile instead of resending
    await sql`update try_ledger.grants set status = 'sent', tx = ${hash}, updated_at = now() where id in ${sql(ids)}`;
    try {
      const receipt = await r.waitForTransactionReceipt({ hash, timeout: 120_000 });
      const status = receipt.status === "success" ? "done" : "failed";
      await sql`update try_ledger.grants set status = ${status}, updated_at = now() where id in ${sql(ids)}`;
    } catch {
      // no receipt yet: left as sent; the status route shows it and a later visit reconciles it
      return;
    }
  }
}

/** The funder's reserve per chain, for Status's "days left" and `try-reserve-empty`. */
export async function reserves() {
  const key = process.env.TRY_OPERATOR_KEY as Hex | undefined;
  const operator = key ? privateKeyToAccount(key).address : null;
  return Promise.all(
    chainList
      .filter((c) => c.funder)
      .map(async (c) => ({
        chainId: c.id,
        ...(await reserveOf(c)),
        // the key that sends grants pays their gas: at zero every grant fails
        operatorEth: operator ? await reader(c).getBalance({ address: operator }).catch(() => null) : null,
      })),
  );
}

/** Grants sent per day on each chain over the last 7 days (the reserve's pace on Status: wallets left ÷ this =
 *  days left). Empty when the ledger isn't configured. */
export async function grantPace(): Promise<Map<number, number>> {
  const sql = await ledger();
  if (!sql) return new Map();
  const rows = await sql`select chain_id, count(*)::int as n from try_ledger.grants
    where status = 'done' and updated_at > now() - interval '7 days' group by chain_id`;
  return new Map(rows.map((r) => [r.chain_id as number, (r.n as number) / 7]));
}

/** Whether the judge link may still skip the human check for this wallet: before TRY_LIMITS.judgeUntil, and while the
 *  wallet is already a judge wallet or fewer than TRY_LIMITS.judgeWallets exist. requestFunding re-checks under a lock. */
export async function judgeSlotFor(wallet: Address): Promise<boolean> {
  if (Date.now() >= TRY_LIMITS.judgeUntil) return false;
  const sql = await ledger();
  if (!sql) return false;
  const [row] = await sql`select judge from try_ledger.wallets where address = ${wallet.toLowerCase()}`;
  if (row?.judge) return true;
  const [{ n }] = await sql`select count(*)::int as n from try_ledger.wallets where judge`;
  return n < TRY_LIMITS.judgeWallets;
}
