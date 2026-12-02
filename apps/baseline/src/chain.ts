// Shared clients, addresses and reads for the baseline bot and the measurement (Base Sepolia).
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Address,
  type Hex,
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  http,
  keccak256,
  parseAbi,
  toHex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

export const book = JSON.parse(readFileSync(join(root, "packages/shared/addresses/testnet.json"), "utf8"));
export const base = book.baseSepolia;
export const RPC = process.env.BASE_SEPOLIA_RPC ?? "https://base-sepolia-rpc.publicnode.com";
export const executorAbi = JSON.parse(readFileSync(join(root, "contracts/out/Executor.sol/Executor.json"), "utf8")).abi;
export const watcherAbi = JSON.parse(readFileSync(join(root, "contracts/out/Watcher.sol/Watcher.json"), "utf8")).abi;
export const pub = createPublicClient({ chain: baseSepolia, transport: http(RPC) });
/** Lasna (Reactive testnet), where the Watcher lives. */
export const lasna = createPublicClient({ transport: http(process.env.LASNA_RPC ?? "https://lasna-rpc.rnk.dev") });

/** A wallet from a key file in the secrets folder (never printed). */
export function wallet(file: string) {
  const key = readFileSync(join(homedir(), ".secrets/tsuneni", file), "utf8").trim() as Hex;
  return createWalletClient({ account: privateKeyToAccount(key), chain: baseSepolia, transport: http(RPC) });
}

const extsload = parseAbi(["function extsload(bytes32) view returns (bytes32)"]);

/** The pool's current tick, read straight from the PoolManager (StateLibrary: pools mapping at slot 6). */
export async function tickOf(poolId: Hex): Promise<number> {
  const slot = keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [poolId, 6n]));
  const word = await pub.readContract({ address: base.poolManager, abi: extsload, functionName: "extsload", args: [slot] });
  return Number(BigInt.asIntN(24, (BigInt(word) >> 160n) & 0xffffffn));
}

/** A block's time in milliseconds (Base Sepolia reports `timestampMs`). */
export async function blockTimeMs(n: bigint): Promise<number> {
  const b = (await pub.request({ method: "eth_getBlockByNumber", params: [toHex(n), false] })) as {
    timestamp: Hex;
    timestampMs?: Hex;
  };
  return b.timestampMs ? Number(BigInt(b.timestampMs)) : Number(BigInt(b.timestamp)) * 1000;
}

export type Address_ = Address;
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
