"use client";
// /ai: add Tsuneni to an AI app. One address per mode (<app>/mcp, src/mcp/endpoint.ts); the AI app's answers come as
// Tsuneni cards where it draws them (src/mcp/card), as text where it doesn't. Nothing here signs: a rule drafted in a
// chat opens in Tsuneni filled in, and the person's own wallet signs it.
import { CheckIcon, CopyIcon, ExternalLinkIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Seal } from "@/components/brand/seal";
import { StatusChip } from "@/components/marks/status-chip";
import { Button } from "@/components/ui/button";
import { useMounted } from "@/hooks/use-mounted";
import { DOCS_URL, IS_TESTNET, MODE_NAME, OTHER_MODE_URL } from "@/modes/testnet";

type AiApp = { id: string; name: string; shows: "card" | "text"; how: string; add?: (url: string) => string; command?: (url: string) => string };

const b64 = (s: string) => (typeof btoa === "function" ? btoa(s) : s);
const name = IS_TESTNET ? "Tsuneni" : "Tsuneni Mainnet";
const slug = IS_TESTNET ? "tsuneni" : "tsuneni-mainnet";

const APPS: AiApp[] = [
  { id: "claude", name: "Claude", shows: "card", how: "A custom connector, on the web and the desktop app (Settings → Connectors)", add: (u) => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(name)}&connectorUrl=${encodeURIComponent(u)}` },
  { id: "chatgpt", name: "ChatGPT", shows: "card", how: "Settings → Apps → Create, in developer mode (Business and Enterprise plans), then paste the address" },
  { id: "vscode", name: "VS Code", shows: "card", how: "Copilot Chat, one click", add: (u) => `https://vscode.dev/redirect/mcp/install?name=${slug}&config=${encodeURIComponent(JSON.stringify({ type: "http", url: u }))}` },
  { id: "cursor", name: "Cursor", shows: "card", how: "One click", add: (u) => `cursor://anysphere.cursor-deeplink/mcp/install?name=${slug}&config=${encodeURIComponent(b64(JSON.stringify({ url: u })))}` },
  { id: "goose", name: "Goose", shows: "card", how: "Extensions → Add → Remote (Streamable HTTP), then the address" },
  { id: "claude-code", name: "Claude Code", shows: "text", how: "One command", command: (u) => `claude mcp add --transport http ${slug} ${u}` },
  { id: "codex", name: "Codex", shows: "text", how: "One command", command: (u) => `codex mcp add ${slug} --url ${u}` },
  { id: "gemini-cli", name: "Gemini CLI", shows: "text", how: "One command", command: (u) => `gemini mcp add --transport http ${slug} ${u}` },
];

const ASKS = [
  { q: "What are 0x…'s positions doing on Tsuneni?", a: "Every position on both chains, in or out of range, and each rule in plain words." },
  { q: "Show me Tsuneni position 34622 on Base and its last actions.", a: "Its rules, and each action's swap, Reactive reaction and callback, with the latency." },
  { q: "Protect it: exit if WETH falls to 3,900.", a: "The rule drafted and checked like Add rule does. You sign it in Tsuneni with your own wallet." },
  ...(IS_TESTNET ? [{ q: "Show me a Tsuneni rule firing.", a: "The live loop: press Run it now in the card and the three transactions appear in about a second." }] : []),
  { q: "Why does a stop-loss need Reactive Omni?", a: "Measured latency next to a polling bot, and what each second of waiting cost in 30 days of ETH prices." },
];

function Copy({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="icon"
      variant="ghost"
      aria-label={label}
      onClick={() =>
        navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          toast.success("Copied");
          setTimeout(() => setDone(false), 1500);
        })
      }
    >
      {done ? <CheckIcon className="text-up" /> : <CopyIcon />}
    </Button>
  );
}

export function AiScreen() {
  const mounted = useMounted();
  const url = mounted ? `${window.location.origin}/mcp` : "";
  return (
    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-8">
      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Seal size={22} />
          <StatusChip tone={IS_TESTNET ? "wait" : "muted"}>{MODE_NAME}</StatusChip>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Use Tsuneni in your AI app</h1>
        <p className="max-w-[62ch] text-ink-2">
          Ask Claude or ChatGPT what your positions are doing, set up a rule in a sentence, and watch one fire. Answers come as Tsuneni cards in the chat. The AI never signs anything: a rule opens in Tsuneni filled in, and your own wallet signs it.
        </p>
      </header>

      <section aria-labelledby="addr" className="flex flex-col gap-2 rounded-xl border bg-card p-5">
        <h2 id="addr" className="font-medium">
          The address to add
        </h2>
        <div className="flex items-center gap-2 rounded-md border bg-sunken px-3 py-2">
          <code className="min-w-0 flex-1 truncate font-mono text-sm">{url || "…"}</code>
          {url && <Copy text={url} label="Copy the address" />}
        </div>
        <p className="text-xs text-ink-3">
          No sign-in and no key: it reads public chain and index data, and builds transactions your wallet signs.
          {OTHER_MODE_URL ? (
            <>
              {" "}
              The other mode has its own address:{" "}
              <a href={`${OTHER_MODE_URL}/ai`} className="text-signal hover:underline">
                {IS_TESTNET ? "Mainnet beta" : "Testnet"}
              </a>
              ; the card&apos;s Testnet / Mainnet switch asks it for you.
            </>
          ) : (
            " The card's Testnet / Mainnet switch asks the Mainnet beta once it's live."
          )}
        </p>
      </section>

      <section aria-labelledby="apps" className="flex flex-col gap-3">
        <h2 id="apps" className="font-medium">
          Add it
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {APPS.map((a) => (
            <li key={a.id} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
              <span className="flex items-center gap-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/logos/ai/${a.id}.svg`} alt="" width={22} height={22} className="size-[22px]" />
                <span className="font-medium">{a.name}</span>
                <StatusChip tone={a.shows === "card" ? "signal" : "muted"} className="ml-auto h-5 text-[11px]">
                  {a.shows === "card" ? "Cards" : "Text"}
                </StatusChip>
              </span>
              <span className="text-xs text-ink-2">{a.how}</span>
              {a.add && url && (
                <Button size="sm" variant="outline" className="self-start" asChild>
                  <a href={a.add(url)} target="_blank" rel="noreferrer">
                    Add to {a.name} <ExternalLinkIcon data-icon="inline-end" />
                  </a>
                </Button>
              )}
              {a.command && url && (
                <span className="flex items-center gap-1 rounded-md bg-sunken px-2 py-1">
                  <code className="min-w-0 flex-1 truncate font-mono text-xs">{a.command(url)}</code>
                  <Copy text={a.command(url)} label={`Copy the ${a.name} command`} />
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="ask" className="flex flex-col gap-3">
        <h2 id="ask" className="font-medium">
          What to ask
        </h2>
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {ASKS.map((x) => (
            <li key={x.q} className="flex flex-col gap-0.5 px-4 py-3">
              <span className="text-sm font-medium">“{x.q}”</span>
              <span className="text-xs text-ink-2">{x.a}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-ink-3">
          The connector sets up Keep in range, Exit (stop-loss, take-profit or both), Trailing exit and Fees. Token orders, Move and Rebalance are set up in the app.{" "}
          <a href={`${DOCS_URL}/docs/guide/ai`} className="text-signal hover:underline">
            How it works
          </a>
        </p>
      </section>
    </div>
  );
}
