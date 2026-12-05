// Each card's answer as plain lines: what the model reads, and all that text-only clients (Claude Code, Codex, Gemini
// CLI) show. Same facts as the card, every link absolute.
import { price as fmtPrice, quoteValue } from "@/lib/format";
import type { LeadersData, ActionV, ActivityData, CopyV, CopyingData, Hash, LeaderData, LoopData, PositionData, PositionV, PositionsData, RuleData, RulesData, WhyData } from "./views";

const secs = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
const hashLine = (h: Hash | null) => (h ? `${h.label} on ${h.chain}: ${h.url}` : null);

function positionLines(p: PositionV): string[] {
  const range = p.low != null && p.high != null ? `${fmtPrice(p.low)}–${fmtPrice(p.high)} ${p.quoteSymbol}` : "range unknown";
  const value = p.value != null ? `, worth ${quoteValue(p.value)} ${p.quoteSymbol}${p.fees ? ` (+${quoteValue(p.fees)} in fees)` : ""}` : "";
  const out = [
    `#${p.tokenId} · ${p.pair} ${p.feeTier} on ${p.chainName}: ${p.closed ? "closed" : p.inRange ? "in range" : "OUT OF RANGE"}, price ${p.price != null ? fmtPrice(p.price) : "?"} in ${range}${value}. ${p.url}`,
  ];
  if (!p.rules.length) out.push("  No rules: nothing acts on it.");
  for (const r of p.rules) out.push(`  - ${r.name} (${r.state}): ${r.words}${r.next ? `; next trigger ${r.next}` : ""}${r.needsYou ? `. Needs you: ${r.needsYou}` : ""}`);
  return out;
}

function actionLines(a: ActionV): string[] {
  const head = `${a.title} · ${a.detail}${a.latencyMs != null ? ` · ${secs(a.latencyMs)} from the swap to the callback` : ""}`;
  return [head, ...[a.swap, a.reaction, a.callback].map(hashLine).filter((x): x is string => !!x).map((l) => `  ${l}`), `  Proof in Tsuneni: ${a.proofUrl}`];
}

export function positionsText(d: PositionsData): string {
  const who = d.demo ? `Tsuneni's demo wallet ${d.address} (not yours: pass your address to see your own)` : d.address;
  const sm = d.summary;
  const lines = [
    `${d.frame.modeName} · ${who}: ${sm.open ? `${sm.open} open position${sm.open === 1 ? "" : "s"} worth ${quoteValue(sm.value)} ${sm.quote}, ${sm.outOfRange} out of range${sm.unwatched ? ` (${sm.unwatched} with no rule watching)` : ""}, ${sm.watching} rule${sm.watching === 1 ? "" : "s"} watching` : "no open positions"}.`,
  ];
  for (const p of d.positions) lines.push(...positionLines(p));
  if (d.more) lines.push(`…and ${d.more} more in the app: ${d.accountUrl}`);
  if (d.partial) lines.push(`Partial: ${d.partial}`);
  if (!d.positions.length) lines.push(`Open one with rules, no wallet needed, in Try on Testnet: ${d.tryUrl}`);
  return lines.join("\n");
}

export function positionText(d: PositionData): string {
  const lines = [`${d.frame.modeName}`, ...positionLines(d.position)];
  if (d.from) lines.push(`#${d.from} was re-ranged by its rule into #${d.position.tokenId}; this is the position now.`);
  if (d.partial) lines.push(d.partial);
  if (!d.position.approved && d.position.rules.length) lines.push("Tsuneni isn't allowed on this position, so its rules skip until the owner allows it again.");
  lines.push(d.actions.length ? "Latest actions (swap → Reactive → callback):" : "No actions yet.");
  for (const a of d.actions) lines.push(...actionLines(a));
  lines.push(`Add a rule in the app: ${d.addRuleUrl}`);
  return lines.join("\n");
}

export function loopText(d: LoopData): string {
  const st: Record<LoopData["state"], string> = {
    ready: "ready: press Run it now on the card (or on the landing page)",
    busy: "a press is on its way now",
    cooldown: "cooling down between presses",
    capped: "today's presses are used; it opens again tomorrow (UTC)",
    "low-fuel": "paused: the Watcher keeps its fuel for everyone's rules",
    off: "off on this deployment",
  };
  const lines = [
    `The live loop on ${d.frame.modeName}: one press moves a Base Sepolia pool's price out of a demo position's range; Reactive's Watcher sees the swap and calls back the Executor, which re-ranges the position. No bot and no server in between.`,
    `Now: ${st[d.state]} (${d.usedToday} of ${d.cap} today).`,
  ];
  if (d.median) lines.push(`Measured swap → callback on Base Sepolia: median ${secs(d.median.ms)}, p90 ${secs(d.median.p90)}, over ${d.median.samples} loops.`);
  if (d.last) {
    lines.push(`Latest press: ${d.last.status}${d.last.latencyMs != null ? `, ${secs(d.last.latencyMs)} from the swap to the callback` : ""}.`);
    for (const h of [d.last.swap, d.last.reaction, d.last.callback]) if (h) lines.push(`  ${hashLine(h)}`);
  }
  lines.push(`Watch it in the demo wallet: ${d.positionUrl}`);
  return lines.join("\n");
}

