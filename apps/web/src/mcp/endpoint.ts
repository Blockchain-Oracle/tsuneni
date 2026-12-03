// The connector's endpoint (<app>/mcp, routed by app/mcp/route.ts): Tsuneni's MCP server over streamable HTTP,
// stateless (a fresh server per request), JSON answers. No sign-in and no cookies are read, so a page elsewhere can't
// borrow anyone's session through it: every tool reads public chain and index data or builds unsigned transactions.
import { createMcpHandler } from "@modelcontextprotocol/server";
import { connection } from "next/server";
import { createTsuneniServer } from "./server";

/** Browser-based hosts (inspectors, web apps) call this from other origins: safe, since nothing rides on cookies. */
export const CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, accept, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name, last-event-id",
  "access-control-expose-headers": "mcp-session-id, mcp-protocol-version, www-authenticate",
  "access-control-max-age": "86400",
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** The app's public origin: APP_URL when set, else what the proxy says the request came to. */
export function appOrigin(request: Request): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  const proto = request.headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto.split(",")[0]!.trim()}://${host.split(",")[0]!.trim()}`;
}

// A ceiling per caller before any work. Claude's and ChatGPT's tool calls come from their own servers, so many people
// share one address: the ceiling is generous, and nothing that costs fuel (the live loop) is a tool call.
const WINDOW_MS = 60_000;
const PER_MINUTE = 240;
const hits = new Map<string, number[]>();
function limited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5_000) for (const [k, v] of hits) if (!v.some((t) => now - t < WINDOW_MS)) hits.delete(k);
  return recent.length > PER_MINUTE;
}

async function serve(request: Request): Promise<Response> {
  await connection();
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (limited(ip)) {
    return Response.json({ jsonrpc: "2.0", error: { code: -32000, message: "Too many requests. Wait a minute." }, id: null }, { status: 429, headers: { "retry-after": "30" } });
  }
  const app = appOrigin(request);
  const forClaude = /claude|anthropic/i.test(request.headers.get("user-agent") ?? "");
  const handler = createMcpHandler(() => createTsuneniServer(app, forClaude), {
    responseMode: "json",
    onerror: (error) => console.warn("[mcp]", error.message),
  });
  return handler.fetch(request);
}

export async function handle(request: Request): Promise<Response> {
  try {
    return withCors(await serve(request));
  } catch (e) {
    console.error("[mcp] endpoint", e);
    return withCors(Response.json({ jsonrpc: "2.0", error: { code: -32603, message: "Tsuneni's connector hit an error. Try again." }, id: null }, { status: 500 }));
  }
}

export const preflight = () => new Response(null, { status: 204, headers: CORS });
