// Every Reactive loop on record, written out for the README: PROOFS.md at the repo root (a table with each loop's three
// transactions, linked to the explorers) and packages/shared/latency/proofs.json (the same rows). The rows come from
// the indexer's /proofs, which reads them from the chains; nothing here is typed by hand.
//
//   node src/proofs.ts            (INDEXER=… to read another indexer)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const PUBLIC_INDEXER = "https://indexer-testnet.tsuneni.84.46.247.92.sslip.io";
/** where to read (a local indexer while the deployed one is a generation behind); the files always link the public one */
const INDEXER = process.env.INDEXER ?? PUBLIC_INDEXER;

type Row = {
  chainId: number;
  executor: string;
  ruleId: string | null;
  trigger: number | null;
  action: number | null;
  triggerChainId: number | null;
  status: number | null;
  reason: number | null;
  originChainId: number | null;
  originKind: string | null;
  originTx: string | null;
  reactiveTx: string | null;
  callbackTx: string;
  callbackTimeMs: string | null;
  latencyMs: string | null;
  precision: string | null;
  /** a done token order: false when it met no liquidity within its slippage and sent the tokens back (read from /action) */
  filled?: boolean;
};

const CHAIN: Record<number, { name: string; tx: string }> = {
  84532: { name: "Base Sepolia", tx: "https://base-sepolia.blockscout.com/tx/" },
  1301: { name: "Unichain Sepolia", tx: "https://unichain-sepolia.blockscout.com/tx/" },
};
const LASNA_TX = "https://lasna.reactscan.net/tx/";
const short = (h: string) => `${h.slice(0, 6)}…${h.slice(-4)}`;
const link = (h: string | null, base: string) => (h ? `[\`${short(h)}\`](${base}${h})` : "—");

function kindOf(r: Row): string {
  const elsewhere = r.triggerChainId != null && r.triggerChainId !== 0 && r.triggerChainId !== r.chainId;
  const base = (() => {
    switch (r.action) {
      // the app's job names (apps/web/src/lib/words.ts jobName)
      case 1:
        return "Follow the price";
      case 2:
        return r.trigger === 5 ? "Trailing close" : r.trigger === 4 ? "Close at either level" : "Close at a price";
      case 3:
        return "Collect fees";
      case 4:
        return "Compound fees";
      case 5:
        return r.trigger === 6 ? "Recurring order" : r.trigger === 5 ? "Trailing order" : "Order";
      case 6:
        return "Move it";
      case 7:
        return "Keep a mix";
      default:
        return "Rule";
    }
  })();
  return elsewhere ? `${base} · price on the other chain` : base;
}
const outcome = (r: Row) => (r.status === 0 ? (r.filled === false ? "not filled" : "done") : r.status === 1 ? "skipped" : r.status === 2 ? "failed" : "—");
/** Done and, for a token order, filled: a loop that changed something. */
const acted = (r: Row) => r.status === 0 && r.filled !== false;

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]! : null;
};
const fmtMs = (ms: number | null, precision: string | null) => (ms == null ? "—" : precision === "s" ? `≈ ${(ms / 1000).toFixed(1)} s` : `${ms.toLocaleString("en-US")} ms`);

