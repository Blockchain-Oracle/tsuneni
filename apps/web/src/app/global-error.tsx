"use client";
// The last net: the root layout itself failed, so no shell, fonts or theme. Kept plain and on-brand in words.
import { isStaleBuild, useReloadOnStaleBuild } from "@/lib/stale-build";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useReloadOnStaleBuild(error);
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#11100e", color: "#f2efe8", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <p style={{ fontSize: 20, fontWeight: 600, margin: "0 0 8px" }}>{isStaleBuild(error) ? "Tsuneni was just updated" : "Tsuneni couldn't load"}</p>
          <p style={{ color: "#aba698", margin: "0 0 20px", lineHeight: 1.5 }}>Your positions and rules are on-chain and unaffected; the Watcher keeps running.</p>
          <button type="button" onClick={() => (isStaleBuild(error) ? window.location.reload() : reset())} style={{ background: "#f2efe8", color: "#11100e", border: 0, borderRadius: 8, padding: "10px 16px", fontWeight: 600, cursor: "pointer" }}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
