// Tsuneni as an MCP server: what an AI app (Claude, ChatGPT, VS Code, Cursor, Goose; text in Claude Code, Codex and
// Gemini CLI) can ask, and the card it draws for each answer. One server per request (stateless), built for the app
// origin the request came to. It reads, drafts and builds unsigned transactions; it never signs or holds a key.
import { createHash } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { IS_TESTNET, MODE, MODE_NAME, chainList } from "@/modes/testnet";
import { CARD_SHELL, CARD_VERSION } from "./generated/card";
import { NotFound, activityData, followingData, leaderData, leadersData, loopData, positionData, positionsData, rulesData, whyData } from "./data";
import { forward } from "./forward";
import { ruleData } from "./rule";
import { activityText, followingText, leaderText, leadersText, loopText, positionText, positionsText, ruleText, rulesText, whyText } from "./text";
import type { CardData } from "./views";

/** Hosts cache a card by its URI: a card that reads a different shape gets a new one. */
export const CARD_URI = "ui://tsuneni/card-v1.html";
const CARD_META = { ui: { resourceUri: CARD_URI }, "ui/resourceUri": CARD_URI, "openai/outputTemplate": CARD_URI };
const MCP_APP_MIME = "text/html;profile=mcp-app";
const FONTS = ["https://fonts.googleapis.com", "https://fonts.gstatic.com"];

const chains = chainList.map((c) => `"${c.key}" (${c.name})`).join(" or ");

const INSTRUCTIONS = [
  `Tsuneni (${MODE_NAME}): your own rules on your Uniswap v4 positions, run on-chain by Reactive Network about a second after the swap that triggers them, with no bot, no backend and no operator holding the position. Positions stay in the owner's wallet.`,
  "Rules: Follow the price (re-range when the price leaves the range), Close at a price (stop-loss, take-profit, or whichever comes first), Trailing close, Collect or compound fees on a schedule. More (orders, Move it across chains, Keep a mix) are set up in the app.",
  "Flow: tsuneni_positions (pass the person's wallet address; without one it shows Tsuneni's demo wallet, and says so) → tsuneni_position for one position's rules and its latest actions, each with its three transactions (the swap, Reactive's reaction, the callback) → tsuneni_set_rule to draft a rule.",
  "tsuneni_set_rule never signs: it returns the rule in words, a link that opens it filled in inside Tsuneni (the person reviews and signs there with their own wallet), and, with `owner`, the unsigned transactions for that wallet. Keep each step's gas limit: it has headroom for the Executor's own calls.",
  IS_TESTNET ? "tsuneni_live_loop shows a rule firing for real: its card's Run it now presses the loop from the person's own browser, and the three transactions appear within a few seconds." : "",
  "Copy trading: tsuneni_following shows whom a wallet follows and its latest copies (each with the leader's transaction, Reactive's reaction and the copy); tsuneni_leader shows a wallet as a leader (its followers, what it did lately, how the copies went) and a link that opens Copy trades for it inside Tsuneni, where the follower signs. tsuneni_leaders is the board to pick one from: top LPs by PnL to date, top traders by a window's PnL at today's price.",
  "tsuneni_why_omni gives the measured latency, a polling bot beside it, and what a slower stop costs in ETH's own price history.",
  `Chains: ${chains}. Pass mode "${MODE === "testnet" ? "mainnet" : "testnet"}" to ask the other Tsuneni; it answers only once that one is live.`,
  "When a card shows, point the person to it instead of repeating it. Never ask anyone for a seed phrase or a private key.",
]
  .filter(Boolean)
  .join("\n\n");

const modeArg = z.enum(["testnet", "mainnet"]).optional().describe(`Which Tsuneni to ask; this one (${MODE}) when left out`);
const chainArg = z.string().describe(`The position's chain: ${chains}, or its chain id`);
const tokenArg = z.string().regex(/^\d{1,78}$/).describe("The position's NFT id (tokenId), e.g. 34622");

