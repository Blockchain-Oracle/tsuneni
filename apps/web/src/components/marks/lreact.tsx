import { IS_TESTNET } from "@/modes/testnet";

/** The Watcher's fuel: "lREACT" (Lasna's test REACT) on Testnet, the l in JetBrains Mono, whose l has a tail, so it
 *  never reads as "IREACT"; REACT on Mainnet. */
export function LReact() {
  if (!IS_TESTNET) return <span>REACT</span>;
  return (
    <span aria-label="lREACT">
      <span className="font-mono">l</span>REACT
    </span>
  );
}
