import type { Metadata, Viewport } from "next"
import { Instrument_Sans, JetBrains_Mono } from "next/font/google"
import { Provider } from "@/components/provider"
import { SITE } from "@/lib/site"
import "./global.css"

// The app's faces (apps/web/src/app/layout.tsx): Instrument Sans for everything, JetBrains Mono for
// hashes, addresses and code.
const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", axes: ["wdth"], display: "swap" })
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" })

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name} — ${SITE.tagline}`, template: `%s · ${SITE.title}` },
  description: SITE.description,
  applicationName: SITE.title,
  openGraph: { siteName: SITE.title, type: "website", images: [{ url: "/og/home.png", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image" },
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F3EE" },
    { media: "(prefers-color-scheme: dark)", color: "#11100E" },
  ],
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} font-sans`} suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <Provider>{children}</Provider>
      </body>
    </html>
  )
}
