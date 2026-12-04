import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Suspense } from "react";
import { BottomTabs } from "@/components/shell/bottom-tabs";
import { OfflineBanner } from "@/components/shell/offline-banner";
import { StatusBar } from "@/components/shell/status-bar";
import { TestnetStrip, TopBar, TopBarFrame } from "@/components/shell/top-bar";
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
          <div className="flex min-h-dvh flex-col">
            {/* the mode stays in view: the strip, the offline line and the bar scroll as one sticky block */}
            <div className="sticky top-0 z-40">
              <TestnetStrip />
              <OfflineBanner />
              <Suspense fallback={<TopBarFrame />}>
                <TopBar />
              </Suspense>
            </div>
            <main className="mx-auto w-full max-w-[1240px] flex-1 px-4 pt-6 pb-24 lg:pb-16 md:px-6 md:pt-8">{children}</main>
            <Suspense>
              <StatusBar />
            </Suspense>
            <Suspense>
              <BottomTabs />
            </Suspense>
          </div>
          <Suspense>
            <ProofSheet />
          </Suspense>
        </Providers>
      </body>
    </html>
  );
}