function chainIdOf(arg: string): number | null {
  const a = arg.trim().toLowerCase();
  const byKey = chainList.find((c) => c.key === a || c.name.toLowerCase() === a || String(c.id) === a || c.name.toLowerCase().startsWith(a));
  return byKey?.id ?? null;
}

function answer(data: CardData, text: string) {
  return { content: [{ type: "text" as const, text }], structuredContent: data as unknown as Record<string, unknown> };
}
function failure(text: string) {
  return { content: [{ type: "text" as const, text }], isError: true };
}
function failed(e: unknown) {
  if (e instanceof NotFound) return failure(e.message);
  console.warn("[mcp]", e instanceof Error ? e.message : e);
  return failure("Tsuneni couldn't read that right now (a chain or the index didn't answer). Try again in a moment.");
}

/** Claude draws every card from one sandbox origin named after the connector, so a card's storage survives. */
const claudeDomain = (connector: string) => `${createHash("sha256").update(connector).digest("hex").slice(0, 32)}.claudemcpcontent.com`;

export function createTsuneniServer(app: string, forClaude: boolean): McpServer {
  const server = new McpServer(
    {
      name: "tsuneni",
      title: "Tsuneni",
      version: "1.0.0",
      websiteUrl: app,
      icons: [{ src: `${app}/icon.svg`, mimeType: "image/svg+xml", sizes: ["any"] }],
    },
    { instructions: INSTRUCTIONS },
  );

  const shell = CARD_SHELL.replace("__CARD_SRC__", `${app}/mcp-card/card.js?v=${CARD_VERSION}`)
    .replaceAll("__APP__", app)
    .replace("__CARD_CONFIG__", JSON.stringify({ app, mode: MODE }).replace(/</g, "\\u003c"));
  server.registerResource(
    "tsuneni-card",
    CARD_URI,
    { title: "Tsuneni card", description: "Positions, rules and their proof, a rule to review, and the live loop, drawn in Tsuneni's own look", mimeType: MCP_APP_MIME },
    async (uri) => {
      const ui: Record<string, unknown> = {
        prefersBorder: false,
        csp: { connectDomains: [app], resourceDomains: [app, ...FONTS] },
        permissions: { clipboardWrite: {} },
      };
      if (forClaude) ui.domain = claudeDomain(`${app}/mcp`);
      return { contents: [{ uri: uri.href, mimeType: MCP_APP_MIME, text: shell, _meta: { ui } }] };
    },
  );

  server.registerTool(
    "tsuneni_positions",
    {
      title: "Positions and their rules",
      description:
        "A wallet's Uniswap v4 positions on both chains: in or out of range, value, and each rule in plain words with its state and next trigger. Without an address: Tsuneni's demo wallet (the answer says so).",
      inputSchema: z.object({
        address: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional().describe("The wallet (0x…)"),
        limit: z.number().int().min(1).max(40).optional().describe("How many positions to list (default 8; the summary always counts them all)"),
        mode: modeArg,
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: CARD_META,
    },
    async (args) => {
      if (args.mode && args.mode !== MODE) return forward("tsuneni_positions", args);
      try {
        const d = await positionsData(args.address, app, args.limit);
        return answer(d, positionsText(d));
      } catch (e) {
        return failed(e);
      }
    },
  );

  server.registerTool(
    "tsuneni_position",
    {
      title: "One position, its rules and their proof",
      description:
        "One position: price against its range, every rule with its state and next trigger, and its latest actions, each with the swap that triggered it, Reactive's reaction and the callback (explorer links) and the measured latency.",
      inputSchema: z.object({ chain: chainArg, tokenId: tokenArg, mode: modeArg }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: CARD_META,
    },
    async (args) => {
      if (args.mode && args.mode !== MODE) return forward("tsuneni_position", args);
      const chainId = chainIdOf(args.chain);
      if (!chainId) return failure(`Tsuneni on ${MODE_NAME} runs on ${chains}.`);
      try {
        const d = await positionData(chainId, args.tokenId, app);
        return answer(d, positionText(d));
      } catch (e) {
        return failed(e);
      }
    },
  );

  server.registerTool(
    "tsuneni_set_rule",
    {
      title: "Draft a rule",
      description:
        "Draft a rule on a position and check it the way Tsuneni's Add rule does. Kinds: keep (Follow the price, optional stop-loss beside it), exit (falls to and/or rises to a price; prices in the quote token, e.g. USDC per WETH), trailing (exit if the price turns trailPct from its best), fees (collect or compound every N hours). Returns the rule in words and a link that opens it filled in inside Tsuneni to sign. With owner: that wallet's unsigned transactions (allow once, then save with its gas budget). Nothing moves until the owner signs.",
      inputSchema: z.object({
        chain: chainArg,
        tokenId: tokenArg,
        kind: z.enum(["keep", "exit", "trailing", "fees"]),
        fallsTo: z.number().positive().optional().describe("exit: sell if the price falls to this"),
        risesTo: z.number().positive().optional().describe("exit: sell if the price rises to this"),
        payout: z.enum(["both", "quote", "base"]).optional().describe("exit, trailing: pay out in both tokens (default), the quote token (e.g. USDC) or the base (e.g. WETH)"),
        bufferPct: z.number().min(0).max(20).optional().describe("keep: how far past an edge, in %, before it re-ranges (default 0)"),
        swapFree: z.boolean().optional().describe("keep: re-range without a swap (the new range takes the tokens as they are); default centres the new range on the price with one swap"),
        stopAt: z.number().positive().optional().describe("keep: also save a stop-loss at this price, in the same transaction"),
        trailPct: z.number().min(0.1).max(50).optional().describe("trailing: the turn from its best, in % (default 3)"),
        feeMode: z.enum(["collect", "compound"]).optional().describe("fees: collect to the wallet (default) or compound into the position"),
        everyHours: z.number().min(1 / 60).max(24 * 30).optional().describe("fees: how often, in hours (default 1)"),
        minFees: z.number().positive().optional().describe("fees: act only when the fees are worth at least this much, in the quote token"),
        owner: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional().describe("The owner's wallet: returns its unsigned transactions"),
        mode: modeArg,
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: CARD_META,
    },
    async (args) => {
      if (args.mode && args.mode !== MODE) return forward("tsuneni_set_rule", args);
      const chainId = chainIdOf(args.chain);
      if (!chainId) return failure(`Tsuneni on ${MODE_NAME} runs on ${chains}.`);
      try {
        const d = await ruleData({ ...args, chainId }, app);
        return answer(d, ruleText(d));
      } catch (e) {
        return failed(e);
      }
    },
  );

  if (IS_TESTNET) {
    server.registerTool(
      "tsuneni_live_loop",
      {
        title: "Watch a rule fire",
        description:
          "Tsuneni's live loop on Testnet: a Follow the price rule on a demo position that anyone can set off. Shows today's state and the latest press with its three transactions; the card's Run it now presses it from the person's own browser (a few presses a day each).",
        inputSchema: z.object({}),
        annotations: { readOnlyHint: true, openWorldHint: true },
        _meta: CARD_META,
      },
      async () => {
        try {
          const d = await loopData(app);
          return answer(d, loopText(d));
        } catch (e) {
          return failed(e);
        }
      },
    );
  }

  server.registerTool(
    "tsuneni_rules",
    {
      title: "A wallet's rules",
      description: "Every rule of a wallet that still acts or needs it (on positions, and token orders), in plain words with its state and next trigger, what needs the owner first.",
      inputSchema: z.object({ address: z.string().regex(/^0x[0-9a-fA-F]{40}$/).describe("The wallet (0x…)"), mode: modeArg }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      if (args.mode && args.mode !== MODE) return forward("tsuneni_rules", args);
      try {
        const d = await rulesData(args.address, app);
        return answer(d as unknown as CardData, rulesText(d));
      } catch (e) {
        return failed(e);
      }
    },
  );

  server.registerTool(
    "tsuneni_activity",
    {
      title: "What a wallet's rules did",
      description: "The latest actions of a wallet's rules, newest first: what each did or why it skipped, the latency from the swap to the callback, and the swap, Reactive reaction and callback transactions.",
      inputSchema: z.object({ address: z.string().regex(/^0x[0-9a-fA-F]{40}$/).describe("The wallet (0x…)"), mode: modeArg }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      if (args.mode && args.mode !== MODE) return forward("tsuneni_activity", args);
      try {
        const d = await activityData(args.address, app);
        return answer(d as unknown as CardData, activityText(d));
      } catch (e) {
        return failed(e);
      }
    },
  );

  server.registerTool(
    "tsuneni_following",
    {
      title: "Whom a wallet follows, and its copies",
      description:
        "The wallets an address follows (copying their swaps or their positions), how each follow stands today, and its latest copies newest first: what each did or why it skipped, the time from the leader's transaction to the copy, and the leader's transaction, Reactive's reaction and the copy.",
      inputSchema: z.object({ address: z.string().regex(/^0x[0-9a-fA-F]{40}$/).describe("The follower's wallet (0x…)"), mode: modeArg }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      if (args.mode && args.mode !== MODE) return forward("tsuneni_following", args);
      try {
        const d = await followingData(args.address.toLowerCase(), app);
        return answer(d as unknown as CardData, followingText(d));
      } catch (e) {
        return failed(e);
      }
    },
  );

  server.registerTool(
    "tsuneni_leader",
    {
      title: "A wallet to follow",
      description: `A wallet as a leader: how many follow it, whether Reactive's Copier watches it, what it did lately and how the copies went, and a link that opens Copy trades for it inside Tsuneni (the follower picks swaps or positions, size and caps, and signs there).${IS_TESTNET ? " Without an address: Tsuneni's demo trader, which a follower can make trade from its page." : ""}`,
      inputSchema: z.object({ address: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional().describe("The wallet to follow (0x…)"), mode: modeArg }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      if (args.mode && args.mode !== MODE) return forward("tsuneni_leader", args);
      try {
        const d = await leaderData(args.address, app);
        return answer(d as unknown as CardData, leaderText(d));
      } catch (e) {
        return failed(e);
      }
    },
  );

  server.registerTool(
    "tsuneni_leaders",
    {
      title: "Top LPs and traders",
      description:
        "Tsuneni's board of wallets to follow: LPs ranked by PnL to date (open positions at today's price, uncollected fees, withdrawals, minus deposits), or traders ranked by a window's swaps marked at today's price. Each row has the wallet's page, where Copy trades opens. Pass `me` to get that wallet's own place.",
      inputSchema: z.object({
        kind: z.enum(["lp", "trader"]).optional().describe("lp (liquidity providers, the default) or trader"),
        window: z.enum(["24h", "7d", "30d", "all"]).optional().describe("Traders only: the window of trades (7d when left out)"),
        chain: chainArg.optional(),
        me: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional().describe("A wallet (0x…) to find on the board"),
        mode: modeArg,
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      if (args.mode && args.mode !== MODE) return forward("tsuneni_leaders", args);
      const chainId = args.chain ? chainIdOf(args.chain) : null;
      if (args.chain && !chainId) return failure(`Unknown chain "${args.chain}". Use ${chains}.`);
      try {
        const d = await leadersData(args.kind ?? "lp", args.window ?? "7d", chainId, args.me, app);
        return { content: [{ type: "text" as const, text: leadersText(d) }], structuredContent: d as unknown as Record<string, unknown> };
      } catch (e) {
        return failed(e);
      }
    },
  );

  server.registerTool(
    "tsuneni_why_omni",
    {
      title: "Why it needs Reactive Omni",
      description: "The measured latency from a swap to the rule's callback, a polling bot on the same swaps, and what each second of waiting costs a stop-loss in 30 days of ETH's 1-second prices.",
      inputSchema: z.object({ mode: modeArg }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      if (args.mode && args.mode !== MODE) return forward("tsuneni_why_omni", args);
      try {
        const d = await whyData(app);
        return answer(d, whyText(d));
      } catch (e) {
        return failed(e);
      }
    },
  );

  return server;
}
