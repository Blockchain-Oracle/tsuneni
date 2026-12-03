"use client";
// The /dev gallery's Try section: Connect or Try, the test-funds checklist and Open with rules, each in its states,
// drawn by the same views the app uses. Balances and grants here are set by hand to show each state; the preset's
// plan is computed by the app's own planPreset from the Try pool's live price.

import { FlaskConicalIcon, WalletIcon } from "lucide-react";
import type { Address, Hex } from "viem";
import { parseEther, parseUnits } from "viem";
import { usePoolPrice } from "@/features/data/hooks";
import { ChecklistView } from "@/features/try/funds-checklist";
import { type Balances, type PresetFunds, type PresetPhase, PresetAction, PresetView, planPreset, presetTitle } from "@/features/try/open-preset";
import { type Acted, type MovePhase, MoveAction, MoveView, moveLine, moveTargets, moveTitle } from "@/features/position/move-price";
import { frameFor } from "@/lib/price";
import type { RuleRow } from "@/lib/indexer";
import { TRIGGER, ACTION, STATUS } from "@/lib/rules";
import { ArrowRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChainFunds, FundLine } from "@/features/try/use-test-funds";
import type { ConditionId } from "@/capabilities/conditions";
import { Choice, FundedWith } from "@/features/try/way-in";
import { AccountMenuView } from "@/components/shell/account-menu";
import { StartOverSteps } from "@/features/settings/test-wallet-section";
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

