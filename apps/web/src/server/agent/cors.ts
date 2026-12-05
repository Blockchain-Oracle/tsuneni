// The agent's routes answer this deployment's pages and the other mode's (a browser switched to Mainnet on the
// Testnet app asks the Mainnet deployment, as the AI connector does: modes/mode-link.tsx originOf). Nothing rides on
// cookies; the limits and the day's spend ceiling are what protect the key.
const OTHER = (process.env.NEXT_PUBLIC_OTHER_MODE_URL ?? "").replace(/\/$/, "");

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin");
  if (!origin || !OTHER || origin !== OTHER) return {};
  return { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST, DELETE, OPTIONS", "access-control-allow-headers": "content-type", vary: "origin", "access-control-max-age": "600" };
}

export const preflight = (req: Request) => new Response(null, { status: 204, headers: corsHeaders(req) });

/** The same response with this request's CORS headers added. */
export function withCors(req: Request, res: Response): Response {
  const h = corsHeaders(req);
  for (const [k, v] of Object.entries(h)) res.headers.set(k, v);
  return res;
}
