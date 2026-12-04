"use client";
// What to do when a ticket asks for more of a token than the wallet holds, shown after the amount card's "More than
// your …": wrap ETH into WETH when the wallet has that ETH, swap the pool's other token for it when it holds some, and
// on Testnet get test funds when it holds neither. Wrap and test funds open here in a dialog; a swap opens Trade's
// Swap tab on the side that buys the token.
import { type ReactNode, useState } from "react";
import type { Address } from "viem";
import { useBalance } from "wagmi";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WrapDialog } from "@/features/tokens/wrap-dialog";
import { FundsChecklist } from "@/features/try/funds-checklist";
import { IS_TESTNET, type Token } from "@/modes/testnet";
import { type Pair, tradeHref } from "./pairs";
import { useTokenBalance } from "./use-balance";

/** A way out of a shortfall: a link, or an action that opens a dialog here. */
export type AmountFix = { label: string; href?: string; onClick?: () => void };

const same = (a: Token, b: Token) => a.address.toLowerCase() === b.address.toLowerCase();

export function useShortfall({
  pair,
  token,
  need,
  balance,
  owner,
  testWallet,
  offerSwap = true,
}: {
  pair: Pair;
  /** the token the ticket spends */
  token: Token;
  /** what it asks for (raw); 0n when nothing is typed */
  need: bigint;
  /** the wallet's balance of `token` (raw), undefined while read */
  balance: bigint | undefined;
  owner: Address | undefined;
  testWallet: boolean;
  /** off on the Swap tab itself, where flipping the two tokens is the swap */
  offerSwap?: boolean;
}): { fix: AmountFix | null; dialogs: ReactNode } {
  const { chain, frame } = pair;
  const [wrapping, setWrapping] = useState(false);
  const [funding, setFunding] = useState(false);
  const short = !!owner && balance != null && need > balance;
  const other = same(token, frame.base) ? frame.quote : frame.base;
  const otherBal = useTokenBalance(chain.id, other, short ? owner : undefined);
  const eth = useBalance({ address: owner, chainId: chain.id, query: { enabled: short && token.symbol === "WETH" } });

  let fix: AmountFix | null = null;
  if (short) {
    const gap = need - balance!;
    if (token.symbol === "WETH" && eth.data && eth.data.value > gap) fix = { label: "Wrap ETH", onClick: () => setWrapping(true) };
    else if (offerSwap && otherBal != null && otherBal > 0n)
      fix = { label: `Swap ${other.symbol} for ${token.symbol}`, href: tradeHref(pair, { tab: "swap", side: same(token, frame.base) ? "buy" : "sell" }) };
    else if (IS_TESTNET) fix = { label: "Get test funds", onClick: () => setFunding(true) };
  }

  const dialogs = (
    <>
      {wrapping && <WrapDialog chain={chain} direction="wrap" onClose={() => setWrapping(false)} />}
      {owner && (
        <Dialog open={funding} onOpenChange={setFunding}>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle>Get test funds</DialogTitle>
              <DialogDescription>Test ETH, WETH and USDC on Base Sepolia and Unichain Sepolia. Nothing here is real money.</DialogDescription>
            </DialogHeader>
            <FundsChecklist address={owner} testWallet={testWallet} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
  return { fix, dialogs };
}
