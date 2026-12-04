import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // a self-contained server for the Docker image; traced from the monorepo root so packages/shared comes along
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  cacheComponents: true,
  // no dev badge: it covers the corner of every review capture
  devIndicators: false,
  partialPrefetching: true,
  // every old path keeps working (links in the docs, the bot, the AI connector and people's bookmarks); the query
  // comes along and the browser keeps the fragment
  async redirects() {
    return [
      { source: "/account/:address", destination: "/portfolio/:address", permanent: false },
      { source: "/position/:chain/:id", destination: "/positions/v4/:chain/:id", permanent: false },
      { source: "/pool/:chain/:id", destination: "/explore/pools/:chain/:id", permanent: false },
      { source: "/pools", destination: "/explore/pools", permanent: false },
      { source: "/token/:chain/:token", destination: "/explore/tokens/:chain/:token", permanent: false },
      { source: "/leaders", destination: "/copy", permanent: false },
      // the reference's trading paths open Trade's tabs (any ?chain=&pool= carries over)
      { source: "/swap", destination: "/trade?tab=swap", permanent: false },
      { source: "/limit", destination: "/trade?tab=order", permanent: false },
    ];
  },
  turbopack: {
    // Base Account isn't offered: see src/lib/stubs/base-account.ts
    resolveAlias: { "@base-org/account": "./src/lib/stubs/base-account.ts" },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
