// Try on Testnet: a test wallet made in this browser, never on a server. Its key lives in this browser's storage
// (asked to persist), signs locally, and sends through the mode's public RPCs. One per browser: a new browser makes a
// new one unless the visitor imports the key they exported. Testnet only.
import {
  type Address,
  type Chain,
  type Hex,
  createWalletClient,
  fromHex,
  hexToBigInt,
  http,
  isHex,
  numberToHex,
  SwitchChainError,
  UserRejectedRequestError,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createConnector } from "wagmi";
import { MODE } from "@/modes/testnet";

const STORE = "tsuneni.testWallet.v1";
const CONNECTED = "tsuneni.testWallet.connected";
/** One lock name for every tab of this browser, so two tabs never send with the same nonce. */
const NONCE_LOCK = "tsuneni-test-wallet-nonce";

/** `transitAt`: Keep it finished while a cross-chain Move was still bridging; what it brings lands in the test wallet,
 *  so Portfolio keeps offering Keep it until a later Keep it finds nothing in transit. */
export type StoredTestWallet = { key: Hex; createdAt: number; exportedAt?: number; keptAt?: number; transitAt?: number };

export function readTestWallet(): StoredTestWallet | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return null;
    const w = JSON.parse(raw) as StoredTestWallet;
    return isHex(w.key) && w.key.length === 66 ? w : null;
  } catch {
    return null;
  }
}

function write(w: StoredTestWallet) {
  localStorage.setItem(STORE, JSON.stringify(w));
  // ask the browser not to clear it (Safari may still, after 7 days without a visit: hence Export)
  navigator.storage?.persist?.().catch(() => {});
}

export function testWalletAddress(): Address | null {
  const w = readTestWallet();
  return w ? privateKeyToAccount(w.key).address : null;
}

/** The test wallet, made now if this browser has none. */
export function ensureTestWallet(): StoredTestWallet {
  const existing = readTestWallet();
  if (existing) return existing;
  const w: StoredTestWallet = { key: generatePrivateKey(), createdAt: Date.now() };
  write(w);
  return w;
}

/** The key, for Export (the only way to reach this wallet from another browser). Records that it was saved. */
export function exportTestWalletKey(): Hex | null {
  const w = readTestWallet();
  if (!w) return null;
  write({ ...w, exportedAt: Date.now() });
  return w.key;
}

/** Use a test wallet from another browser. Refuses while this one holds a key that was never exported. */
export function importTestWalletKey(key: string): Address {
  if (!isHex(key) || key.length !== 66) throw new Error("That isn't a test wallet key (0x and 64 hex characters).");
  const current = readTestWallet();
  if (current && current.key !== key && !current.exportedAt) throw new Error("Export this browser's test wallet first.");
  write({ key: key as Hex, createdAt: Date.now(), exportedAt: Date.now() });
  return privateKeyToAccount(key as Hex).address;
}

/** Start over: forgets this browser's key (only once it was exported, or holds nothing worth keeping). */
export function forgetTestWallet() {
  localStorage.removeItem(STORE);
  localStorage.removeItem(CONNECTED);
}

export function markTestWalletKept(inTransit = false) {
  const w = readTestWallet();
  if (w) write({ ...w, keptAt: Date.now(), transitAt: inTransit ? Date.now() : undefined });
}

async function withNonceLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request(NONCE_LOCK, fn);
  return fn();
}

type RequestArgs = { method: string; params?: unknown };

testWallet.type = "tsuneniTestWallet" as const;

/** The wagmi connector: answers accounts and chains itself, signs locally, and forwards every read to the RPC. */
export function testWallet(rpcFor: (chainId: number) => string) {
  let chainId = 0;
  return createConnector<{ request: (args: RequestArgs) => Promise<unknown> }>((config) => {
    const chainOf = (id: number): Chain => {
      const c = config.chains.find((x) => x.id === id);
      if (!c) throw new SwitchChainError(new Error(`Chain ${id} is not part of this mode`));
      return c;
    };
    const account = () => {
      const w = readTestWallet();
      if (!w) throw new UserRejectedRequestError(new Error("No test wallet in this browser"));
      return privateKeyToAccount(w.key);
    };
    const forward = (args: RequestArgs) => http(rpcFor(chainId))({ chain: chainOf(chainId) }).request(args as never);

    const request = async ({ method, params }: RequestArgs): Promise<unknown> => {
      const p = (params ?? []) as unknown[];
      switch (method) {
        case "eth_accounts":
        case "eth_requestAccounts":
          return readTestWallet() ? [account().address] : [];
        case "eth_chainId":
          return numberToHex(chainId);
        case "wallet_switchEthereumChain": {
          const id = fromHex((p[0] as { chainId: Hex }).chainId, "number");
          chainOf(id);
          chainId = id;
          config.emitter.emit("change", { chainId: id });
          return null;
        }
        case "wallet_getCapabilities":
          return {}; // no batching: a test wallet needs no prompts anyway
        case "eth_sendTransaction": {
          const tx = p[0] as { to?: Address; data?: Hex; value?: Hex; gas?: Hex };
          const client = createWalletClient({ account: account(), chain: chainOf(chainId), transport: http(rpcFor(chainId)) });
          return withNonceLock(() =>
            client.sendTransaction({
              to: tx.to,
              data: tx.data,
              value: tx.value ? hexToBigInt(tx.value) : undefined,
              gas: tx.gas ? hexToBigInt(tx.gas) : undefined,
            } as never),
          );
        }
        case "personal_sign":
          return account().signMessage({ message: { raw: p[0] as Hex } });
        case "eth_signTypedData_v4": {
          const typed = typeof p[1] === "string" ? JSON.parse(p[1] as string) : p[1];
          return account().signTypedData(typed);
        }
        default:
          return forward({ method, params });
      }
    };

    return {
      id: "tsuneni-test-wallet",
      name: "Test wallet",
      type: testWallet.type,
      async setup() {
        chainId = config.chains[0].id;
      },
      async connect(parameters?: { chainId?: number; withCapabilities?: boolean }) {
        ensureTestWallet();
        localStorage.setItem(CONNECTED, "1");
        if (parameters?.chainId) chainId = chainOf(parameters.chainId).id;
        const address = account().address;
        return {
          accounts: (parameters?.withCapabilities ? [{ address, capabilities: {} }] : [address]) as never,
          chainId,
        };
      },
      async disconnect() {
        localStorage.removeItem(CONNECTED); // the key stays: "This test wallet lives only in this browser"
      },
      async getAccounts() {
        return readTestWallet() ? [account().address] : [];
      },
      async getChainId() {
        return chainId;
      },
      async getProvider() {
        return { request };
      },
      async isAuthorized() {
        // Testnet's own: a page opened in Mainnet mode never reconnects it (the mode is set before wagmi reconnects)
        return typeof window !== "undefined" && MODE === "testnet" && !!readTestWallet() && localStorage.getItem(CONNECTED) === "1";
      },
      async switchChain({ chainId: id }) {
        const chain = chainOf(id);
        chainId = id;
        config.emitter.emit("change", { chainId: id });
        return chain;
      },
      onAccountsChanged(accounts) {
        if (accounts.length === 0) config.emitter.emit("disconnect");
        else config.emitter.emit("change", { accounts: accounts as Address[] });
      },
      onChainChanged(id) {
        config.emitter.emit("change", { chainId: Number(id) });
      },
      onDisconnect() {
        config.emitter.emit("disconnect");
      },
    };
  });
}
