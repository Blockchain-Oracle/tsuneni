// The Hyperliquid hedge (Mainnet): a Base or Unichain ETH/USDC position's ETH, held short as a perp on Hyperliquid from
// the owner's own HyperAccount on HyperEVM, resized by the Watcher about a second after the pool's price leaves a band.
// Addresses from the address book (packages/shared/addresses/mainnet.json); the account's margin, short and
// liquidation price from Hyperliquid's public info API (CORS open, read in the browser).
import book from "@tsuneni/shared/addresses/mainnet.json";
import { hedgeExecutorAbi } from "@tsuneni/shared/abis/hedgeExecutor";
import { amount0Delta, amountsForLiquidity, sqrtPriceAtTick } from "@tsuneni/shared";
import { useQuery } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { type Address, createPublicClient, http, zeroAddress } from "viem";
import { hyperEvm } from "viem/chains";
import { IS_TESTNET } from "@/modes/testnet";

const hb = book.hyperevm as { hedgeExecutor: string; accountFactory: string; usdc: string; coreDepositWallet: string; callbackProxy: string };

export const HYPER = {
  chainId: 999 as const,
  name: "HyperEVM",
  logo: "/logos/hyperevm.svg",
  rpc: "https://rpc.hyperliquid.xyz/evm",
  explorer: "https://hyperevmscan.io",
  hedgeExecutor: hb.hedgeExecutor as Address,
  usdc: hb.usdc as Address,
  /** Circle's CoreDepositWallet: USDC on HyperEVM into a HyperCore account's perp balance (it pays the activation) */
  depositWallet: hb.coreDepositWallet as Address,
  /** Hyperliquid's ETH perp, and its size decimals (perpAssetInfo, read on chain 999) */
  ethPerp: 1,
  szDecimals: 4,
};

/** Deployed yet? Until then no screen offers a hedge. */
export const hedgeDeployed = HYPER.hedgeExecutor !== zeroAddress;
/** The hedge is Mainnet's alone: Testnet never mentions it. Read at call time, since the mode can switch in the browser. */
export const hedgeLive = () => hedgeDeployed && !IS_TESTNET;

/** A hedge follows an ETH/USDC pool with native ETH as currency0 on Base or Unichain (ETH's perp is the hedge). */
export const hedgeable = (chainId: number, currency0: string) => hedgeLive() && (chainId === 8453 || chainId === 130) && currency0 === zeroAddress;

export const hyperClient = createPublicClient({ chain: hyperEvm, transport: http(HYPER.rpc) });

/** Ticks for a move of `pct` percent: the band the price leaves before the hedge is resized. */
export const bandTicks = (pct: number) => Math.round(Math.log(1 + pct / 100) / Math.log(1.0001));

/** The ETH a position holds at `tick` (native ETH is currency0), in wei. */
export function ethHeld(liquidity: bigint, lower: number, upper: number, tick: number): bigint {
  return amountsForLiquidity(tick, sqrtPriceAtTick(tick), lower, upper, liquidity).amount0;
}

/** The most ETH it can hold: all of it, once the price is under the range. */
export const ethMax = (liquidity: bigint, lower: number, upper: number) => amount0Delta(sqrtPriceAtTick(lower), sqrtPriceAtTick(upper), liquidity, false);

/** Wei to the perp's size units (0.0001 ETH). */
export const toSz = (wei: bigint) => wei / 10n ** BigInt(18 - HYPER.szDecimals);

/** The /dev gallery's way to draw the card in each state before the hedge is deployed: when set, the hooks below
 *  return these values instead of reading HyperEVM and Hyperliquid. Nothing in the product sets it. */
export const HedgePreview = createContext<{ hedge: HedgeState; margin: Margin | null; mark: number } | null>(null);

export type HedgeState = {
  account: Address | null;
  id: bigint | null;
  /** the hedge's own settings (when there is one) */
  params: { ratioBps: number; slippageBps: number; band: number; liquidity: bigint; maxSz: bigint; hedged: bigint } | null;
  state: { status: number; version: number; below: number; above: number; ref: number; lower: number; upper: number; lastAt: number; expiresAt: number } | null;
  tokenId: bigint | null;
  budget: bigint;
};

