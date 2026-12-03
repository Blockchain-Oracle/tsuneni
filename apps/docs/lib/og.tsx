import { ImageResponse } from "next/og"
import { OG, SITE } from "./site"

/*
 * Link previews in the app's look: near-black paper, ink title, one signal-blue line, the three dots of the proof
 * (swap · Reactive · callback). Drawn once at build with next/og's own font, so the build needs no network.
 */

const PAPER = "#11100E"
const INK = "#F2EFE8"
const MUTED = "#ABA698"
const SIGNAL = "#8197FF"
const SEAL = "#D9412A"

/** A preview card: a kicker (the section), the title, a line of description. */
export async function ogImage({ kicker, title, description }: { kicker: string; title: string; description?: string }) {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "64px 72px",
        background: PAPER,
        color: INK,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <div style={{ width: 46, height: 46, borderRadius: 8, background: SEAL, color: "#F5F3EE", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 30 }}>
          T
        </div>
        <span style={{ fontSize: 34, letterSpacing: -0.6, fontWeight: 600 }}>{SITE.name}</span>
        <span style={{ width: 2, height: 30, background: "#3B3833", margin: "0 6px" }} />
        <span style={{ fontSize: 24, color: MUTED }}>{kicker}</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 22, maxWidth: 960 }}>
        <span style={{ fontSize: title.length > 34 ? 66 : 80, lineHeight: 1.02, letterSpacing: -2, fontWeight: 600 }}>{title}</span>
        {description ? <span style={{ fontSize: 28, lineHeight: 1.3, color: MUTED }}>{description}</span> : null}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 24, color: MUTED }}>
        <span style={{ width: 14, height: 14, borderRadius: 99, background: SIGNAL }} />
        <span style={{ width: 14, height: 14, borderRadius: 99, background: SIGNAL }} />
        <span style={{ width: 14, height: 14, borderRadius: 99, background: SIGNAL }} />
        <span style={{ marginLeft: 8 }}>swap · Reactive · callback</span>
        <span style={{ marginLeft: "auto" }}>Built for the Reactive Omni Buildathon</span>
      </div>
    </div>,
    { ...OG },
  )
}
