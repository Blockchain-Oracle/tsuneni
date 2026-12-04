"use client";
// Settings → Test wallet (the first-run flow "Persistence and loss"): this browser's test wallet, its key to take
// elsewhere, a key from another browser, and Start over. A key replaced here would strand that wallet's positions
// and tokens, so both Import and Start over ask for the current key's export first.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, CopyIcon, ExternalLinkIcon, EyeIcon, FlaskConicalIcon, Loader2Icon, QrCodeIcon, SendIcon } from "lucide-react";
import { toast } from "sonner";
import { useState } from "react";
import { type Address, type Hex, isHex } from "viem";
import { useConnect, useDisconnect } from "wagmi";
import { waitForTransactionReceipt } from "wagmi/actions";
import { ChainLogo } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useAccountIndex, useBudgets } from "@/features/data/hooks";
import { StepDot } from "@/features/position/add-rule/sign-step";
import { KeepItDialog } from "@/features/try/keep-it";
import { SendDialog } from "@/features/try/send-dialog";
import { TRY_LIMITS } from "@/modes/try";
import type { ChainGrant } from "@/server/try/funding";
import { QrCode } from "@/features/try/faucet-help";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { isTestWallet, useWayIn } from "@/features/try/way-in";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useMounted } from "@/hooks/use-mounted";
import { shortHash } from "@/lib/format";
import { stateOf } from "@/lib/rules";
import { exportTestWalletKey, forgetTestWallet, importTestWalletKey, readTestWallet, testWallet } from "@/lib/test-wallet";
import { onChain, wagmiConfig, writeLeave } from "@/lib/wagmi";
import { chainList, explorerAddress } from "@/modes/testnet";
import { privateKeyToAccount } from "viem/accounts";

type Stored = NonNullable<ReturnType<typeof readTestWallet>>;


