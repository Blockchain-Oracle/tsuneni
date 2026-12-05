"use client";
// The /dev gallery: every component in every state, on live Testnet data where a component needs data. Linked from the
// docs' contributing page; not in the app's navigation.
import { useEffect, useState } from "react";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { LiveDot, StatusChip } from "@/components/marks/status-chip";
import { Stopwatch } from "@/components/marks/stopwatch";
import { TokenPair } from "@/components/marks/token-pair";
import { WatchLine } from "@/components/marks/watch-line";
import { Seal } from "@/components/brand/seal";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { Loader2Icon } from "lucide-react";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Timeline } from "@/components/ui/cubby-ui/timeline";
import { Stepper, StepperIndicator, StepperItem, StepperSeparator, StepperTitle, StepperTrigger } from "@/components/ui/stepper";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useAccountIndex, useLivePosition, usePositionIndex, usePrices, valued } from "@/features/data/hooks";
import { SavedView, SignStep } from "@/features/position/add-rule/sign-step";
import { PriceChart } from "@/features/position/price-chart";
import { Leg } from "@/features/proof/proof-sheet";
import { priceAt } from "@/lib/price";
import { describe } from "@/lib/rules";
import type { Hex } from "viem";
import { PositionRowSkeleton } from "@/features/home/position-row";
import { AddRuleDialog } from "@/features/position/add-rule/add-rule-dialog";
import type { GlyphKind } from "@/lib/rules";
import { ruleName } from "@/lib/rules";
import { IS_TESTNET, testnet } from "@/modes/testnet";
import { TryGallery } from "@/features/dev/try-gallery";
import { LeadersGallery } from "@/features/dev/leaders-gallery";
import { LiveLoopGallery } from "@/features/dev/live-loop-gallery";
import { DesignGallery } from "@/features/dev/design-gallery";
import { ShellGallery } from "@/features/dev/shell-gallery";
import { TicketGallery } from "@/features/dev/ticket-gallery";
import { AgentGallery } from "@/features/dev/agent-gallery";
import { HedgeGallery } from "@/features/dev/hedge-gallery";

const KINDS: GlyphKind[] = ["keep", "exit-falls", "exit-rises", "either", "trailing", "fees", "order", "order-rises", "move", "rebalance", "price-trigger", "hedge"];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-surface3 pt-6">
      <h2 className="text-sm text-neutral2">{title}</h2>
      {children}
    </section>
  );
}