export function ruleText(d: RuleData): string {
  const p = d.position;
  const lines = [`${d.draft.name} for #${p.tokenId} (${p.pair} on ${p.chainName}, price ${p.price != null ? fmtPrice(p.price) : "?"} ${p.quoteSymbol}): ${d.draft.words}.`];
  for (const [k, l] of Object.entries(d.draft.levels)) if (l) lines.push(`${k === "risesTo" ? "Rises to" : k === "stopAt" ? "Stop-loss" : "Falls to"}: fires at ${fmtPrice(l.fires)} ${p.quoteSymbol} (${l.pct > 0 ? "+" : "−"}${Math.abs(l.pct).toFixed(1)}% from now), the nearest level the pool can trigger on.`);
  if (d.draft.problems.length) lines.push(`Can't be saved as is: ${d.draft.problems.map((x) => x.text).join("; ")}.`);
  lines.push(`Open it in Tsuneni, filled in, to review and sign with your wallet: ${d.openUrl}`);
  if (d.blocked) lines.push(`No transactions: ${d.blocked}`);
  if (d.steps?.length) {
    lines.push(`Unsigned steps for ${d.owner}, in order (send each from that wallet, keep the gas limit):`);
    d.steps.forEach((s, i) => lines.push(`${i + 1}. ${s.title}: ${s.why}`, `   ${JSON.stringify(s.tx)}`));
    // the approval comes alone: the save can only be checked against the contract once the approval is on-chain
    if (d.steps[0]!.title.startsWith("Allow")) lines.push("Once it's confirmed, ask again for the save step: it can only be checked against the contract after the approval.");
  }
  lines.push("Nothing moves until the owner's wallet signs. Never share a seed phrase or private key.");
  return lines.join("\n");
}

export function whyText(d: WhyData): string {
  const lines = [
    "Why a stop-loss needs Reactive Omni: the rule runs on-chain, about a second after the swap, with no bot or backend.",
  ];
  if (d.median) lines.push(`Measured on ${d.frame.modeName}: swap → Reactive → callback, median ${secs(d.median.ms)}, p90 ${secs(d.median.p90)} over ${d.median.samples} loops.`);
  if (d.bot) lines.push(`A polling bot (every ${secs(d.bot.pollMs)}) ${d.frame.mode === "testnet" ? "on the same swaps" : "beside Reactive on Testnet (Base Sepolia), the same contracts"}: median ${secs(d.bot.medianMs)}, p90 ${secs(d.bot.p90Ms)} over ${d.bot.samples}.`);
  if (d.replay) {
    lines.push(`What a wait costs, from ${d.replay.days} days of ETH's 1-second prices (fast drops, how much lower a stop sells per wait; p90 / p99 in basis points):`);
    for (const r of d.replay.rows) lines.push(`  ${r.label}: ${r.p90Bp} / ${r.p99Bp} bp`);
  }
  lines.push(`Live numbers: ${d.url}`);
  return lines.join("\n");
}

