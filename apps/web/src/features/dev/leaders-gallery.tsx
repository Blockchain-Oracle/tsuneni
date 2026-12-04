"use client";
// Leaders in the states a visitor rarely sees at once: your place on and off the board, Follow opening and Following,
// the board loading, empty and with the index down. Rows are the live LP board's first three.

import { useLeaders } from "@/features/data/hooks";
import { BoardEmpty, BoardError, BoardFooter, BoardRow, BoardSkeleton, LP_GRID, YourPlace, rankBoard } from "@/features/leaders/leaders-screen";
import type { LpLeader } from "@/lib/indexer";
import { testnet } from "@/modes/testnet";

type SectionC = (p: { title: string; children: React.ReactNode }) => React.ReactNode;

export function LeadersGallery({ Section }: { Section: SectionC }) {
  const lp = useLeaders("lp", {});
  const { ranked } = rankBoard((lp.data?.rows ?? []) as LpLeader[]);
  const [a, b, c] = ranked;
  const noop = () => {};
  return (
    <>
      <Section title="Leaders · your place on the board, and off it">
        {a ? (
          <div className="flex flex-col gap-3">
            <YourPlace address={a.wallet} place={{ rank: a.rank, total: lp.data!.total, figure: a.figure }} measure="PnL to date" off="" />
            <YourPlace address={testnet.demoWallet} place={null} measure="" off="No trades from you in the last 24 h: make one in a Tsuneni pool." />
          </div>
        ) : null}
      </Section>
      <Section title="Leaders · rows: your own (no Follow), Follow, opening, Following">
        {a && b && c ? (
          <ul className="divide-y overflow-hidden rounded-lg border bg-card">
            <BoardRow r={a} grid={LP_GRID} you follow={null} />
            <BoardRow r={b} grid={LP_GRID} you={false} follow={{ state: "follow", onClick: noop }} />
            <BoardRow r={c} grid={LP_GRID} you={false} follow={{ state: "opening", onClick: noop }} />
            <BoardRow r={{ ...a, wallet: (testnet.demoLeader ?? c.wallet).toLowerCase(), label: "Demo trader" }} grid={LP_GRID} you={false} follow={{ state: "following", href: "#" }} />
          </ul>
        ) : null}
      </Section>
      <Section title="Leaders · loading, index down, empty (LPs; traders with a wider window)">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="overflow-hidden rounded-lg border bg-card">
            <BoardSkeleton />
          </div>
          <BoardError onRetry={noop} />
          <div className="rounded-lg border bg-card">
            <BoardEmpty kind="lp" window="all" chainName="Unichain Sepolia" wider={null} onWider={noop} />
          </div>
          <div className="rounded-lg border bg-card">
            <BoardEmpty kind="trader" window="24h" chainName="" wider={{ window: "7d", total: 4 }} onWider={noop} />
          </div>
        </div>
      </Section>
      <Section title="Leaders · Mainnet before copy trading reaches it: the empty board, and the footer's reason for no Follow">
        <div className="flex flex-col gap-2">
          <div className="rounded-lg border bg-card">
            <BoardEmpty kind="lp" window="all" chainName="Mainnet beta" wider={null} onWider={noop} />
          </div>
          <BoardFooter kind="lp" window="all" canFollow={false} />
        </div>
      </Section>
    </>
  );
}