function Frame({ title, line, footer, children }: { title: string; line?: string; footer?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4 overflow-hidden rounded-xl border bg-card p-5">
      <div>
        <h3 className="font-medium">{title}</h3>
        {line && <p className="mt-0.5 text-sm text-ink-2">{line}</p>}
      </div>
      {children}
      {footer && <div className="-mx-5 mt-auto -mb-5 flex flex-col-reverse gap-2 border-t bg-muted/50 p-4 sm:flex-row sm:justify-end">{footer}</div>}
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
  const view = (phase: PresetPhase, plan = ready, testWallet = true, full = false, funds?: PresetFunds) => (
    <Frame
      title={presetTitle(phase)}
      footer={<PresetAction phase={phase} chain={base} ready={!!plan && !plan.blocked && !full} testWallet={testWallet} onRun={noop} onClose={noop} />}
    >
      <PresetView chain={base} onChain={noop} pool={pool} load={load} plan={plan} full={full} phase={phase} testWallet={testWallet} funds={funds} />
    </Frame>
  );
  const getFunds: PresetFunds = { pending: false, secs: null, onRequest: noop, other: null, failure: null };

  // Move the price: a Keep rule on this pool's current range, mirrored (watching) or still reaching the Watcher
  const frame = frameFor(base, pool.key.currency0, pool.key.currency1);
  const keep = (status: "watching" | "mirroring"): RuleRow =>
    ({
      id: "g-keep",
      chainId: base.id,
      executor: base.executor,
      build: 4,
      ruleId: "1",
      owner: ADDRESS,
      version: 1,
      status: STATUS.ACTIVE,
      trigger: TRIGGER.OUT_OF_RANGE,
      action: ACTION.RERANGE,
      lower: tick != null ? Math.floor((tick - 490) / 20) * 20 : 0,
      upper: tick != null ? Math.ceil((tick + 490) / 20) * 20 : 0,
      buffer: 0,
      mirroredVersion: status === "watching" ? 1 : null,
    }) as unknown as RuleRow;
  const actedKeep: NonNullable<Acted> = { id: "x", latencyMs: "1210", precision: "ms", legs: [true, true, true], title: "Re-ranged", glyph: "keep", ruleName: "Keep in range" };
  const moveView = (
    phase: MovePhase,
    opts: { blocked?: Parameters<typeof MoveView>[0]["blocked"]; acted?: Acted; waitedS?: number; rule?: RuleRow; testWallet?: boolean; checking?: boolean; noRules?: boolean; resend?: boolean } = {},
  ) => {
    if (!frame || tick == null) return <Frame title="Move the price">…</Frame>;
    const targets = opts.noRules ? [] : moveTargets([opts.rule ?? keep("watching")], frame, tick);
    return (
      <Frame
        title={moveTitle(phase, opts.acted ?? null)}
        line={moveLine(phase)}
        footer={
          <MoveAction
            phase={phase}
            ready={!opts.blocked && !opts.noRules}
            checking={!!opts.checking}
            testWallet={!!opts.testWallet}
            proofHref={opts.acted ? "#proof" : null}
            onMove={noop}
            onClose={noop}
            onAddRule={opts.noRules ? noop : null}
          />
        }
      >
        <MoveView
          chain={base}
          frame={frame}
          tick={tick}
          targets={targets}
          target={targets[0] ?? null}
          onPick={noop}
          phase={phase}
          blocked={opts.blocked ?? null}
          waitedS={opts.waitedS ?? 0}
          acted={opts.acted ?? null}
          resend={opts.resend ? { onResend: noop, busy: false } : null}
          tryHref="#preset"
        />
      </Frame>
    );
  };

  const choices = (o: { existing?: boolean; busy?: boolean; error?: string }) => (
    <div className="flex flex-col gap-2.5">
      <Choice
        primary
        icon={<FlaskConicalIcon className="size-4" />}
        title={o.existing ? "Use my test wallet" : "Try with a test wallet"}
        tag={o.existing ? "0x9a3E…8f91" : "Nothing to install"}
        body={o.existing ? "With its positions and rules." : <FundedWith />}
        onClick={noop}
        busy={o.busy}
      />
      <Choice icon={<WalletIcon className="size-4" />} title="Connect your wallet" body="MetaMask, Rabby, Coinbase Wallet or any browser wallet." onClick={noop} />
      {o.error && <p className="text-sm text-down">{o.error}</p>}
      <p className="text-xs text-ink-3">Testnet only. Export its key from Settings to use it in another browser.</p>
    </div>
  );
  const check = (title: string, chains: ChainFunds[], o: Partial<{ testWallet: boolean; loaded: boolean; done: boolean; pending: boolean; secs: number | null; failure: ConditionId | null }> = {}) => (
    <Frame title={title}>
      <ChecklistView
        address={ADDRESS}
        testWallet={o.testWallet ?? true}
        chains={chains}
        loaded={o.loaded ?? true}
        done={o.done ?? false}
        pending={o.pending ?? false}
        secs={o.secs ?? null}
        failure={o.failure ?? null}
        onRequest={noop}
      />
    </Frame>
  );

  return (
    <>
      <Section title="Account menu · your own wallet in use, with this browser's test wallet beside it · Settings → Start over, a chain failed">
        <div className="grid gap-4 md:grid-cols-2">
          <Frame title="Account menu · both wallets">
            <div className="flex min-h-80 justify-end">
              <AccountMenuView address="0x4f07a2C3d1E5b6F7a8B9c0D1e2F3a4B5c6D7e8F9" test={false} otherTest={ADDRESS} onCopy={noop} onUseOwn={noop} onUseTest={noop} onDisconnect={noop} open />
            </div>
          </Frame>
          <Frame
            title="Start over with a new test wallet"
            line="This wallet’s rules stop and its gas budget comes back to it."
            footer={
              <>
                <Button variant="outline">Cancel</Button>
                <Button variant="destructive">Try again</Button>
              </>
            }
          >
            <StartOverSteps
              legs={[
                { chainId: testnet.chains.base.id, name: testnet.chains.base.name, state: "done" },
                { chainId: testnet.chains.unichain.id, name: testnet.chains.unichain.name, state: "failed" },
              ]}
            />
            <p className="text-sm text-down">Base Sepolia: rules stopped, budget back in the wallet · Unichain Sepolia unchanged: the transaction failed. Try again.</p>
          </Frame>
        </div>
      </Section>

      <Section title="Try · Connect or Try: first visit, returning, making the wallet, storage blocked">
        <div className="grid gap-4 md:grid-cols-2">
          <Frame title="Try it, or use your wallet" line="To add rules to a position of your own, use a wallet on Testnet.">
            {choices({})}
          </Frame>
          <Frame title="Try it, or use your wallet" line="Everything here runs on Testnet, with test funds.">
            {choices({ existing: true })}
          </Frame>
          <Frame title="Try it, or use your wallet" line="Everything here runs on Testnet, with test funds.">
            {choices({ busy: true })}
          </Frame>
          <Frame title="Try it, or use your wallet" line="Everything here runs on Testnet, with test funds.">
            {choices({ error: "This browser won't keep a test wallet (its storage is blocked). Connect your wallet instead." })}
          </Frame>
          <Frame
            title="Your test wallet"
            line="0x9a3E…8f91 lives only in this browser. Our faucet only sends test funds; it never acts on your rules."
            footer={
              <Button>
                Open a position with rules <ArrowRightIcon data-icon="inline-end" />
              </Button>
            }
          >
            <ChecklistView address={ADDRESS} testWallet chains={[funds(0, NONE, "sent"), funds(1, NONE, "queued")]} loaded done={false} pending secs={8} failure={null} onRequest={noop} />
          </Frame>
        </div>
      </Section>

      <Section title="Try · test funds: every state">
        <div className="grid gap-4 lg:grid-cols-2">
          {check("Reading balances", [funds(0, { eth: null, weth: null, usdc: null, budget: null }, null), funds(1, { eth: null, weth: null, usdc: null, budget: null }, null)], { loaded: false })}
          {check("Funding", [funds(0, NONE, "sent"), funds(1, NONE, "queued")], { pending: true, secs: 8 })}
          {check("Funded", [funds(0, FULL, "done"), funds(1, FULL, "done")], { done: true })}
          {check("One chain failed", [funds(0, FULL, "done"), funds(1, NONE, "failed")])}
          {check("Today's limit · test wallet", [funds(0, { ...FULL, weth: 0n }, "limit"), funds(1, FULL, "funded")])}
          {check("Your own wallet", [funds(0, { ...NONE, eth: parseEther("0.01") }, null), funds(1, NONE, null)], { testWallet: false })}
          {check("Today's limit · your own wallet", [funds(0, { ...NONE, eth: parseEther("0.01") }, "limit"), funds(1, NONE, "limit")], { testWallet: false })}
          {check("Couldn't confirm you're a person", [funds(0, NONE, null), funds(1, NONE, null)], { failure: "funding-check-failed" })}
          {check("Faucet down", [funds(0, NONE, null), funds(1, NONE, null)], { failure: "faucet-down" })}
          {check("Reserve refilling", [funds(0, NONE, "empty"), funds(1, NONE, "empty")])}
          {check("New test wallets used up", [funds(0, NONE, null), funds(1, NONE, null)], { failure: "try-ip-limit" })}
        </div>
      </Section>

      <Section title="Try · Open with rules: every state, with its action">
        <div className="grid gap-4 lg:grid-cols-2">
          {view({ at: "idle" })}
          {view({ at: "idle" }, waiting, true, false, getFunds)}
          {view({ at: "idle" }, waiting, true, false, { ...getFunds, pending: true, secs: 6 })}
          {view({ at: "idle" }, waiting, false, false, { ...getFunds, other: testnet.chains.unichain })}
          {view({ at: "running", step: "sign-tokens", done: ["approve-token", "allow-positions"] }, ready, false)}
          {view({ at: "running", step: "open", done: ["approve-token", "allow-positions", "sign-tokens"] }, ready, true)}
          {view({ at: "error", text: "The price moved while you were signing. Nothing was opened; try again.", done: ["approve-token", "allow-positions", "sign-tokens"], failed: "open" })}
          {view({ at: "done", hash: HASH, tokenId: 34_901n })}
          {view({ at: "idle" }, ready, true, true)}
          {view({ at: "idle" }, null)}
        </div>
      </Section>

      <Section title="Move the price: pick, checking, no trigger, refilling, watcher paused, too far, not our pool">
        <div className="grid gap-4 lg:grid-cols-2">
          {moveView({ at: "pick" })}
          {moveView({ at: "pick" }, { checking: true })}
          {moveView({ at: "pick" }, { noRules: true })}
          {moveView({ at: "pick" }, { blocked: "price-mover-refilling" })}
          {moveView({ at: "pick" }, { blocked: "watcher-unhealthy" })}
          {moveView({ at: "pick" }, { blocked: "move-too-far" })}
          {moveView({ at: "pick" }, { blocked: "move-pool-not-ours" })}
        </div>
      </Section>

      <Section title="Move the price: waiting for the Watcher (then Resend), signing, watching, slow, acted, measured, failed">
        <div className="grid gap-4 lg:grid-cols-2">
          {moveView({ at: "pick" }, { blocked: "rule-mirroring", rule: keep("mirroring") })}
          {moveView({ at: "pick" }, { blocked: "rule-mirroring", rule: keep("mirroring"), resend: true })}
          {moveView({ at: "sending" }, { testWallet: true })}
          {moveView({ at: "watching", hash: HASH, landedAt: 0, reached: 0 }, { waitedS: 1.4 })}
          {moveView({ at: "watching", hash: HASH, landedAt: 0, reached: 0 }, { waitedS: 75 })}
          {moveView({ at: "watching", hash: HASH, landedAt: 0, reached: 0 }, { waitedS: 1.9, acted: { ...actedKeep, latencyMs: null, legs: [true, false, true] } })}
          {moveView({ at: "watching", hash: HASH, landedAt: 0, reached: 0 }, { acted: actedKeep })}
          {moveView({ at: "error", text: "You declined in your wallet. The price didn't move." })}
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