export function rulesText(d: RulesData): string {
  if (!d.rules.length) return `${d.frame.modeName} · ${d.address}: no rules. Add one in Tsuneni: ${d.accountUrl}`;
  const lines = [`${d.frame.modeName} · ${d.address}: ${d.rules.length} rule${d.rules.length === 1 ? "" : "s"}.`];
  for (const r of d.rules) lines.push(`- ${r.name} (${r.state})${r.tokenId ? ` on #${r.tokenId}` : ""} · ${r.chainName}: ${r.words}${r.next ? `; next trigger ${r.next}` : ""}${r.needsYou ? `. Needs you: ${r.needsYou}` : ""}`);
  return lines.join("\n");
}

export function activityText(d: ActivityData): string {
  if (!d.actions.length) return `${d.frame.modeName} · ${d.address}: no actions yet.`;
  const lines = [`${d.frame.modeName} · ${d.address}: ${d.total} action${d.total === 1 ? "" : "s"}${d.median != null ? `, median ${secs(d.median)} from the swap to the callback` : ""}. Latest:`];
  for (const a of d.actions.slice(0, 10)) lines.push(...actionLines(a));
  return lines.join("\n");
}

const copyLine = (c: CopyV) =>
  `- ${c.title} · ${c.chainName}: ${c.leaderDid}${c.moved ? `; ${c.moved}` : ""}${c.why ? `; ${c.state}: ${c.why}` : ""}${c.latencyMs != null ? ` · ${secs(c.latencyMs)} from their transaction to the copy` : ""}` +
  `${c.links.leader ? `\n  theirs ${c.links.leader}` : ""}${c.links.reactive ? `\n  reactive ${c.links.reactive}` : ""}${c.links.copy ? `\n  copy ${c.links.copy}` : ""}\n  proof ${c.proofUrl}`;

export function copyingText(d: CopyingData): string {
  const lines = [
    `${d.frame.modeName} · ${d.address} copies ${d.copying.length ? `${d.copying.length} wallet${d.copying.length === 1 ? "" : "s"}` : "nobody yet"}${d.copiedBy ? `; ${d.copiedBy} wallet${d.copiedBy === 1 ? "" : "s"} copy it` : ""}.`,
  ];
  for (const f of d.copying) lines.push(`- ${f.leader}: ${f.what} (${f.state}) · ${f.copiesToday} today, ${f.done} copied, ${f.skipped} skipped in all · ${f.leaderUrl}`);
  if (d.copies.length) {
    lines.push("Latest copies:");
    for (const c of d.copies) lines.push(copyLine(c));
  }
  lines.push(`Pause, edit or stop each copy in Tsuneni: ${d.accountUrl}`);
  return lines.join("\n");
}

export function leaderText(d: LeaderData): string {
  const n = d.copiers.positions + d.copiers.swaps;
  const lines = [
    `${d.frame.modeName} · ${d.demo ? "Tsuneni's demo trader " : ""}${d.address}: ${n ? `${n} copier${n === 1 ? "" : "s"} (${d.copiers.swaps} copy its trades, ${d.copiers.positions} its liquidity)` : "no copiers yet"}${d.watchedOn.length ? `; the Copier on Reactive watches it on ${d.watchedOn.join(" and ")}` : ""}.`,
  ];
  if (d.events.length) {
    lines.push("Lately:");
    for (const e of d.events) {
      const out = Object.entries(e.copies).map(([k, v]) => `${v} ${k}`).join(", ");
      lines.push(`- ${e.kind} on ${e.chainName}${out ? ` · copies: ${out}` : ""} · ${e.txUrl}`);
    }
  }
  lines.push(`To copy it: ${d.copyUrl} opens Copy in Tsuneni (their trades or their liquidity, how much to put in and the most each copy uses; the copier signs there with their own wallet, and copies then run on-chain about a second after its transactions).`);
  if (d.demo) lines.push(`On Testnet, a copier can press Make it trade on the demo trader's page to make it swap, and watch their copy land.`);
  return lines.join("\n");
}

/** " (Demo wallet, your wallet)": a row's name and whether it is the wallet asked about, in one bracket. */
const tag = (label: string | null, mine: boolean) => {
  const t = [label, mine ? "your wallet" : null].filter(Boolean);
  return t.length ? ` (${t.join(", ")})` : "";
};
export function leadersText(d: LeadersData): string {
  const what = d.kind === "lp" ? "Top LPs" : `Top traders, ${({ "24h": "last 24 hours", "7d": "last 7 days", "30d": "last 30 days", all: "all time" } as const)[d.window ?? "7d"]}`;
  const lines = [`${d.frame.modeName} · ${what}${d.chainName ? ` on ${d.chainName}` : ""} (${d.total} on the board).`, d.scoring];
  if (!d.rows.length) lines.push(d.kind === "lp" ? "No LP positions in Tsuneni's pools yet." : "No trades in Tsuneni's pools in this window.");
  for (const r of d.rows) lines.push(`${r.rank}. ${r.wallet}${tag(r.label, d.me?.wallet === r.wallet)}: ${r.words}${r.copiers ? ` · ${r.copiers} copier${r.copiers === 1 ? "" : "s"}` : ""} · ${r.accountUrl}`);
  if (d.me && !d.rows.some((r) => r.wallet === d.me?.wallet)) lines.push(`Your wallet: #${d.me.rank}, ${d.me.words} · ${d.me.accountUrl}`);
  lines.push(`To copy one: its link opens Copy (${d.rows[0]?.copyUrl ?? `${d.frame.app}/portfolio/<wallet>?copy=1`}); the copier picks their trades or their liquidity, how much to put in and the most each copy uses, and signs there with their own wallet.`);
  return lines.join("\n");
}
