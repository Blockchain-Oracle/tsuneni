// wagmi's Base Account connector lazily imports @base-org/account, which pulls in @coinbase/cdp-sdk and its optional
// x402 payment packages; the bundler can't resolve those. Tsuneni doesn't offer the Base Account wallet (see
// lib/wagmi.ts), so next.config.ts aliases the package here: loading it throws, and nothing in the app loads it.
throw new Error("The Base Account wallet isn't offered in Tsuneni");
export {};
