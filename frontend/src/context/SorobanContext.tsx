import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  type ReactNode,
} from "react";
import { StellarWalletsKit, Networks } from "@creit.tech/stellar-wallets-kit";
import {
  FreighterModule,
  FREIGHTER_ID,
} from "@creit.tech/stellar-wallets-kit/modules/freighter";
import { xBullModule } from "@creit.tech/stellar-wallets-kit/modules/xbull";
import { AlbedoModule } from "@creit.tech/stellar-wallets-kit/modules/albedo";
import { Horizon } from "@stellar/stellar-sdk";
import { NETWORK, CONTRACT_IDS } from "../lib/contracts";

const HORIZON_URL =
  NETWORK === "mainnet"
    ? "https://horizon.stellar.org"
    : "https://horizon-testnet.stellar.org";

const horizon = new Horizon.Server(HORIZON_URL, { allowHttp: false });

let _kitReady = false;
function ensureKit() {
  if (_kitReady) return;
  StellarWalletsKit.init({
    network: NETWORK === "mainnet" ? Networks.PUBLIC : Networks.TESTNET,
    selectedWalletId: FREIGHTER_ID,
    modules: [
      new FreighterModule(),
      new xBullModule(),
      new AlbedoModule(),
    ],
  });
  _kitReady = true;
}

export interface SorobanState {
  connected: boolean;
  publicKey: string | null;
  rpcUrl: string;
  network: string;
  contracts: typeof CONTRACT_IDS;
  connect: () => Promise<void>;
  disconnect: () => void;
  signTx: (xdrStr: string) => Promise<string>;
  xlmBalance: string | null;
  error: string | null;
}

const STORAGE_KEY = "bdcx_wallet_pk";

const SorobanContext = createContext<SorobanState | null>(null);

export function SorobanProvider({ children }: { children: ReactNode }) {
  const [publicKey, setPublicKey] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [xlmBalance, setXlmBalance] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rpcUrl =
    import.meta.env.VITE_RPC_URL ?? "https://soroban-testnet.stellar.org";

  useEffect(() => {
    if (!publicKey) {
      setXlmBalance(null);
      return;
    }
    let cancelled = false;
    horizon
      .accounts()
      .accountId(publicKey)
      .call()
      .then((acc) => {
        if (cancelled) return;
        const xlm = acc.balances.find((b) => b.asset_type === "native");
        setXlmBalance(xlm ? parseFloat(xlm.balance).toFixed(2) : "0.00");
      })
      .catch(() => {
        if (!cancelled) setXlmBalance(null);
      });
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  const connect = useCallback(async () => {
    setError(null);
    try {
      ensureKit();
      const { address } = await StellarWalletsKit.authModal();
      setPublicKey(address);
      try {
        sessionStorage.setItem(STORAGE_KEY, address);
      } catch {
        // ignore storage errors
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const disconnect = useCallback(() => {
    setPublicKey(null);
    setXlmBalance(null);
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    StellarWalletsKit.disconnect().catch(() => {});
  }, []);

  const signTx = useCallback(
    async (xdrStr: string): Promise<string> => {
      if (!publicKey) throw new Error("Wallet not connected");
      ensureKit();
      const { signedTxXdr } = await StellarWalletsKit.signTransaction(xdrStr, {
        address: publicKey,
        networkPassphrase:
          NETWORK === "mainnet"
            ? "Public Global Stellar Network ; September 2015"
            : "Test SDF Network ; September 2015",
      });
      return signedTxXdr;
    },
    [publicKey]
  );

  return (
    <SorobanContext.Provider
      value={{
        connected: !!publicKey,
        publicKey,
        rpcUrl,
        network: NETWORK,
        contracts: CONTRACT_IDS,
        connect,
        disconnect,
        signTx,
        xlmBalance,
        error,
      }}
    >
      {children}
    </SorobanContext.Provider>
  );
}

export function useSorobanContext(): SorobanState {
  const ctx = useContext(SorobanContext);
  if (!ctx) {
    throw new Error("useSoroban must be used within a SorobanProvider");
  }
  return ctx;
}
