"use client";
// /ai: add Tsuneni to an AI app. One address per mode (<app>/mcp, src/mcp/endpoint.ts); the AI app's answers come as
// Tsuneni cards where it draws them (src/mcp/card), as text where it doesn't. Nothing here signs: a rule drafted in a
// chat opens in Tsuneni filled in, and the person's own wallet signs it.
import { ModeLink, originOf } from "@/modes/mode-link";
import { CheckIcon, CopyIcon, ExternalLinkIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Seal } from "@/components/brand/seal";
import { StatusChip } from "@/components/marks/status-chip";
import { Button } from "@/components/ui/button";
import { useMounted } from "@/hooks/use-mounted";
import { cn } from "@/lib/utils";
import { DOCS_URL, IS_TESTNET, MODE, MODE_NAME, OTHER_MODE_URL, testnet } from "@/modes/testnet";

type AiApp = { id: string; name: string; logo: string; mono?: boolean; shows: "card" | "text"; how: string; add?: (url: string) => string; command?: (url: string) => string; paste?: boolean };

const b64 = (s: string) => (typeof btoa === "function" ? btoa(s) : s);
const name = () => (IS_TESTNET ? "Tsuneni" : "Tsuneni Mainnet");
const slug = () => (IS_TESTNET ? "tsuneni" : "tsuneni-mainnet");

const APPS: AiApp[] = [
  { id: "claude", name: "Claude", logo: "/logos/ai/claude.svg", shows: "card", how: "A custom connector, on the web and the desktop app", add: (u) => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(name())}&connectorUrl=${encodeURIComponent(u)}` },
  { id: "chatgpt", name: "ChatGPT", logo: "/logos/ai/chatgpt.svg", mono: true, shows: "card", how: "Business, Enterprise or Edu plans, on the web: Settings → Apps → Create, then paste the address", paste: true },
  { id: "vscode", name: "VS Code", logo: "/logos/ai/vscode.png", shows: "card", how: "Copilot Chat, one click", add: (u) => `https://vscode.dev/redirect/mcp/install?name=${slug()}&config=${encodeURIComponent(JSON.stringify({ type: "http", url: u }))}` },
  { id: "cursor", name: "Cursor", logo: "/logos/ai/cursor.svg", mono: true, shows: "card", how: "One click", add: (u) => `cursor://anysphere.cursor-deeplink/mcp/install?name=${slug()}&config=${encodeURIComponent(b64(JSON.stringify({ url: u })))}` },
  { id: "goose", name: "Goose", logo: "/logos/ai/goose.svg", mono: true, shows: "card", how: "Extensions → Add → Remote (Streamable HTTP), then paste the address", paste: true },
  { id: "claude-code", name: "Claude Code", logo: "/logos/ai/claude-code.svg", shows: "text", how: "One command", command: (u) => `claude mcp add --transport http ${slug()} ${u}` },
  { id: "codex", name: "Codex", logo: "/logos/ai/codex.svg", shows: "text", how: "One command", command: (u) => `codex mcp add ${slug()} --url ${u}` },
  { id: "gemini-cli", name: "Gemini CLI", logo: "/logos/ai/gemini-cli.svg", shows: "text", how: "One command", command: (u) => `gemini mcp add --transport http ${slug()} ${u}` },
];

const ASKS = [
  { q: `What are ${testnet.demoWallet}'s positions doing on Tsuneni?`, a: "Tsuneni's demo wallet: every position on both chains, what needs attention first, and each rule in plain words. Put your own address in to see yours." },
  { q: "Show me Tsuneni position 34622 on Base and its last actions.", a: "Its rules on the price line, and each action's swap, Reactive reaction and callback, with the latency." },
  { q: "Protect it: exit if WETH falls to 3,900.", a: "The rule drafted and checked like Add rule does, with the level the pool will fire at. You sign it in your own wallet." },
  ...(IS_TESTNET ? [{ q: "Show me a Tsuneni rule firing.", a: "The live loop: press Run it now in the card and the three transactions land in about a second." }] : []),
  { q: "Why does a stop-loss need Reactive Omni?", a: "Measured latency next to a polling bot, and what each second of waiting cost in 30 days of ETH prices." },
];

