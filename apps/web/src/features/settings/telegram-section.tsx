"use client";
// Settings → Telegram: alerts away from the app, linked in one tap. The app asks the server for a one-time link; the
// person opens it and presses Start; the page sees the bot use the code and says so. Managing alerts (mute, unfollow,
// forget) happens in Telegram itself, so the app never has to authenticate a chat.

import { CheckIcon, CopyIcon, Loader2Icon, SendIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useMounted } from "@/hooks/use-mounted";
import { shortHash } from "@/lib/format";
import { useWayIn } from "@/features/try/way-in";
import { BUILD_MODE, IS_TESTNET, MODE, MODE_NAME } from "@/modes/testnet";

type Link = { state: "ready"; code: string; url: string; bot: string; expiresAt: number };
type Phase = { at: "idle" } | { at: "making" } | { at: "ready"; link: Link } | { at: "linked"; bot: string } | { at: "off" } | { at: "error"; text: string };

const remembered = (a: string) => (typeof window === "undefined" ? null : window.localStorage.getItem(`tsuneni.telegram.${a.toLowerCase()}`));

export function TelegramSection() {
  const { address } = useConnectedWallet();
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const [now, setNow] = useState(0);
  const mounted = useMounted();
  const linkedBot = mounted && address ? remembered(address) : null;
  const wayIn = useWayIn();
  // each mode runs its own bot: say up front when this app has none, rather than after a press
  const probe = useQuery({
    queryKey: ["telegram-probe"],
    // this deployment's bot follows its own mode only: the other mode, switched in place, has none here
    queryFn: () =>
      MODE !== BUILD_MODE ? Promise.resolve({ state: "off" as const }) : fetch("/api/telegram/link?probe=1", { cache: "no-store" }).then((r) => r.json() as Promise<{ state: "on" | "off" }>),
    staleTime: 5 * 60_000,
  });
  const off = probe.data?.state === "off";

  // waiting for Start in Telegram: ask every 2 s whether the bot used the code
  useEffect(() => {
    if (phase.at !== "ready") return;
    const t = setInterval(async () => {
      setNow(Date.now());
      const r = await fetch(`/api/telegram/link?code=${phase.link.code}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
      if (r?.state === "linked" && address) {
        window.localStorage.setItem(`tsuneni.telegram.${address.toLowerCase()}`, phase.link.bot);
        setPhase({ at: "linked", bot: phase.link.bot });
      } else if (r?.state === "expired") setPhase({ at: "idle" });
    }, 2_000);
    return () => clearInterval(t);
  }, [phase, address]);

  const make = async () => {
    if (!address) return;
    setPhase({ at: "making" });
    const r = await fetch("/api/telegram/link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address }) })
      .then((x) => x.json())
      .catch(() => null);
    if (r?.state === "ready") {
      setNow(Date.now());
      setPhase({ at: "ready", link: r as Link });
    } else if (r?.state === "off") setPhase({ at: "off" });
    else setPhase({ at: "error", text: r?.state === "limit" ? "Too many links from this network in the last hour. Try again later." : "Couldn't make a link right now. Try again in a moment." });
  };

  const left = phase.at === "ready" && now ? Math.max(0, Math.ceil((phase.link.expiresAt - now) / 1000)) : null;

  return (
    <section id="telegram" aria-labelledby="telegram-h" className="flex flex-col gap-3 rounded-lg border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="telegram-h" className="font-medium">
            Telegram
          </h2>
          <p className="mt-0.5 max-w-[60ch] text-sm text-ink-2">
            A message when a rule acts, skips or fails, with its three transactions. Read-only: the bot can&apos;t act on your positions.
          </p>
        </div>
        {off ? (
          <span className="max-w-[34ch] text-right text-sm text-ink-3">{IS_TESTNET ? "Not switched on for this app yet" : `${MODE_NAME}'s alerts bot isn't connected yet`}</span>
        ) : !address ? (
          <Button variant="outline" size="sm" onClick={() => (IS_TESTNET ? wayIn.open({ action: "turn on Telegram alerts" }) : wayIn.connectOwn())}>
            Connect a wallet
          </Button>
        ) : phase.at === "linked" || (linkedBot && phase.at === "idle") ? (
          <span className="flex items-center gap-2 text-sm text-up">
            <CheckIcon className="size-4" /> On for {shortHash(address)} ·{" "}
            <a href={`https://t.me/${phase.at === "linked" ? phase.bot : linkedBot}?start=settings`} target="_blank" rel="noreferrer" className="text-signal-ink hover:underline">
              Manage it in Telegram
            </a>
          </span>
        ) : (
          <Button size="sm" onClick={make} disabled={phase.at === "making" || phase.at === "ready"}>
            {phase.at === "making" ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <SendIcon data-icon="inline-start" />}
            Get alerts in Telegram
          </Button>
        )}
      </div>
      {phase.at === "ready" && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted/40 p-3 text-sm">
          <Button size="sm" asChild>
            <a href={phase.link.url} target="_blank" rel="noreferrer">
              Open Telegram and press Start
            </a>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigator.clipboard.writeText(phase.link.url).then(() => toast.success("Link copied"))}
          >
            <CopyIcon data-icon="inline-start" /> Copy link
          </Button>
          <span className="flex items-center gap-1.5 text-xs text-ink-3 num">
            <Loader2Icon className="size-3 animate-spin" /> Waiting for Start in Telegram{left != null ? ` · the link works for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : ""}
          </span>
        </div>
      )}
      {phase.at === "off" && <p className="text-sm text-ink-3">Telegram alerts aren&apos;t switched on for this app yet.</p>}
      {phase.at === "error" && <p className="text-sm text-down">{phase.text}</p>}
    </section>
  );
}