function ExportDialog({ onClose, onExported }: { onClose: () => void; onExported: () => void }) {
  const [key, setKey] = useState<Hex | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>Export the test wallet’s key</DialogTitle>
          <DialogDescription>It’s the only way to reach this wallet from another browser or a wallet app. Anyone with it controls the wallet.</DialogDescription>
        </DialogHeader>
        <p className="flex items-center gap-1.5 text-xs font-medium text-ink-2">
          <span className="size-1.5 shrink-0 rounded-full bg-testnet" aria-hidden /> Testnet only · never put real funds here
        </p>
        {key ? (
          <Button
            variant="outline"
            className="h-auto w-full min-w-0 justify-between gap-2 py-2 font-mono text-xs whitespace-normal"
            onClick={() => navigator.clipboard.writeText(key).then(() => setCopied(true))}
            aria-label={copied ? "Key copied" : "Copy key"}
          >
            <span className="min-w-0 break-all text-left">{key}</span>
            {copied ? <CheckIcon data-icon="inline-end" /> : <CopyIcon data-icon="inline-end" />}
          </Button>
        ) : (
          <Button
            variant="outline"
            onClick={() => {
              setKey(exportTestWalletKey());
              onExported();
            }}
          >
            <EyeIcon data-icon="inline-start" /> Show the key
          </Button>
        )}
        <DialogFooter>
          <Button onClick={onClose}>{key ? "Done" : "Cancel"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ImportDialog({ stored, onClose, onImported, onExport }: { stored: Stored | null; onClose: () => void; onImported: () => void; onExport: () => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const v = value.trim();
  const valid = isHex(v) && v.length === 66;
  const needsExport = !!stored && !stored.exportedAt && v.toLowerCase() !== stored.key.toLowerCase();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>Use a test wallet from another browser</DialogTitle>
          <DialogDescription>
            Paste the key you exported there. Its positions, rules and tokens come with it.
            {stored && ` It replaces ${shortHash(privateKeyToAccount(stored.key).address)} in this browser.`}
          </DialogDescription>
        </DialogHeader>
        <Field data-invalid={(v.length > 0 && !valid) || undefined}>
          <FieldLabel htmlFor="import-key">Test wallet key</FieldLabel>
          <Input id="import-key" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0x…" className="font-mono text-xs" aria-invalid={(v.length > 0 && !valid) || undefined} autoComplete="off" spellCheck={false} />
          <FieldDescription>{v.length > 0 && !valid ? "0x and 64 hex characters" : valid ? `Wallet ${shortHash(privateKeyToAccount(v as Hex).address)}` : "It stays in this browser; it's never sent anywhere."}</FieldDescription>
        </Field>
        {needsExport && (
          <Alert>
            <AlertDescription className="flex items-start justify-between gap-3">
              <span className="min-w-0 flex-1">Export this browser’s test wallet first: its positions and tokens stay on-chain, and only its key reaches them.</span>
              <Button size="xs" variant="outline" className="shrink-0" onClick={onExport}>
                Export key
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {error && <p className="text-sm text-down">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!valid || needsExport}
            onClick={() => {
              try {
                importTestWalletKey(v);
                onImported();
              } catch (e) {
                setError(e instanceof Error ? e.message : "That key couldn't be used.");
              }
            }}
          >
            Use this wallet
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export type Leg = { chainId: number; name: string; state: "todo" | "active" | "done" | "failed" };

/** Start over's steps: stop the rules and return the budget on each chain that has any, then forget the key. */
export function StartOverSteps({ legs }: { legs: Leg[] }) {
  return (
    <ol className="flex flex-col gap-2 text-sm">
      {legs.map((l, i) => (
        <li key={l.chainId} className="flex items-center gap-3">
          <StepDot state={l.state} n={i + 1} />
          <ChainLogo chain={chainList.find((c) => c.id === l.chainId)!} size={14} /> Stop its rules and return its budget on {l.name}
        </li>
      ))}
      <li className="flex items-center gap-3">
        <StepDot state="todo" n={legs.length + 1} />
        Forget this key here · Try makes a new test wallet next time
      </li>
    </ol>
  );
}

function StartOverDialog({
  address,
  stored,
  inUse,
  onUse,
  onClose,
  onExport,
  onDone,
}: {
  address: Address;
  stored: Stored;
  /** leave() must come from the test wallet itself */
  inUse: boolean;
  onUse: () => void;
  onClose: () => void;
  onExport: () => void;
  onDone: () => void;
}) {
  const budgets = useBudgets(address);
  const idx = useAccountIndex(address);
  // chains where the wallet still has rules or a budget on the current Executor: leave() there first
  const chains = chainList.filter((c, i) => {
    const b = budgets[i]?.data?.find((x) => x.current);
    const live = (idx.data?.rules ?? []).some((r) => r.chainId === c.id && r.executor.toLowerCase() === c.executor.toLowerCase() && ["watching", "mirroring", "waiting", "paused"].includes(stateOf(r)));
    return (b?.balance ?? 0n) > 0n || live;
  });
  const [legs, setLegs] = useState<Leg[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const exported = !!stored.exportedAt;
  const busy = !!legs && legs.some((l) => l.state === "active");

  const run = async () => {
    setError(null);
    const plan: Leg[] = chains.map((c) => ({ chainId: c.id, name: c.name, state: "todo" }));
    setLegs(plan);
    for (let i = 0; i < chains.length; i++) {
      const c = chains[i]!;
      setLegs((l) => l!.map((x, j) => (j === i ? { ...x, state: "active" } : x)));
      try {
        await onChain(c.id);
        const hash = await writeLeave(c.id, c.executor, address);
        await waitForTransactionReceipt(wagmiConfig, { hash, chainId: c.id });
        setLegs((l) => l!.map((x, j) => (j === i ? { ...x, state: "done" } : x)));
      } catch (e) {
        setLegs((l) => l!.map((x, j) => (j === i ? { ...x, state: "failed" } : x)));
        const done = chains.slice(0, i).map((x) => x.name);
        setError(
          `${done.length ? `${done.join(" and ")}: rules stopped, budget back in the wallet · ` : ""}${c.name} unchanged: ${(e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 120)}. Try again.`,
        );
        return;
      }
    }
    onDone();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Start over with a new test wallet</DialogTitle>
          <DialogDescription>
            This wallet’s rules stop and its gas budget comes back to it. Its positions and tokens stay where they are, reachable with its exported key.
          </DialogDescription>
        </DialogHeader>
        {!exported ? (
          <Alert>
            <AlertDescription className="flex items-start justify-between gap-3">
              <span className="min-w-0 flex-1">Export the key first: once this browser forgets it, only the exported key reaches this wallet.</span>
              <Button size="xs" variant="outline" className="shrink-0" onClick={onExport}>
                Export key
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <StartOverSteps legs={legs ?? chains.map((c) => ({ chainId: c.id, name: c.name, state: "todo" as const }))} />
        )}
        {exported && chains.length > 0 && !inUse && (
          <Alert>
            <AlertDescription className="flex items-start justify-between gap-3">
              <span className="min-w-0 flex-1">Stopping its rules is signed by the test wallet: switch to it first.</span>
              <Button size="xs" variant="outline" className="shrink-0" onClick={onUse}>
                Use it
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {error && <p className="text-sm text-down">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => (chains.length ? void run() : onDone())} disabled={!exported || busy || budgets.some((q) => q.isLoading) || (chains.length > 0 && !inUse)}>
            {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
            {busy ? "Stopping its rules…" : error ? "Try again" : "Start over"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TestWalletSection() {
  const { address, connector } = useConnectedWallet();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const qc = useQueryClient();
  const wayIn = useWayIn();
  // read on open and after every change here (localStorage is this section's store)
  const mounted = useMounted();
  const [version, setVersion] = useState(0);
  // localStorage is this section's store: read after mount (server and client render the same), again after changes
  const stored = mounted ? readTestWallet() : null;
  const refresh = () => setVersion((n) => n + 1);
  const [dialog, setDialog] = useState<"export" | "import" | "start-over" | "keep" | "send" | null>(null);
  const wallet = stored ? privateKeyToAccount(stored.key).address : null;
  const inUse = !!wallet && isTestWallet(connector) && address?.toLowerCase() === wallet.toLowerCase();
  const switchToTest = () => {
    const c = connectors.find((x) => x.type === testWallet.type);
    if (c) connect({ connector: c });
  };
  // today's top-ups against the daily limit, the same ledger read the checklist polls (shares its cache)
  const funded = useQuery({
    queryKey: ["try-status", wallet?.toLowerCase()],
    queryFn: async () => {
      const res = await fetch(`/api/try/status?address=${wallet}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`status ${res.status}`);
      return ((await res.json()) as { grants: ChainGrant[] }).grants;
    },
    enabled: !!wallet,
    retry: 1,
  });

  return (
    <section aria-labelledby="test-wallet" className="flex flex-col gap-4 rounded-lg border bg-card p-5" data-v={version}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="test-wallet" className="flex items-center gap-2 font-medium">
            <FlaskConicalIcon className="size-4 text-ink-3" /> Test wallet
          </h2>
          {wallet && <p className="mt-0.5 text-sm text-ink-2">Made in this browser for Try · Testnet only, never send real funds here</p>}
        </div>
        {wallet && !inUse && (
          <Button size="sm" variant="outline" onClick={switchToTest}>
            Use it
          </Button>
        )}
      </div>

      {wallet ? (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-0 font-mono text-sm break-all">{wallet}</span>
            <Button variant="ghost" size="icon-sm" aria-label="Copy address" onClick={() => navigator.clipboard.writeText(wallet).then(() => toast.success("Address copied"))}>
              <CopyIcon />
            </Button>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Show the address as a QR code">
                  <QrCodeIcon />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="flex w-auto flex-col items-center gap-2 p-4">
                <QrCode value={wallet} size={160} label="QR code of the test wallet's address" />
                <span className="text-xs text-ink-3">Testnet funds only</span>
              </PopoverContent>
            </Popover>
            <span className="flex items-center gap-3">
              {chainList.map((c) => (
                <a key={c.id} href={explorerAddress(c.id, wallet)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-signal-ink hover:underline">
                  <ChainLogo chain={c} size={12} /> {c.name.replace(" Sepolia", "")} <ExternalLinkIcon className="size-3" />
                </a>
              ))}
            </span>
            {inUse && <span className="rounded-sm bg-signal-soft px-1.5 py-0.5 text-xs font-medium text-signal-ink">In use</span>}
          </div>
          {funded.data && funded.data.length > 0 && (
            <p className="text-xs text-ink-3">
              Test funds today ·{" "}
              {chainList
                .map((c) => `${c.name.replace(" Sepolia", "")} ${funded.data.find((g) => g.chainId === c.id)?.usedToday ?? 0} of ${TRY_LIMITS.topUpsPerDay} top-ups`)
                .join(" · ")}{" "}
              · resets 00:00 UTC
            </p>
          )}
          {stored?.exportedAt ? (
            <p className="text-xs text-ink-3">Key exported · you can reach this wallet from elsewhere.</p>
          ) : (
            <div className="flex items-start justify-between gap-3 rounded-md border border-wait/30 bg-wait-soft px-3 py-2.5 text-sm">
              <span className="min-w-0 flex-1 pt-0.5">Key not exported yet · if this browser’s data is cleared, this wallet can’t be reached again.</span>
              <Button size="xs" variant="outline" className="shrink-0" onClick={() => setDialog("export")}>
                Export key
              </Button>
            </div>
          )}
          {/* Keep it: everything it holds into your own wallet (the first-run flow "Keep it") */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-muted px-3 py-2.5 text-sm">
            <span className="min-w-0 flex-1 text-balance">
              {stored?.keptAt
                ? `Kept ${new Date(stored.keptAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })} · anything that lands here later can be moved again.`
                : "Keep it: its positions, tokens and gas budget move to your own wallet, with their rules ready to sign."}
            </span>
            {address && !inUse ? (
              <Button size="sm" onClick={() => setDialog("keep")}>
                {stored?.keptAt ? "Keep it again" : "Keep it"}
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => wayIn.connectOwn()}>
                Connect your wallet to keep it
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setDialog("send")}>
              <SendIcon data-icon="inline-start" /> Send
            </Button>
            {stored?.exportedAt && (
              <Button variant="outline" onClick={() => setDialog("export")}>
                Export key
              </Button>
            )}
            <Button variant="outline" onClick={() => setDialog("import")}>
              Use a test wallet from another browser
            </Button>
            <Button variant="outline" className="text-down" onClick={() => setDialog("start-over")}>
              Start over
            </Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-2">This browser has no test wallet. Try makes one here; or bring one you exported elsewhere.</p>
          <span className="flex flex-wrap gap-2">
            <Button onClick={() => wayIn.open()}>
              <FlaskConicalIcon data-icon="inline-start" /> Try with a test wallet
            </Button>
            <Button variant="outline" onClick={() => setDialog("import")}>
              Use a test wallet from another browser
            </Button>
          </span>
        </div>
      )}

      {dialog === "export" && <ExportDialog onClose={() => setDialog(null)} onExported={refresh} />}
      {dialog === "send" && <SendDialog onClose={() => setDialog(null)} />}
      {dialog === "import" && (
        <ImportDialog
          stored={stored}
          onClose={() => setDialog(null)}
          onExport={() => setDialog("export")}
          onImported={() => {
            refresh();
            setDialog(null);
            if (isTestWallet(connector)) disconnect();
            switchToTest();
            qc.invalidateQueries();
          }}
        />
      )}
      {dialog === "keep" && address && (
        <KeepItDialog
          to={address}
          onClose={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
      {dialog === "start-over" && wallet && stored && (
        <StartOverDialog
          address={wallet}
          stored={stored}
          inUse={inUse}
          onUse={switchToTest}
          onClose={() => setDialog(null)}
          onExport={() => setDialog("export")}
          onDone={() => {
            if (inUse) disconnect();
            forgetTestWallet();
            refresh();
            setDialog(null);
          }}
        />
      )}
    </section>
  );
}
