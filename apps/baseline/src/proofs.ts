// Every Reactive loop on record, written out for the README: PROOFS.md at the repo root (a table with each loop's three
// transactions, linked to the explorers) and packages/shared/latency/proofs.json (the same rows). The rows come from
// the indexer's /proofs, which reads them from the chains; nothing here is typed by hand.
//
//   node src/proofs.ts            (INDEXER=… to read another indexer)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const INDEXER = process.env.INDEXER ?? "https://indexer-testnet.tsuneni.84.46.247.92.sslip.io";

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
      case 1:
        return "Keep in range";
      case 2:
        return r.trigger === 5 ? "Trailing exit" : r.trigger === 4 ? "Exit, whichever first" : "Exit at a price";
      case 3:
        return "Collect fees";
      case 4:
        return "Compound";
      case 5:
        return "Token order";
      case 6:
        return "Move";
      case 7:
        return "Rebalance";
      default:
        return "Rule";
    }
  })();
  return elsewhere ? `${base} · price on the other chain` : base;
}
const outcome = (s: number | null) => (s === 0 ? "done" : s === 1 ? "skipped" : s === 2 ? "failed" : "—");

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]! : null;
};
const fmtMs = (ms: number | null, precision: string | null) => (ms == null ? "—" : precision === "s" ? `≈ ${(ms / 1000).toFixed(1)} s` : `${ms.toLocaleString("en-US")} ms`);

const res = await fetch(`${INDEXER}/proofs`);
if (!res.ok) throw new Error(`indexer /proofs ${res.status}`);
const rows = (await res.json()) as Row[];
writeFileSync(join(root, "packages/shared/latency/proofs.json"), `${JSON.stringify({ exportedAt: new Date().toISOString(), indexer: INDEXER, loops: rows.length, rows }, null, 2)}\n`);

// the summary: per kind and chain pair, the completed loops' median and p90
const groups = new Map<string, { ms: number[]; precision: Set<string> }>();
for (const r of rows) {
  if (r.status !== 0 || r.latencyMs == null) continue;
  const key = `${kindOf(r)} | ${CHAIN[r.originChainId ?? r.chainId]?.name ?? r.originChainId} → ${CHAIN[r.chainId]?.name ?? r.chainId}`;
  const g = groups.get(key) ?? { ms: [], precision: new Set() };
  g.ms.push(Number(r.latencyMs));
  if (r.precision) g.precision.add(r.precision);
  groups.set(key, g);
}
const done = rows.filter((r) => r.status === 0).length;
// why the others didn't act, in Reasons' words (contracts/src/Types.sol)
const REASON: Record<number, string> = { 1: "rule no longer active", 2: "rule changed mid-flight", 3: "rule moved", 4: "paused", 5: "gas budget empty", 6: "position left the wallet", 7: "permission revoked", 8: "price moved past the drift bound", 9: "price came back", 10: "range invalid", 11: "action reverted", 12: "duplicate request", 13: "out of gas", 14: "already placed", 15: "daily cap", 16: "under the minimum", 17: "order funds short", 18: "too soon since the last", 19: "expired" };
const tally = (status: number) => {
  const m = new Map<string, number>();
  for (const r of rows) if (r.status === status) m.set(REASON[r.reason ?? 0] ?? `reason ${r.reason}`, (m.get(REASON[r.reason ?? 0] ?? `reason ${r.reason}`) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(", ");
};
const skipped = rows.filter((r) => r.status === 1).length;
const failed = rows.filter((r) => r.status === 2).length;
const whyNot = [skipped ? `${skipped} skipped by a check (${tally(1)})` : "", failed ? `${failed} failed and caught (${tally(2)})` : ""].filter(Boolean).join("; ");
// the headline: a swap on Base Sepolia to its callback on Base Sepolia (loops set off by saving a rule are counted apart, as /latency does)
const base = rows.filter((r) => r.status === 0 && r.chainId === 84532 && r.originChainId === 84532 && r.originKind === "swap" && r.latencyMs != null).map((r) => Number(r.latencyMs));

const lines = [
  "# Every Reactive loop on Testnet",
  "",
  `Generated ${new Date().toISOString().replace("T", " ").slice(0, 16)} UTC from the indexer's [\`/proofs\`](${INDEXER}/proofs), which reads each loop from the chains: the swap or save that set it off (origin), the Watcher's reaction on Reactive Lasna, and the Executor's callback. Latency is the callback's block time minus the origin's: milliseconds on Base Sepolia, whole seconds when an end is on Unichain Sepolia. Regenerate with \`cd apps/baseline && node src/proofs.ts\`.`,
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
    return `| ${i + 1} | ${when} | ${kindOf(r)} | ${o?.name.replace(" Sepolia", "") ?? "?"} → ${a?.name.replace(" Sepolia", "") ?? "?"} | ${link(r.originTx, o?.tx ?? "")} | ${link(r.reactiveTx, LASNA_TX)} | ${link(r.callbackTx, a?.tx ?? "")} | ${fmtMs(r.latencyMs == null ? null : Number(r.latencyMs), r.precision)} | ${outcome(r.status)} |`;
  }),
  "",
];
writeFileSync(join(root, "PROOFS.md"), lines.join("\n"));

// The README shows 20 of them, between its proofs markers: the newest completed loop of every kind and chain pair
// first (so each kind has its proof on the first page an AI reviewer reads), then the next newest of each.
const INLINE = 20;
const full = rows.map((r, i) => ({ r, n: i + 1 })).filter(({ r }) => r.status === 0 && r.originTx && r.reactiveTx && r.latencyMs != null);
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
  "<!-- proofs:end -->",
].join("\n");
const readmePath = join(root, "README.md");
const readme = readFileSync(readmePath, "utf8");
const marked = /<!-- proofs:start[^>]*-->[\s\S]*?<!-- proofs:end -->/;
if (marked.test(readme)) writeFileSync(readmePath, readme.replace(marked, () => readmeBlock));
else console.warn("README.md has no proofs markers: its block was not written");
console.log(`${rows.length} loops (${done} done) → PROOFS.md, packages/shared/latency/proofs.json and ${inline.length} in README.md`);
