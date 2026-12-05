"use client";
import { captureJudge } from "@/lib/judge";

import { ThemeProvider } from "next-themes";
import { type ReactNode, useEffect } from "react";
import { WagmiProvider } from "wagmi";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AskProvider } from "@/features/agent/ask-context";
import { PaletteProvider } from "@/features/palette/command-palette";
import { SwitchArrival, WayInProvider } from "@/features/try/way-in";
import { wagmiConfig } from "@/lib/wagmi";
import { ModeRoot } from "@/modes/mode-root";
import { isTestWallet } from "@/features/try/way-in";
import { NonUsGate } from "@/features/notices/non-us-gate";

/** The test wallet is Testnet's (Try): leaving Testnet disconnects it, so Mainnet never shows a test wallet as yours. */
async function leaveTestnet() {
  const { disconnect, getAccount } = await import("wagmi/actions");
  if (isTestWallet(getAccount(wagmiConfig).connector)) await disconnect(wagmiConfig);
}

export function Providers({ children }: { children: ReactNode }) {
  // a judge link's code, kept before any redirect drops it from the URL
  useEffect(() => captureJudge(), []);
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <WagmiProvider config={wagmiConfig}>
        <ModeRoot onLeaveTestnet={leaveTestnet}>
          <TooltipProvider delayDuration={200}>
            <WayInProvider>
              <SwitchArrival />
              <PaletteProvider>
                <AskProvider>{children}</AskProvider>
              </PaletteProvider>
            </WayInProvider>
            <NonUsGate />
            <Toaster />
          </TooltipProvider>
        </ModeRoot>
      </WagmiProvider>
    </ThemeProvider>
  );
}