function Copy({ text, label, className }: { text: string; label: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="icon"
      variant="ghost"
      aria-label={label}
      className={className}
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
  // each mode's connector answers on its own deployment (one origin shows both modes)
  const url = mounted && originOf(MODE) ? `${originOf(MODE)}/mcp` : "";
  return (
    <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-10">
      <header className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:pt-10">
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <Seal size={22} />
            <StatusChip tone={IS_TESTNET ? "wait" : "muted"}>{MODE_NAME}</StatusChip>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Use Tsuneni in your AI app</h1>
          <p className="max-w-[52ch] text-ink-2">Ask about your positions, draft a rule in a sentence, watch one fire. Your own wallet still signs.</p>
          <div className="flex flex-col gap-1.5">
            <span className="label-micro">The address to add</span>
            <div className="flex items-center gap-2 rounded-md border bg-sunken px-3 py-1.5">
              <code className="min-w-0 flex-1 truncate font-mono text-sm">{url || "…"}</code>
              {url && <Copy text={url} label="Copy the address" />}
            </div>
            <p className="text-xs text-ink-3">
              No sign-in and no key: it reads public data and builds transactions your wallet signs.
              {OTHER_MODE_URL && (
                <>
                  {" "}
                  The {IS_TESTNET ? "Mainnet beta" : "Testnet"} has{" "}
                  <ModeLink to={IS_TESTNET ? "mainnet" : "testnet"} href="/ai" className="text-signal-ink hover:underline">
                    its own address
                  </ModeLink>
                  .
                </>
              )}
            </p>
          </div>
        </div>
        {/* what it looks like in a chat: the card, from the live connector (light and dark follow the page) */}
        <figure className="flex flex-col gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/ai/card-light.webp" alt="The Tsuneni card in a chat: a position's value, its range with the rule's triggers, its Follow the price rule watching, and its last re-range with the swap, Reactive's reaction and the callback" className="w-full rounded-lg border dark:hidden" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/ai/card-dark.webp" alt="" aria-hidden className="hidden w-full rounded-lg border dark:block" />
          <figcaption className="text-xs text-ink-3">A position as the card shows it in Claude.</figcaption>
        </figure>
      </header>

      <section aria-labelledby="apps" className="flex flex-col gap-3">
        <h2 id="apps" className="font-medium">
          Add it
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {APPS.map((a) => (
            <li key={a.id} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
              <span className="flex items-center gap-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={a.logo} alt="" width={22} height={22} className={cn("size-[22px] object-contain", a.mono && "dark:invert")} />
                <span className="font-medium">{a.name}</span>
                <StatusChip tone={a.shows === "card" ? "signal" : "muted"} className="ml-auto h-5 text-xs">
                  {a.shows === "card" ? "Shows cards" : "Text answers"}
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
              {a.paste && url && (
                <span className="flex items-center gap-1 rounded-md bg-sunken px-2 py-1">
                  <code className="min-w-0 flex-1 font-mono text-xs break-all">{url}</code>
                  <Copy text={url} label={`Copy the address for ${a.name}`} className="shrink-0" />
                </span>
              )}
              {a.command && url && (
                <span className="flex items-start gap-1 rounded-md bg-sunken px-2 py-1">
                  <code className="min-w-0 flex-1 py-1 font-mono text-xs break-all">{a.command(url)}</code>
                  <Copy text={a.command(url)} label={`Copy the ${a.name} command`} className="shrink-0" />
                </span>
              )}
            </li>
          ))}
        </ul>
        <p className="text-xs text-ink-3">
          &quot;Shows cards&quot;: answers come as the Tsuneni card you can tap through. &quot;Text answers&quot;: the same facts and links, as text.
        </p>
      </section>

      <section aria-labelledby="ask" className="flex flex-col gap-3">
        <h2 id="ask" className="font-medium">
          What to ask
        </h2>
        <ul className="flex flex-col divide-y rounded-lg border bg-card">
          {ASKS.map((x) => (
            <li key={x.q} className="flex items-start gap-2 px-4 py-3">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-medium break-words">“{x.q}”</span>
                <span className="text-xs text-ink-2">{x.a}</span>
              </span>
              <Copy text={x.q} label="Copy this question" className="shrink-0" />
            </li>
          ))}
        </ul>
        <p className="text-xs text-ink-3">
          The connector sets up Follow the price, Close at a price (if it falls, rises, or whichever first), Trailing close and Collect fees. Orders, Move it and Keep a mix are set up in the app.{" "}
          <a href={`${DOCS_URL}/docs/guide/ai`} className="text-signal-ink hover:underline">
            How it works
          </a>
        </p>
      </section>
    </div>
  );
}
