// One origin for both modes: the Mainnet deployment sends page views to the app's domain in Mainnet mode, keeping the
// path and query (the browser keeps the fragment). Its /mcp, the card's files and its API stay here, so AI apps
// already pointed at the Mainnet connector keep working. The Testnet deployment, which serves both modes, passes
// everything through.
import { type NextRequest, NextResponse } from "next/server";

const HOME = process.env.NEXT_PUBLIC_MODE === "mainnet" ? (process.env.NEXT_PUBLIC_OTHER_MODE_URL ?? "").replace(/\/$/, "") : "";

export function proxy(request: NextRequest) {
  if (!HOME || request.method !== "GET") return NextResponse.next();
  const to = new URL(request.nextUrl.pathname + request.nextUrl.search, HOME);
  to.searchParams.set("mode", "mainnet");
  return NextResponse.redirect(to, 307); // temporary: browsers keep no permanent redirect if the domains change
}

export const config = {
  // pages only: not the AI connector, its card, the API, Next's own files or anything with an extension
  matcher: ["/((?!api|mcp|mcp-card|_next|.*\\.[a-z0-9]+$).*)"],
};
