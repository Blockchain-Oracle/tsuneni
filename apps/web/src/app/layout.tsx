import type { Metadata, Viewport } from "next";
import { Instrument_Sans, JetBrains_Mono } from "next/font/google";
import { Suspense } from "react";
import { BottomTabs } from "@/components/shell/bottom-tabs";
import { OfflineBanner } from "@/components/shell/offline-banner";
import { StatusBar } from "@/components/shell/status-bar";
import { TestnetStrip, TopBar, TopBarFrame } from "@/components/shell/top-bar";
import { ProofSheet } from "@/features/proof/proof-sheet";
import { Providers } from "./providers";
import "./globals.css";

// Instrument Sans for UI and every number (tabular figures on request, a width axis for display numerals);
// JetBrains Mono for hashes, addresses and ticks (slashed zero). context/design/DESIGN.md §Type.
const instrument = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", axes: ["wdth"], display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Tsuneni", template: "%s · Tsuneni" },
  description: "Your own rules for your Uniswap positions, run on-chain by Reactive in about a second. No bot, no backend, no operator holding your position.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f3ee" },
    { media: "(prefers-color-scheme: dark)", color: "#11100e" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${instrument.variable} ${jetbrains.variable} h-full antialiased`} suppressHydrationWarning>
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
            <main className="mx-auto w-full max-w-[1240px] flex-1 px-4 pt-6 pb-24 sm:pb-16 md:px-6 md:pt-8">{children}</main>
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
