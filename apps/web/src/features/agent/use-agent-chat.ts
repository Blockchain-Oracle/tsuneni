"use client";
// The Ask panel's conversation: AI SDK's useChat against /api/agent on this mode's deployment, the page and wallet sent
// with each turn as data, and the last 30 messages kept in this browser per mode and wallet (the server keeps none).
// The plan card answers ask_to_approve with addToolOutput; sendAutomaticallyWhen then lets the agent say one line,
// once per click.
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from "ai";
import { useEffect, useMemo } from "react";
import { isTestWallet } from "@/features/try/way-in";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useMode } from "@/modes/mode-root";
import { originOf } from "@/modes/mode-link";
import type { PageContext } from "./ask-context";

const KEEP = 30;
export type AgentError = { error: "offline" | "cap" | "busy" | "bad" | "network"; message: string; retryIn?: number };

/** A failed turn, as the panel shows it: the route's own words when it answered, else the network. */
export function readError(e: Error | undefined): AgentError | null {
  if (!e) return null;
  try {
    const j = JSON.parse(e.message) as AgentError;
    if (j && typeof j.message === "string") return j;
  } catch {}
  return { error: "network", message: "The assistant couldn't be reached. Check your connection and try again." };
}

/** What each turn sends about the page and the wallet, kept current by the panel. */
const live: { page: PageContext | null; address: string | undefined; test: boolean; voice: boolean } = { page: null, address: undefined, test: false, voice: false };

const storeKey = (mode: string, who: string | undefined) => `tsuneni.ask.${mode}.${who?.toLowerCase() ?? "nobody"}`;
function load(key: string): UIMessage[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as UIMessage[]) : [];
  } catch {
    return [];
  }
}

export function useAgentChat(page: PageContext, voice: boolean) {
  const { mode } = useMode();
  const { address, connector } = useConnectedWallet();
  const key = storeKey(mode, address);
  // the latest context, read when a turn is sent (the transport is made once per mode; one panel, so one context)
  useEffect(() => {
    live.page = page;
    live.address = address;
    live.test = isTestWallet(connector);
    live.voice = voice;
  });

  const transport = useMemo(
    () =>
      new DefaultChatTransport<UIMessage>({
        api: `${originOf(mode)}/api/agent`,
        prepareSendMessagesRequest: ({ messages }) => {
          const p = live.page;
          const where = p && { path: p.path, chain: p.chain, poolId: p.poolId, tokenId: p.tokenId, address: p.address };
          return { body: { messages, context: { page: where, owner: live.address, testWallet: live.test }, voice: live.voice } };
        },
        fetch: async (input, init) => {
          const res = await fetch(input, init);
          if (!res.ok) {
            const body = (await res.json().catch(() => null)) as AgentError | null;
            throw new Error(JSON.stringify(body ?? { error: "network", message: "The assistant couldn't answer just now." }));
          }
          return res;
        },
      }),
    [mode],
  );

  // useMemo, not an effect: the first render must already hold the stored conversation (useChat reads `messages` once per id)
  const initial = useMemo(() => (typeof window === "undefined" ? [] : load(key)), [key]);
  const chat = useChat({ id: key, messages: initial, transport, sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls });

  // keep the newest messages once a turn settles (never mid-stream: a half message would be stored)
  useEffect(() => {
    if (chat.status === "streaming" || chat.status === "submitted") return;
    try {
      if (chat.messages.length) localStorage.setItem(key, JSON.stringify(chat.messages.slice(-KEEP)));
      else localStorage.removeItem(key);
    } catch {}
  }, [chat.messages, chat.status, key]);

  return { ...chat, owner: address, clear: () => chat.setMessages([]) };
}