/** The wallet's HyperAccount, its hedge (one per wallet) and the hedge's HYPE budget, read on HyperEVM. */
export function useHedge(owner: Address | undefined) {
  const preview = useContext(HedgePreview);
  const q = useQuery({
    queryKey: ["hedge", owner],
    enabled: !!owner && hedgeLive() && !preview,
    refetchInterval: 15_000,
    queryFn: async (): Promise<HedgeState> => {
      const c = { address: HYPER.hedgeExecutor, abi: hedgeExecutorAbi } as const;
      const [account, id, budget] = await Promise.all([
        hyperClient.readContract({ ...c, functionName: "accountOf", args: [owner!] }),
        hyperClient.readContract({ ...c, functionName: "hedgeIdOf", args: [owner!] }),
        hyperClient.readContract({ ...c, functionName: "budget", args: [owner!] }),
      ]);
      if (!id) return { account: account === zeroAddress ? null : account, id: null, params: null, state: null, tokenId: null, budget };
      const [p, s] = await Promise.all([hyperClient.readContract({ ...c, functionName: "paramsOf", args: [id] }), hyperClient.readContract({ ...c, functionName: "stateOf", args: [id] })]);
      const logs = await hyperClient
        .getContractEvents({ ...c, eventName: "RuleSaved", args: { ruleId: id }, fromBlock: "earliest" })
        .catch(() => [] as never[]);
      const last = logs.at(-1) as { args?: { rule?: { tokenId?: bigint } } } | undefined;
      return {
        account: account === zeroAddress ? null : account,
        id,
        params: { ratioBps: p[2], slippageBps: p[3], band: p[4], liquidity: p[5], maxSz: p[6], hedged: p[7] },
        state: { status: s[0], version: s[1], below: s[2], above: s[3], ref: s[4], lower: s[5], upper: s[6], lastAt: Number(s[7]), expiresAt: Number(s[8]) },
        tokenId: last?.args?.rule?.tokenId ?? null,
        budget,
      };
    },
  });
  return preview ? { data: preview.hedge, isLoading: false } : q;
}

export type Margin = {
  /** the account's value in USDC (margin plus the short's open PnL) */
  value: number;
  withdrawable: number;
  /** the ETH perp position: negative = short */
  szi: number;
  entryPx: number | null;
  liqPx: number | null;
  pnl: number;
};

/** The account as Hyperliquid sees it (its public info API), every 10 seconds. */
export function useMargin(account: Address | null | undefined) {
  const preview = useContext(HedgePreview);
  const q = useQuery({
    queryKey: ["hl-margin", account],
    enabled: !!account && !preview,
    refetchInterval: 10_000,
    queryFn: async (): Promise<Margin> => {
      const info = (body: object) => fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      // the perp balance, and the spot one: USDC sent from Hyperliquid's app lands in spot, and an account in
      // Hyperliquid's unified mode margins its perps from it
      const [r, sp] = await Promise.all([info({ type: "clearinghouseState", user: account }), info({ type: "spotClearinghouseState", user: account })]);
      if (!r.ok) throw new Error(`Hyperliquid answered ${r.status}`);
      const spot = sp.ok ? ((await sp.json()) as { balances?: { coin: string; total: string }[] }) : null;
      const spotUsdc = Number(spot?.balances?.find((b) => b.coin === "USDC")?.total ?? 0);
      const d = (await r.json()) as {
        marginSummary: { accountValue: string };
        withdrawable: string;
        assetPositions: { position: { coin: string; szi: string; entryPx: string | null; liquidationPx: string | null; unrealizedPnl: string } }[];
      };
      const eth = d.assetPositions.find((a) => a.position.coin === "ETH")?.position;
      return {
        value: Number(d.marginSummary.accountValue) + spotUsdc,
        withdrawable: Number(d.withdrawable),
        szi: eth ? Number(eth.szi) : 0,
        entryPx: eth?.entryPx ? Number(eth.entryPx) : null,
        liqPx: eth?.liquidationPx ? Number(eth.liquidationPx) : null,
        pnl: eth ? Number(eth.unrealizedPnl) : 0,
      };
    },
  });
  return preview ? { data: preview.margin ?? undefined, isLoading: false } : q;
}

/** Hyperliquid's ETH mark, every 10 seconds. */
export function useEthMark() {
  const preview = useContext(HedgePreview);
  const q = useQuery({
    queryKey: ["hl-mids"],
    enabled: !preview,
    refetchInterval: 10_000,
    queryFn: async () => {
      const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }) });
      const d = (await r.json()) as Record<string, string>;
      return Number(d.ETH);
    },
  });
  return preview ? { data: preview.mark } : q;
}
