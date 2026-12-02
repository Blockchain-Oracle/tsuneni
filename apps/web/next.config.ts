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
