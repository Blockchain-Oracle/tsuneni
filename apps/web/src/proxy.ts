// One origin for both modes: the Mainnet deployment sends page views to the app's domain in Mainnet mode, keeping the
// path and query (the browser keeps the fragment). Its /mcp, the card's files and its API stay here, so AI apps
// already pointed at the Mainnet connector keep working. The Testnet deployment serves both modes; a page view that
// reaches it on the server's own name (sslip.io, the address before 5 Dec) moves to the app's domain, so a link sent
// before the move (a Telegram button, a QR code, a bookmark) opens on tsuneni.xyz.
import { type NextRequest, NextResponse } from "next/server";

const HOME = process.env.NEXT_PUBLIC_MODE === "mainnet" ? (process.env.NEXT_PUBLIC_OTHER_MODE_URL ?? "").replace(/\/$/, "") : "";
/** The app's domain, where the server's old names send page views. */
const DOMAIN = "https://tsuneni.xyz";

export function proxy(request: NextRequest) {
  if (request.method !== "GET") return NextResponse.next();
  const path = request.nextUrl.pathname + request.nextUrl.search;
  if (HOME) {
    const to = new URL(path, HOME);
    to.searchParams.set("mode", "mainnet");
    return NextResponse.redirect(to, 307); // temporary: browsers keep no permanent redirect if the domains change
  }
  if ((request.headers.get("host") ?? "").endsWith(".sslip.io")) return NextResponse.redirect(new URL(path, DOMAIN), 307);
  return NextResponse.next();
}

export const config = {
  // pages only: not the AI connector, its card, the API, Next's own files or anything with an extension
  matcher: ["/((?!api|mcp|mcp-card|_next|.*\\.[a-z0-9]+$).*)"],
};
