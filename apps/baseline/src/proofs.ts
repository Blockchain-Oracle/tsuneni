// Every Reactive loop on record, written out for the README: PROOFS.md at the repo root (a table with each loop's three
// transactions, linked to the explorers) and packages/shared/latency/proofs.json (the same rows). The rows come from
// the indexer's /proofs, which reads them from the chains; nothing here is typed by hand.
//
//   node src/proofs.ts            (INDEXER=… to read another indexer)
import { writeFileSync } from "node:fs";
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
const base = rows.filter((r) => r.status === 0 && r.chainId === 84532 && r.originChainId === 84532 && r.latencyMs != null).map((r) => Number(r.latencyMs));

const lines = [
  "# Every Reactive loop on Testnet",
  "",
  `Generated ${new Date().toISOString().replace("T", " ").slice(0, 16)} UTC from the indexer's [\`/proofs\`](${INDEXER}/proofs), which reads each loop from the chains: the swap or save that set it off (origin), the Watcher's reaction on Reactive Lasna, and the Executor's callback. Latency is the callback's block time minus the origin's: milliseconds on Base Sepolia, whole seconds when an end is on Unichain Sepolia. Regenerate with \`cd apps/baseline && node src/proofs.ts\`.`,
  "",
  `**${rows.length} loops**, ${done} done${rows.length - done ? `, ${rows.length - done} skipped or failed (shown too)` : ""}. Base Sepolia → Base Sepolia: median **${fmtMs(pct(base, 50), "ms")}**, p90 ${fmtMs(pct(base, 90), "ms")} over ${base.length} loops.`,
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
console.log(`${rows.length} loops (${done} done) → PROOFS.md and packages/shared/latency/proofs.json`);
