"use client";
import { captureJudge } from "@/lib/judge";

import { RainbowKitProvider, darkTheme, lightTheme } from "@rainbow-me/rainbowkit";
import "@rainbow-me/rainbowkit/styles.css";
import { ThemeProvider, useTheme } from "next-themes";
import { type ReactNode, useEffect } from "react";
import { WagmiProvider } from "wagmi";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PaletteProvider } from "@/features/palette/command-palette";
import { SwitchArrival, WayInProvider } from "@/features/try/way-in";
import { wagmiConfig } from "@/lib/wagmi";
import { ModeRoot } from "@/modes/mode-root";
import { isTestWallet } from "@/features/try/way-in";
import { useMounted } from "@/hooks/use-mounted";

/** RainbowKit themed to our tokens: ink primary, 8 px controls, our font. */
function Wallets({ children }: { children: ReactNode }) {
  const { resolvedTheme } = useTheme();
  const mounted = useMounted();
  const base = { borderRadius: "small" as const, fontStack: "system" as const, overlayBlur: "small" as const };
  const theme =
    mounted && resolvedTheme === "dark"
      ? darkTheme({ ...base, accentColor: "#ff5b2e", accentColorForeground: "#0a0a0b" })
      : lightTheme({ ...base, accentColor: "#c93a12", accentColorForeground: "#ffffff" });
  theme.fonts.body = "var(--font-inter), ui-sans-serif, system-ui, sans-serif";
  return (
    <RainbowKitProvider theme={theme} modalSize="compact" appInfo={{ appName: "Tsuneni" }}>
      {children}
    </RainbowKitProvider>
  );
}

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
          <Wallets>
            <TooltipProvider delayDuration={200}>
              <WayInProvider>
                <SwitchArrival />
                <PaletteProvider>{children}</PaletteProvider>
              </WayInProvider>
              <Toaster />
            </TooltipProvider>
          </Wallets>
        </ModeRoot>
      </WagmiProvider>
    </ThemeProvider>
  );
}
