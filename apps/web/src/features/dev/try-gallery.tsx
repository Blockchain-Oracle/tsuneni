"use client";
// The /dev gallery's Try section: Connect or Try, the test-funds checklist and Open with rules, each in its states,
// drawn by the same views the app uses. Balances and grants here are set by hand to show each state; the preset's
// plan is computed by the app's own planPreset from the Try pool's live price.

import { FlaskConicalIcon, WalletIcon } from "lucide-react";
import type { Address, Hex } from "viem";
import { parseEther, parseUnits } from "viem";
import { usePoolPrice } from "@/features/data/hooks";
import { ChecklistView } from "@/features/try/funds-checklist";
import { type Balances, type PresetPhase, PresetView, planPreset, presetLine, presetTitle } from "@/features/try/open-preset";
import type { ChainFunds, FundLine } from "@/features/try/use-test-funds";
import { Choice } from "@/features/try/way-in";
import { chainList, testnet } from "@/modes/testnet";
import { TRY_GRANT } from "@/modes/try";

const ADDRESS = "0x9a3E5c7B1f0D2e4A6b8C0d1E2f3A4b5C6d7E8f91" as Address;
const HASH = "0x5d1f2c8a9b3e4f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8" as Hex;

type Have = { eth: bigint | null; weth: bigint | null; usdc: bigint | null; budget: bigint | null };
const FULL: Have = { eth: TRY_GRANT.eth.grant, weth: TRY_GRANT.weth.grant, usdc: TRY_GRANT.usdc.grant, budget: TRY_GRANT.budget.grant };
const NONE: Have = { eth: 0n, weth: 0n, usdc: 0n, budget: 0n };

function funds(i: number, have: Have, status: NonNullable<ChainFunds["grant"]>["status"] | null): ChainFunds {
  const chain = chainList[i]!;
  const pending = status === "queued" || status === "sent";
  const line = (key: FundLine["key"], label: string, symbol: string, decimals: number, logo: string): FundLine => {
    const h = have[key];
    const g = TRY_GRANT[key];
    return { key, label, symbol, decimals, logo, have: h, grant: g.grant, state: h != null && h >= g.below ? "ok" : pending ? "pending" : h == null ? "unknown" : "short" };
  };
  const lines = [
    line("eth", "ETH for gas", "ETH", 18, "/logos/eth.png"),
    line("weth", "WETH", "WETH", 18, "/logos/weth.png"),
    line("usdc", "USDC", "USDC", 6, "/logos/usdc.png"),
    line("budget", "Gas budget", "ETH", 18, "/logos/eth.png"),
  ];
  return { chain, lines, pending, ready: lines.every((l) => l.state === "ok"), grant: status ? { chainId: chain.id, status } : null };
}

function Frame({ title, line, children }: { title: string; line?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <div>
        <h3 className="font-medium">{title}</h3>
        {line && <p className="mt-0.5 text-sm text-ink-2">{line}</p>}
      </div>
      {children}
    </div>
  );
}

const noop = () => {};

