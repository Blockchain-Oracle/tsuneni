// The connector's Testnet ⇄ Mainnet toggle. Each mode is its own deployment (Reactive keeps mainnet and testnet chains
// apart), so a question for the other mode goes to that mode's own connector and its answer comes back as is: its
// card data carries its own app, chains and explorers. Until the other mode is live, it says so.
import { mainnetLive } from "@/modes/mainnet";
import { MODE, OTHER_MODE_URL } from "@/modes/testnet";

const otherName = MODE === "testnet" ? "Mainnet beta" : "Testnet";
const otherLive = () => !!OTHER_MODE_URL && (MODE === "mainnet" || mainnetLive);

type ToolResult = { content: { type: "text"; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

export async function forward(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  if (!otherLive()) {
    return {
      content: [{ type: "text", text: `Tsuneni's ${otherName} isn't live yet: its contracts aren't deployed. Ask this one (${MODE === "testnet" ? "Testnet" : "Mainnet beta"}) instead.` }],
      isError: true,
    };
  }
  const { mode: _drop, ...rest } = args;
  void _drop;
  try {
    const res = await fetch(`${OTHER_MODE_URL.replace(/\/$/, "")}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25", "user-agent": "tsuneni-mcp" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: rest } }),
      signal: AbortSignal.timeout(25_000),
      cache: "no-store",
      redirect: "error",
    });
    const text = await res.text();
    // JSON, or one server-sent event, depending on what the other side chose
    const json = text.trimStart().startsWith("{") ? text : (text.split("\n").filter((l) => l.startsWith("data: ")).at(-1)?.slice(6) ?? "");
    const body = JSON.parse(json || "null") as { result?: ToolResult; error?: { message?: string } } | null;
    if (!body?.result) throw new Error(body?.error?.message ?? `answered ${res.status}`);
    return body.result;
  } catch (e) {
    console.warn("[mcp forward]", e instanceof Error ? e.message : e);
    return { content: [{ type: "text", text: `Tsuneni's ${otherName} didn't answer just now. Try again in a moment.` }], isError: true };
  }
}