export function Gallery() {
  const [open, setOpen] = useState(false);
  // the three toast kinds, pinned on screen for a capture with ?toasts=1 (ids keep a second mount from doubling them)
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("toasts")) return;
    toast.success("Rule saved · waiting for the Watcher", { id: "g-ok", duration: Infinity });
    toast.error("The transaction failed. Nothing moved; try again.", { id: "g-err", duration: Infinity });
    toast.loading("Confirming on Base Sepolia…", { id: "g-wait", duration: Infinity });
  }, []);
  const live = useLivePosition(testnet.chains.base.id, "34582");
  const v = live.data ? valued(live.data) : null;
  const base = testnet.chains.base;
  // the rule saved from the modal on #34582: its real words and transaction drive the Sign and Saved states below
  const idx = usePositionIndex(base.id, "34582");
  const saved = idx.data?.rules.find((r) => r.executor.toLowerCase() === base.executor.toLowerCase() && r.tokenId === "34582");
  const prices = usePrices(base.id, live.data?.poolId);
  const points = v?.frame && prices.data ? prices.data.map((p) => ({ time: Number(p.time), price: priceAt(v.frame!, p.tick) })) : [];
  const words = saved ? describe(saved, v?.frame) : "…";
  const tx = (saved?.savedTx ?? "0x") as Hex;
  // a real loop's first leg, shown as it looks while its other two legs are still landing
  const demo = useAccountIndex(testnet.demoWallet);
  const loop = demo.data?.actions.find((a) => a.kind === "reactive" && a.proof?.originTx && a.chainId === base.id)?.proof;
  const sign = { words, chainName: base.name, chainId: base.id, tokenId: "34582", owner: testnet.demoWallet, ownerIsDemo: true, value: 0n } as const;
  return (
    <div className="flex flex-col gap-10">
      <div className="flex items-center gap-3">
        <Seal size={32} />
        <div>
          <h1 className="text-2xl font-semibold">Components</h1>
          <p className="text-sm text-ink-3">Every piece of the look in its states</p>
        </div>
      </div>

      <DesignGallery />

      <ShellGallery />

      <TicketGallery />

      <AgentGallery />

      <Section title="Rule glyphs">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {KINDS.map((k) => (
            <div key={k} className="flex min-w-0 items-center gap-2 rounded-md border bg-card p-3 text-sm">
              <span className="flex size-8 items-center justify-center rounded-md bg-signal-soft">
                <RuleGlyph kind={k} />
              </span>
              {ruleName[k]}
              <span className="ml-auto truncate text-xs text-neutral3">{k}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Watch line · row (top) and full (bottom) · in range, below, above, two exits">
        <div className="grid gap-6 md:grid-cols-2">
          {[
            { t: "in range, no rules", p: 3120, n: [] },
            { t: "below the range", p: 2700, n: [] },
            { t: "above the range", p: 3480, n: [] },
            { t: "two exits", p: 3120, n: [{ price: 2750, kind: "exit-falls" as const }, { price: 3500, kind: "exit-rises" as const }] },
          ].map((x) => (
            <div key={x.t} className="flex flex-col gap-4 rounded-lg border bg-card p-4">
              <span className="text-xs text-ink-3">{x.t}</span>
              <WatchLine low={2850} high={3350} price={x.p} notches={x.n} size="row" />
              <div className="pt-6 pb-3">
                <WatchLine low={2850} high={3350} price={x.p} notches={x.n} size="full" />
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Loop stopwatch">
        <div className="flex flex-wrap gap-10">
          <Stopwatch ms={820} precision="ms" legs={[true, true, true]} size="lg" />
          <Stopwatch ms={1400} precision="ms" legs={[true, true, true]} size="lg" />
          <Stopwatch ms={2000} precision="s" legs={[true, true, true]} size="lg" />
          <Stopwatch ms={null} legs={[true, true, false]} size="lg" />
          <Stopwatch ms={null} legs={[true, false, false]} />
        </div>
      </Section>

      <Section title="Status chips">
        <div className="flex flex-wrap gap-2">
          <StatusChip tone="signal" live>Watching</StatusChip>
          <StatusChip tone="wait">Mirroring</StatusChip>
          <StatusChip tone="wait">Skipped</StatusChip>
          <StatusChip tone="up" live>In range</StatusChip>
          <StatusChip tone="wait" live>Out of range</StatusChip>
          <StatusChip tone="down">Stopped</StatusChip>
          <StatusChip tone="muted">Completed</StatusChip>
          <StatusChip tone="muted">Bot baseline</StatusChip>
          <StatusChip tone="wait">Next step</StatusChip>
          <StatusChip tone="wait">Paused</StatusChip>
          <StatusChip tone="muted">Older contract</StatusChip>
          <span className="inline-flex items-center gap-2 text-sm"><LiveDot /> live</span>
        </div>
      </Section>

      <Section title="Token pairs and logos">
        <div className="flex flex-wrap items-end gap-8">
          {[
            { t: "header, 40", el: <TokenPair base={base.tokens[1]} quote={base.tokens[0]} chain={base} size={40} /> },
            { t: "row, Unichain", el: <TokenPair base={base.tokens[1]} quote={base.tokens[0]} chain={testnet.chains.unichain} size={26} /> },
            { t: "native ETH + unknown", el: <TokenPair symbols={["ETH", "LOL"]} chain={base} size={26} /> },
            { t: "two unknown", el: <TokenPair symbols={["PEPE", "QUEUE"]} chain={base} size={26} /> },
            { t: "loading", el: <TokenPair size={26} /> },
          ].map((x) => (
            <div key={x.t} className="flex flex-col items-start gap-2">
              {x.el}
              <span className="text-xs text-ink-3">{x.t}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="signal">Add rule</Button>
          <Button>Primary</Button>
          <Button variant="outline">Top up</Button>
          <Button variant="ghost">Withdraw</Button>
          <Button variant="destructive">Delete rule</Button>
          <Button disabled>Disabled</Button>
          <Button size="sm" variant="outline">Small</Button>
          <Button size="xs" variant="outline">Extra small</Button>
          <Button disabled>
            <Loader2Icon className="animate-spin" data-icon="inline-start" /> Confirm in your wallet
          </Button>
          <Button className="ring-[3px] ring-ring/50">Focused</Button>
        </div>
      </Section>

      <Section title="Inputs · default, focused, invalid, disabled">
        <div className="grid gap-4 md:grid-cols-4">
          <Field>
            <FieldLabel htmlFor="g-1">Falls to (USDC)</FieldLabel>
            <Input id="g-1" defaultValue="3,006.7" className="num" />
            <FieldDescription>−5.0% from now</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="g-2">Focused</FieldLabel>
            <Input id="g-2" defaultValue="3,006.7" className="num border-ring ring-[3px] ring-ring/50" />
          </Field>
          <Field data-invalid>
            <FieldLabel htmlFor="g-3">Invalid</FieldLabel>
            <Input id="g-3" defaultValue="4,500" aria-invalid className="num" />
            <FieldDescription>Above the price now: an exit on a fall must sit below it</FieldDescription>
          </Field>
          <Field data-disabled>
            <FieldLabel htmlFor="g-4">Disabled</FieldLabel>
            <Input id="g-4" defaultValue="0.5%" disabled className="num" />
          </Field>
        </div>
      </Section>

      <Section title="Tabs, toggle group, stepper">
        <div className="flex flex-wrap items-start gap-8">
          <Tabs defaultValue="positions">
            <TabsList>
              <TabsTrigger value="positions">Positions <span className="ml-1 text-ink-3 num">10</span></TabsTrigger>
              <TabsTrigger value="rules">Rules <span className="ml-1 text-ink-3 num">3</span></TabsTrigger>
              <TabsTrigger value="activity">Activity</TabsTrigger>
            </TabsList>
          </Tabs>
          <ToggleGroup type="single" variant="outline" size="sm" defaultValue="1W">
            {["1D", "1W", "All"].map((k) => (
              <ToggleGroupItem key={k} value={k} className="px-3 text-xs">
                {k}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Stepper value={3} className="w-96">
            {["Type", "Settings", "Preview", "Sign"].map((t, i) => (
              <StepperItem key={t} step={i + 1} className="not-last:flex-1">
                <StepperTrigger className="gap-2" asChild>
                  <span>
                    <StepperIndicator />
                    <StepperTitle>{t}</StepperTitle>
                  </span>
                </StepperTrigger>
                {i < 3 && <StepperSeparator className="mx-2" />}
              </StepperItem>
            ))}
          </Stepper>
        </div>
      </Section>

      <Section title="Add rule · the sign button in each state">
        <div className="flex flex-wrap items-center gap-2">
          <Button>Connect to use one of yours</Button>
          <Button>Switch to Base Sepolia and sign</Button>
          <Button>Allow and save</Button>
          <Button>Save rule</Button>
          <Button disabled>
            <Loader2Icon className="animate-spin" data-icon="inline-start" /> Confirm in your wallet
          </Button>
          <Button disabled>Only the owner can sign</Button>
        </div>
      </Section>

      <Section title="Position · permission lost">
        <Alert variant="destructive">
          <AlertTitle>Tsuneni isn&apos;t allowed on this position any more, so its rules can&apos;t act</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2">
            The approval on Base Sepolia&apos;s position manager was turned off.
            <Button size="xs" variant="outline">Allow again</Button>
          </AlertDescription>
        </Alert>
      </Section>

      <Section title="Toasts (top right, 10 s; the buttons fire them again)">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => toast.success("Rule saved · waiting for the Watcher")}>Success</Button>
          <Button variant="outline" onClick={() => toast.error("The transaction failed. Nothing moved; try again.")}>Error</Button>
          <Button variant="outline" onClick={() => toast.loading("Confirming on Base Sepolia…")}>Pending</Button>
          <Button variant="outline" onClick={() => toast("Address copied")}>Plain</Button>
        </div>
      </Section>

      <Section title="Price chart · loading, no history, live (#34582's pool)">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-lg border bg-card p-2">
            <Skeleton className="m-1 h-[180px]" />
          </div>
          <div className="flex h-[196px] items-center justify-center rounded-lg border bg-card text-sm text-ink-3">Not enough swaps in this window · try All</div>
          <div className="rounded-lg border bg-card p-2">
            {points.length >= 2 && v?.low != null && v.high != null ? (
              <PriceChart
                height={180}
                points={points}
                live={v.price}
                lines={[
                  { price: v.low, tone: "up", title: "range", dashed: true },
                  { price: v.high, tone: "up", title: "range", dashed: true },
                ]}
              />
            ) : (
              <Skeleton className="m-1 h-[180px]" />
            )}
          </div>
        </div>
      </Section>

      <Section title="Add rule · Sign: every state (the modal's own step, on #34582's saved rule)">
        <div className="grid gap-6 md:grid-cols-2">
          {[
            { t: "visitor, not connected", el: <SignStep {...sign} viewer="none" needsAllow={false} phase={{ at: "idle" }} /> },
            { t: "connected, not the owner", el: <SignStep {...sign} viewer="other" homeHref="/" needsAllow={false} phase={{ at: "idle" }} /> },
            { t: "owner, first rule on Base: Allow, then Save", el: <SignStep {...sign} viewer="owner" needsAllow phase={{ at: "idle" }} /> },
            { t: "owner, allowing (confirming)", el: <SignStep {...sign} viewer="owner" needsAllow phase={{ at: "allowing", hash: tx }} /> },
            { t: "owner, saving, with a budget top-up riding along", el: <SignStep {...sign} viewer="owner" value={300000000000000n} needsAllow={false} phase={{ at: "saving", hash: tx }} /> },
            { t: "wallet declined", el: <SignStep {...sign} viewer="owner" needsAllow={false} phase={{ at: "error", text: "You declined in your wallet. Nothing was sent." }} /> },
            { t: "transaction failed", el: <SignStep {...sign} viewer="owner" needsAllow={false} phase={{ at: "error", text: "The transaction failed on Base Sepolia. Nothing moved; try again." }} /> },
          ].map((x) => (
            <div key={x.t} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
              <span className="text-xs text-ink-3">{x.t}</span>
              {x.el}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Add rule · Saved: waiting, slow (Resend), watching">
        <div className="grid gap-6 md:grid-cols-3">
          <div className="rounded-lg border bg-card p-4">
            <SavedView chainName={base.name} chainId={base.id} hash={tx} watching={false} elapsedS={4} slow={false} resent="idle" />
          </div>
          <div className="rounded-lg border bg-card p-4">
            <SavedView chainName={base.name} chainId={base.id} hash={tx} watching={false} elapsedS={64} slow resent="idle" onResend={() => toast("Resend sends the rule to the Watcher again")} />
          </div>
          <div className="rounded-lg border bg-card p-4">
            <SavedView chainName={base.name} chainId={base.id} hash={tx} watching elapsedS={3} slow={false} resent="idle" />
          </div>
        </div>
      </Section>

      <Section title="Proof sheet · loading, and a loop still landing (its Reactive leg not indexed yet)">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-4 w-64" />
            <Skeleton className="h-40 w-full" />
          </div>
          <div className="rounded-lg border bg-card p-4">
            <Timeline value={2}>
              <Leg step={1} title="Swap crossed the trigger" chainId={base.id} hash={loop?.originTx ?? null} at="its first leg; the other two arrive within seconds" />
              <Leg step={2} title="Watcher reacted" chainId={testnet.reactive.id} hash={null} />
              <Leg step={3} title="Executor acted" chainId={base.id} hash={null} />
            </Timeline>
          </div>
        </div>
      </Section>

      <Section title="Loading, empty, error">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="overflow-hidden rounded-lg border bg-card">
            <PositionRowSkeleton />
            <PositionRowSkeleton />
          </div>
          <div className="flex flex-col gap-3">
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-4 w-64" />
            <Skeleton className="h-24 w-full" />
          </div>
          <Empty className="border border-dashed py-8">
            <EmptyHeader>
              <EmptyTitle>No rules on this position</EmptyTitle>
              <EmptyDescription>Add one: keep it in range, exit at a price, or collect fees.</EmptyDescription>
            </EmptyHeader>
          </Empty>
          <div className="flex flex-col gap-3">
            <Alert>
              <AlertTitle>Can&apos;t load all your positions right now · retrying</AlertTitle>
              <AlertDescription>Positions your rules act on still show below.</AlertDescription>
            </Alert>
            <Alert variant="destructive">
              <AlertTitle>1 rule stopped</AlertTitle>
              <AlertDescription>Gas budget empty on Base Sepolia · Top up</AlertDescription>
            </Alert>
          </div>
        </div>
      </Section>

      {/* Try (test wallets, Try pools) is Testnet's: Mainnet has no Try pool to read */}
      {IS_TESTNET && <TryGallery Section={Section} />}

      <LiveLoopGallery Section={Section} />
      <HedgeGallery Section={Section} />

      <LeadersGallery Section={Section} />

      <Section title="Add rule (live position #34582 on Base Sepolia)">
        <div className="flex items-center gap-3">
          <Button onClick={() => setOpen(true)} disabled={!v?.frame}>
            Open Add rule
          </Button>
          <span className="text-sm text-ink-3">{v?.frame ? "Signing needs the position's owner; others see the contract's answer at the last step." : "Reading the position…"}</span>
        </div>
        {live.data && v?.frame && <AddRuleDialog open={open} onOpenChange={setOpen} live={live.data} frame={v.frame} existing={[]} />}
      </Section>
    </div>
  );
}
