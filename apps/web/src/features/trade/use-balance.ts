"use client";
// A wallet's balance of one token on one chain, native ETH or an ERC-20, refreshed after each block's worth of time.
import { type Address, erc20Abi } from "viem";
import { useBalance, useReadContract } from "wagmi";
import type { ChainId, Token } from "@/modes/testnet";

export function useTokenBalance(chainId: ChainId, token: Token, owner: Address | undefined): bigint | undefined {
  const native = /^0x0{40}$/i.test(token.address);
  const eth = useBalance({ address: owner, chainId, query: { enabled: !!owner && native, refetchInterval: 8_000 } });
  const erc = useReadContract({
    address: token.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: owner ? [owner] : undefined,
    chainId,
    query: { enabled: !!owner && !native, refetchInterval: 8_000 },
  });
  return native ? eth.data?.value : erc.data;
}
