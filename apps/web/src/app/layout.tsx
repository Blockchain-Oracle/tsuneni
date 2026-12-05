import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Suspense } from "react";
import { Header, HeaderFrame } from "@/components/shell/header";
import { OfflineBanner, TestnetBanner } from "@/components/shell/offline-banner";
import { AskPanel } from "@/features/agent/ask-panel";
import { ProofSheet } from "@/features/proof/proof-sheet";
import { MODE_SCRIPT } from "@/modes/mode-script";
import { Providers } from "./providers";
import "./globals.css";

// Inter, variable, for everything: text at 485, emphasis at 535, figures tabular (theme.css). Hashes use the system's
// monospace through .font-code, so no second family loads.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Tsuneni", template: "%s · Tsuneni" },
  description: "Your own rules for your Uniswap positions, run on-chain by Reactive in about a second. No bot, no backend, no operator holding your position.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#131313" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* hides the page until the browser's mode is applied, when it wants the other one (src/modes/mode-root.tsx) */}
        <script dangerouslySetInnerHTML={{ __html: MODE_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <Providers>
          {/* the page: the Ask panel, open from a 1025 px window, stands beside it and body narrows (globals.css) */}
          <div className="flex min-h-dvh flex-col">
            <Suspense fallback={<HeaderFrame />}>
              <Header />
            </Suspense>
            <TestnetBanner />
            <OfflineBanner />
            {/* 1200 px of content with 16 px gutters (24 from 768 px); no footer in the app, as in the reference */}
            <main className="mx-auto w-full max-w-[1232px] flex-1 px-4 pt-4 pb-16 md:px-6 md:pt-6">{children}</main>
          </div>
          <Suspense>
            <ProofSheet />
          </Suspense>
          <Suspense>
            <AskPanel />
          </Suspense>
        </Providers>
      </body>
    </html>
  );
}
