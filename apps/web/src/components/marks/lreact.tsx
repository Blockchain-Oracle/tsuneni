import { IS_TESTNET } from "@/modes/testnet";

/** The Watcher's fuel: "lREACT" (Lasna's test REACT) on Testnet, its l in the system monospace the app writes hashes
 *  in (font-code), whose l has a tail, so it never reads as "IREACT". Inter's l is a plain bar, and the Inter the app
 *  loads has no tailed alternate (cv05 does nothing there). REACT on Mainnet. */
export function LReact() {
  if (!IS_TESTNET) return <span>REACT</span>;
  return (
    <span aria-label="lREACT">
      <span className="font-code">l</span>REACT
    </span>
  );
}
