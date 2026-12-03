import { ogImage } from "@/lib/og"
import { SITE } from "@/lib/site"

export const revalidate = false

/** The home page's link preview, drawn at build time. */
export async function GET() {
  return ogImage({ kicker: "常に · always", title: SITE.tagline, description: SITE.motto })
}