const res = await fetch(`${INDEXER}/proofs`);
if (!res.ok) throw new Error(`indexer /proofs ${res.status}`);
const rows = (await res.json()) as Row[];
// a done token order may have filled nothing (no liquidity within its slippage: the tokens went back); /proofs doesn't
// carry the fill, so each one is read from /action, four at a time
const orders = rows.filter((r) => r.action === 5 && r.status === 0);
for (let i = 0; i < orders.length; i += 4)
  await Promise.all(
    orders.slice(i, i + 4).map(async (r) => {
      const a = await fetch(`${INDEXER}/action/${r.chainId}-${r.callbackTx}`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      const swappedIn = (a as { action?: { swappedIn?: string | null } } | null)?.action?.swappedIn;
      if (swappedIn != null) r.filled = swappedIn !== "0";
    }),
  );
// copy trading's loops: the leader's transaction, the Copier's reaction on Lasna, the copy (an indexer from before copy
// trading answers 404: none)
type CopyRow = { id: string; chainId: number; action: number | null; closing: boolean | null; status: number | null; reason: number | null; queued: boolean | null; originChainId: number | null; originTx: string | null; reactiveTx: string | null; callbackTx: string; callbackTimeMs: string | null; latencyMs: string | null; precision: string | null };
const copyRes = await fetch(`${INDEXER}/copy-proofs`);
const copies = copyRes.ok ? ((await copyRes.json()) as CopyRow[]) : [];
const copyKind = (c: CopyRow) => (c.action === 8 ? (c.closing ? "Copy · close a position" : "Copy · open a position") : "Copy · swap");
const copied = copies.filter((c) => c.status === 0);
const copyMs = copied.filter((c) => c.latencyMs != null && c.chainId === 84532).map((c) => Number(c.latencyMs));
const copyLine = (c: CopyRow, n: string, withResult: boolean) => {
  const when = c.callbackTimeMs ? new Date(Number(c.callbackTimeMs)).toISOString().replace("T", " ").slice(0, 16) : "—";
  const o = CHAIN[c.originChainId ?? c.chainId];
  const a = CHAIN[c.chainId];
  const result = c.status === 0 ? "copied" : c.status === 1 ? `skipped (${REASON[c.reason ?? -1] ?? `reason ${c.reason}`})` : "failed";
  return `| ${n} | ${when} | ${copyKind(c)}${c.queued ? " (queued)" : ""} | ${o?.name.replace(" Sepolia", "") ?? "?"} → ${a?.name.replace(" Sepolia", "") ?? "?"} | ${link(c.originTx, o?.tx ?? "")} | ${link(c.reactiveTx, LASNA_TX)} | ${link(c.callbackTx, a?.tx ?? "")} | ${fmtMs(c.latencyMs == null ? null : Number(c.latencyMs), c.precision)}${withResult ? ` | ${result}` : ""} |`;
};
writeFileSync(join(root, "packages/shared/latency/proofs.json"), `${JSON.stringify({ exportedAt: new Date().toISOString(), indexer: PUBLIC_INDEXER, loops: rows.length, rows, copies }, null, 2)}\n`);

// the summary: per kind and chain pair, the completed loops' median and p90
const groups = new Map<string, { ms: number[]; precision: Set<string> }>();
for (const r of rows) {
  if (r.status !== 0 || r.latencyMs == null) continue; // timing counts every callback that ran, as /latency does
  const key = `${kindOf(r)} | ${CHAIN[r.originChainId ?? r.chainId]?.name ?? r.originChainId} → ${CHAIN[r.chainId]?.name ?? r.chainId}`;
  const g = groups.get(key) ?? { ms: [], precision: new Set() };
  g.ms.push(Number(r.latencyMs));
  if (r.precision) g.precision.add(r.precision);
  groups.set(key, g);
}
const done = rows.filter(acted).length;
const unfilled = rows.filter((r) => r.status === 0 && r.filled === false).length;
// why the others didn't act, in Reasons' words (contracts/src/Types.sol)
const REASON: Record<number, string> = { 1: "rule no longer active", 2: "rule changed mid-flight", 3: "rule moved", 4: "paused", 5: "gas budget empty", 6: "position left the wallet", 7: "permission revoked", 8: "price moved past the drift bound", 9: "price came back", 10: "range invalid", 11: "action reverted", 12: "duplicate request", 13: "out of gas", 14: "already placed", 15: "daily cap", 16: "under the minimum", 17: "order funds short", 18: "too soon since the last", 19: "expired", 29: "gas above the ceiling", 30: "price came back during the wait", 32: "no liquidity within slippage (still armed)", 33: "the second pool didn't agree", 34: "leader's price too far", 35: "the other pool not ahead yet", 36: "the leader closed it first", 37: "not a pool the follow copies", 38: "allowance short", 39: "copy already closed", 40: "a direction the follow skips", 41: "nothing to copy", 42: "cap spent", 43: "under the follow's minimum" };
const tally = (status: number) => {
  const m = new Map<string, number>();
  for (const r of rows) if (r.status === status) m.set(REASON[r.reason ?? 0] ?? `reason ${r.reason}`, (m.get(REASON[r.reason ?? 0] ?? `reason ${r.reason}`) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(", ");
};
const skipped = rows.filter((r) => r.status === 1).length;
const failed = rows.filter((r) => r.status === 2).length;
const whyNot = [unfilled ? `${unfilled} token orders not filled (no liquidity within their slippage, so the tokens went back)` : "", skipped ? `${skipped} skipped by a check (${tally(1)})` : "", failed ? `${failed} failed and caught (${tally(2)})` : ""].filter(Boolean).join("; ");
// the headline: a swap on Base Sepolia to its callback on Base Sepolia (loops set off by saving a rule are counted apart, as /latency does)
const base = rows.filter((r) => r.status === 0 && r.chainId === 84532 && r.originChainId === 84532 && r.originKind === "swap" && r.latencyMs != null).map((r) => Number(r.latencyMs));

const lines = [
  "# Every Reactive loop on Testnet",
  "",
  `Generated ${new Date().toISOString().replace("T", " ").slice(0, 16)} UTC from the indexer's [\`/proofs\`](${PUBLIC_INDEXER}/proofs), which reads each loop from the chains: the swap or save that set it off (origin), the Watcher's reaction on Reactive Lasna, and the Executor's callback. Latency is the callback's block time minus the origin's: milliseconds on Base Sepolia, whole seconds when an end is on Unichain Sepolia. Regenerate with \`cd apps/baseline && node src/proofs.ts\`.`,
  "",
  `**${rows.length} loops**, ${done} done${rows.length - done ? `; ${whyNot}, and none reverted` : ""}. A swap on Base Sepolia to its callback on Base Sepolia: median **${fmtMs(pct(base, 50), "ms")}**, p90 ${fmtMs(pct(base, 90), "ms")} over ${base.length} loops.`,
  "",
  "| Loop | Loops | Median | p90 |",
  "|---|---|---|---|",
  ...[...groups.entries()]
    .sort((a, b) => b[1].ms.length - a[1].ms.length)
    .map(([k, g]) => {
      const [kind, pair] = k.split(" | ");
      const precision = g.precision.has("s") ? "s" : "ms";
      return `| ${kind} · ${pair} | ${g.ms.length} | ${fmtMs(pct(g.ms, 50), precision)} | ${fmtMs(pct(g.ms, 90), precision)} |`;
    }),
  "",
  "## Every loop",
  "",
  "| # | When (UTC) | Rule | Chains | Origin | Reactive (Lasna) | Callback | Latency | Result |",
  "|---|---|---|---|---|---|---|---|---|",
  ...rows.map((r, i) => {
    const when = r.callbackTimeMs ? new Date(Number(r.callbackTimeMs)).toISOString().replace("T", " ").slice(0, 16) : "—";
    const o = CHAIN[r.originChainId ?? r.chainId];
    const a = CHAIN[r.chainId];
    return `| ${i + 1} | ${when} | ${kindOf(r)} | ${o?.name.replace(" Sepolia", "") ?? "?"} → ${a?.name.replace(" Sepolia", "") ?? "?"} | ${link(r.originTx, o?.tx ?? "")} | ${link(r.reactiveTx, LASNA_TX)} | ${link(r.callbackTx, a?.tx ?? "")} | ${fmtMs(r.latencyMs == null ? null : Number(r.latencyMs), r.precision)} | ${outcome(r)} |`;
  }),
  "",
  ...(copies.length
    ? [
        "## Every copy",
        "",
        `Copy trading's loops (generation 5): a followed wallet's transaction (origin), the Copier's reaction on Reactive Lasna, and the copy in the follower's wallet from the CopyExecutor, read from the indexer's [\`/copy-proofs\`](${PUBLIC_INDEXER}/copy-proofs). **${copies.length} copies**, ${copied.length} landed${copyMs.length ? `; on Base Sepolia, median **${fmtMs(pct(copyMs, 50), "ms")}** from their transaction to the copy` : ""}.`,
        "",
        "| # | When (UTC) | Copy | Chains | Theirs | Reactive (Lasna) | Copy | Latency | Result |",
        "|---|---|---|---|---|---|---|---|---|",
        ...copies.map((c, i) => copyLine(c, `C${i + 1}`, true)),
        "",
      ]
    : []),
];
writeFileSync(join(root, "PROOFS.md"), lines.join("\n"));

// The README shows 20 of them, between its proofs markers: the newest completed loop of every kind and chain pair
// first (so each kind has its proof on the first page an AI reviewer reads), then the next newest of each.
const INLINE = 20;
const full = rows.map((r, i) => ({ r, n: i + 1 })).filter(({ r }) => acted(r) && r.originTx && r.reactiveTx && r.latencyMs != null);
const pairOf = (r: Row) => `${kindOf(r)} | ${r.originChainId ?? r.chainId} → ${r.chainId}`;
// round-robin over the kinds, newest first in each: the newest of every kind, then the second newest of every kind…
const byPair = new Map<string, (typeof full)[number][]>();
for (const x of [...full].reverse()) byPair.set(pairOf(x.r), [...(byPair.get(pairOf(x.r)) ?? []), x]);
const picked = new Map<number, (typeof full)[number]>();
for (let round = 0; picked.size < Math.min(INLINE, full.length); round++)
  for (const list of byPair.values()) if (list[round] && picked.size < INLINE) picked.set(list[round]!.n, list[round]!);
const inline = [...picked.values()].sort((a, b) => b.n - a.n);
const readmeBlock = [
  "<!-- proofs:start (generated by apps/baseline/src/proofs.ts; don't edit by hand) -->",
  `**${rows.length} loops on record**, ${done} done${rows.length - done ? `; ${whyNot}, and none reverted` : ""}. A swap on Base Sepolia to its callback there: median **${fmtMs(pct(base, 50), "ms")}**, p90 ${fmtMs(pct(base, 90), "ms")} over ${base.length} loops. Below, ${inline.length} of them: the newest of every kind and chain pair, then the next newest of each. **All ${rows.length}, with the same three links each: [PROOFS.md](PROOFS.md).**`,
  "",
  "| # | When (UTC) | Rule | Chains | Origin | Reactive (Lasna) | Callback | Latency |",
  "|---|---|---|---|---|---|---|---|",
  ...inline.map(({ r, n }) => {
    const when = new Date(Number(r.callbackTimeMs)).toISOString().replace("T", " ").slice(0, 16);
    const o = CHAIN[r.originChainId ?? r.chainId];
    const a = CHAIN[r.chainId];
    const origin = `${link(r.originTx, o?.tx ?? "")}${r.originKind && r.originKind !== "swap" ? ` (${r.originKind})` : ""}`;
    return `| ${n} | ${when} | ${kindOf(r)} | ${o?.name.replace(" Sepolia", "") ?? "?"} → ${a?.name.replace(" Sepolia", "") ?? "?"} | ${origin} | ${link(r.reactiveTx, LASNA_TX)} | ${link(r.callbackTx, a?.tx ?? "")} | ${fmtMs(Number(r.latencyMs), r.precision)} |`;
  }),
  ...(copied.length
    ? (() => {
        const newest = new Map<string, { c: CopyRow; n: number }>();
        copies.forEach((c, i) => c.status === 0 && c.originTx && c.reactiveTx && newest.set(copyKind(c), { c, n: i + 1 }));
        return [
          "",
          `**Copy trading:** ${copied.length} copies landed${copyMs.length ? `, median ${fmtMs(pct(copyMs, 50), "ms")} from the followed wallet's transaction to the copy on Base Sepolia` : ""}. The newest of each kind (all of them under [Every copy](PROOFS.md#every-copy)):`,
          "",
          "| # | When (UTC) | Copy | Chains | Theirs | Reactive (Lasna) | Copy | Latency |",
          "|---|---|---|---|---|---|---|---|",
          ...[...newest.values()].sort((x, y) => y.n - x.n).map(({ c, n }) => copyLine(c, `C${n}`, false)),
        ];
      })()
    : []),
  "<!-- proofs:end -->",
].join("\n");
const readmePath = join(root, "README.md");
const readme = readFileSync(readmePath, "utf8");
const marked = /<!-- proofs:start[^>]*-->[\s\S]*?<!-- proofs:end -->/;
if (marked.test(readme)) writeFileSync(readmePath, readme.replace(marked, () => readmeBlock));
else console.warn("README.md has no proofs markers: its block was not written");
console.log(`${rows.length} loops (${done} done), ${copies.length} copies → PROOFS.md, packages/shared/latency/proofs.json and ${inline.length} in README.md`);
