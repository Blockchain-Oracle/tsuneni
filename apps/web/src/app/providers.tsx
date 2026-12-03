"use client";
import { captureJudge } from "@/lib/judge";

import { RainbowKitProvider, darkTheme, lightTheme } from "@rainbow-me/rainbowkit";
import "@rainbow-me/rainbowkit/styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider, useTheme } from "next-themes";
import { type ReactNode, useEffect, useState } from "react";
import { WagmiProvider } from "wagmi";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PaletteProvider } from "@/features/palette/command-palette";
import { WayInProvider } from "@/features/try/way-in";
import { wagmiConfig } from "@/lib/wagmi";
import { useMounted } from "@/hooks/use-mounted";

/** RainbowKit themed to our tokens: ink primary, 8 px controls, our font. */
function Wallets({ children }: { children: ReactNode }) {
  const { resolvedTheme } = useTheme();
  const mounted = useMounted();
  const base = { borderRadius: "small" as const, fontStack: "system" as const, overlayBlur: "small" as const };
  const theme =
    mounted && resolvedTheme === "dark"
      ? darkTheme({ ...base, accentColor: "#f2efe8", accentColorForeground: "#11100e" })
      : lightTheme({ ...base, accentColor: "#16140f", accentColorForeground: "#f5f3ee" });
  theme.fonts.body = "var(--font-instrument), ui-sans-serif, system-ui, sans-serif";
  return (
    <RainbowKitProvider theme={theme} modalSize="compact" appInfo={{ appName: "Tsuneni" }}>
      {children}
    </RainbowKitProvider>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  // a judge link's code, kept before any redirect drops it from the URL
  useEffect(() => captureJudge(), []);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 10_000, refetchOnWindowFocus: true, retry: 2 } },
      }),
  );
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <WagmiProvider config={wagmiConfig}>
        <QueryClientProvider client={queryClient}>
          <Wallets>
            <TooltipProvider delayDuration={200}>
              <WayInProvider>
                <PaletteProvider>{children}</PaletteProvider>
              </WayInProvider>
              <Toaster position="bottom-right" />
            </TooltipProvider>
          </Wallets>
        </QueryClientProvider>
      </WagmiProvider>
    </ThemeProvider>
  );
}
