// The in-chat card's code (card.js), loaded by the card's page inside the chat app's sandbox. Open to every origin,
// because the sandbox's origin is the chat app's. card.js's URL carries the build's version, so it caches for a year.
// Next's own compression gzips it on the way out (most of it is the MCP Apps SDK's schema library).
import { CARD_FILES, CARD_VERSION } from "@/mcp/generated/card";

export async function GET(request: Request, ctx: RouteContext<"/mcp-card/[file]">) {
  const { file } = await ctx.params;
  const code = Object.hasOwn(CARD_FILES, file) ? CARD_FILES[file] : undefined;
  if (code === undefined) return new Response("Not found", { status: 404 });
  const versioned = new URL(request.url).searchParams.get("v") === CARD_VERSION;
  return new Response(code, {
    headers: {
      "content-type": "text/javascript; charset=utf-8",
      "access-control-allow-origin": "*",
      "cache-control": versioned ? "public, max-age=31536000, immutable" : "public, max-age=60",
    },
  });
}