export function TryGallery({ Section }: { Section: (p: { title: string; children: React.ReactNode }) => React.ReactNode }) {
  const base = testnet.chains.base;
  const pool = base.tryPools[0]!;
  const slot = usePoolPrice(base.id, pool.id);
  const tick = slot.data?.tick;
  const funded: Balances = { eth: parseEther("0.0005"), weth: parseEther("0.002"), usdc: parseUnits("5", 6), budget: parseEther("0.0002") };
  const empty: Balances = { eth: 0n, weth: 0n, usdc: 0n, budget: 0n };
  const ready = tick != null ? planPreset(base, pool, tick, funded) : null;
  const waiting = tick != null ? planPreset(base, pool, tick, empty) : null;
  const load = { rules: 3, cap: 24 };
  const view = (phase: PresetPhase, plan = ready, testWallet = true, full = false) => (
    <Frame title={presetTitle(phase)} line={presetLine(phase)}>
      <PresetView chain={base} onChain={noop} pool={pool} load={load} plan={plan} full={full} phase={phase} testWallet={testWallet} />
    </Frame>
  );

  return (
    <>
      <Section title="Try · Connect or Try (the first commitment)">
        <div className="grid gap-4 md:grid-cols-2">
          <Frame title="Try it, or use your wallet" line="To add rules to a position of your own, use a wallet on Testnet.">
            <div className="flex flex-col gap-2.5">
              <Choice
                primary
                icon={<FlaskConicalIcon className="size-4" />}
                title="Try with a test wallet"
                tag="Nothing to install"
                body="Made in this browser and funded with test ETH, WETH and USDC on Base Sepolia and Unichain Sepolia."
                onClick={noop}
              />
              <Choice icon={<WalletIcon className="size-4" />} title="Connect your wallet" body="MetaMask, Rabby, Coinbase Wallet or any browser wallet." onClick={noop} />
            </div>
          </Frame>
          <Frame title="Try it, or use your wallet" line="Everything here runs on Testnet, with test funds.">
            <div className="flex flex-col gap-2.5">
              <Choice primary icon={<FlaskConicalIcon className="size-4" />} title="Use my test wallet" tag="0x9a3E…8f91" body="The one this browser already holds, with its positions and rules." onClick={noop} />
              <Choice icon={<WalletIcon className="size-4" />} title="Connect your wallet" body="MetaMask, Rabby, Coinbase Wallet or any browser wallet." onClick={noop} />
            </div>
          </Frame>
        </div>
      </Section>

      <Section title="Try · test funds: funding, funded, one chain failed, limits, your own wallet, route down">
        <div className="grid gap-4 lg:grid-cols-2">
          <Frame title="Funding">
            <ChecklistView address={ADDRESS} testWallet chains={[funds(0, NONE, "sent"), funds(1, NONE, "queued")]} loaded done={false} pending secs={8} failure={null} onRequest={noop} />
          </Frame>
          <Frame title="Funded">
            <ChecklistView address={ADDRESS} testWallet chains={[funds(0, FULL, "done"), funds(1, FULL, "done")]} loaded done pending={false} secs={null} failure={null} onRequest={noop} />
          </Frame>
          <Frame title="One chain failed">
            <ChecklistView address={ADDRESS} testWallet chains={[funds(0, FULL, "done"), funds(1, NONE, "failed")]} loaded done={false} pending={false} secs={null} failure={null} onRequest={noop} />
          </Frame>
          <Frame title="Today's limit (test wallet)">
            <ChecklistView
              address={ADDRESS}
              testWallet
              chains={[funds(0, { ...FULL, weth: 0n }, "limit"), funds(1, FULL, "funded")]}
              loaded
              done={false}
              pending={false}
              secs={null}
              failure={null}
              onRequest={noop}
            />
          </Frame>
          <Frame title="Your own wallet">
            <ChecklistView
              address={ADDRESS}
              testWallet={false}
              chains={[funds(0, { ...NONE, eth: parseEther("0.01") }, null), funds(1, NONE, null)]}
              loaded
              done={false}
              pending={false}
              secs={null}
              failure={null}
              onRequest={noop}
            />
          </Frame>
          <Frame title="Route down, reserve refilling, new wallets used up">
            <div className="flex flex-col gap-6">
              <ChecklistView address={ADDRESS} testWallet chains={[funds(0, NONE, null), funds(1, NONE, null)]} loaded done={false} pending={false} secs={null} failure="faucet-down" onRequest={noop} />
              <ChecklistView address={ADDRESS} testWallet chains={[funds(0, NONE, "empty"), funds(1, NONE, "empty")]} loaded done={false} pending={false} secs={null} failure={null} onRequest={noop} />
              <ChecklistView address={ADDRESS} testWallet chains={[funds(0, NONE, null), funds(1, NONE, null)]} loaded done={false} pending={false} secs={null} failure="try-ip-limit" onRequest={noop} />
            </div>
          </Frame>
        </div>
      </Section>

      <Section title="Try · Open with rules: ready, waiting for funds, signing, failed, opened, pools full, loading">
        <div className="grid gap-4 lg:grid-cols-2">
          {view({ at: "idle" })}
          {view({ at: "idle" }, waiting)}
          {view({ at: "running", step: "sign-tokens", done: ["approve-token", "allow-positions"] }, ready, false)}
          {view({ at: "error", text: "The price moved while you were signing. Nothing was opened; try again." })}
          {view({ at: "done", hash: HASH, tokenId: 34_901n })}
          {view({ at: "idle" }, ready, true, true)}
          {view({ at: "idle" }, null)}
        </div>
      </Section>
    </>
  );
}

function PlainSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t pt-6">
      <h2 className="label-micro">{title}</h2>
      {children}
    </section>
  );
}

export function TryPage() {
  return (
    <div className="flex flex-col gap-10">
      <TryGallery Section={PlainSection} />
    </div>
  );
}
