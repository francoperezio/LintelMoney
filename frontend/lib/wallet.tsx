"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { toHoldings, type Holding } from "./assets";
import { t } from "./i18n";
import type { Wallet } from "./market";

// A user is a wallet: signing in is connecting Lace (CIP-30). There are no accounts.

const WALLET = "lace";
const STORAGE_KEY = "stocky.wallet";
/** The demo wallet's words: a throwaway preprod wallet, kept in this browser. */
const DEMO_KEY = "stocky.demo";

type Status = "idle" | "connecting" | "connected" | "error";

type WalletContext = {
  installed: boolean;
  status: Status;
  error: string | null;
  address: string | null;
  /** CIP-30 network id: 0 is a testnet, 1 is mainnet. */
  networkId: number | null;
  holdings: Holding[];
  /** The connected Mesh BrowserWallet, passed to the off-chain library to build and sign. */
  api: Wallet | null;
  /** Lace, or the demo wallet that signs in this page. */
  kind: "lace" | "demo" | null;
  connect: () => Promise<void>;
  /** A demo wallet (preprod), kept in this browser: one prepared in advance, else a fresh one that /app/demo funds. */
  startDemo: () => Promise<void>;
  disconnect: () => void;
  refresh: () => Promise<void>;
};

const Context = createContext<WalletContext | null>(null);

type Api = Wallet & { getNetworkId(): Promise<number>; getBalance(): Promise<{ unit: string; quantity: string }[]> };

const laceInjected = () => typeof window !== "undefined" && Boolean((window as { cardano?: Record<string, unknown> }).cardano?.[WALLET]);

export function WalletProvider({ children }: { children: ReactNode }) {
  const api = useRef<Api | null>(null);
  const [installed, setInstalled] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [networkId, setNetworkId] = useState<number | null>(null);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [wallet, setWallet] = useState<Api | null>(null);
  const [kind, setKind] = useState<"lace" | "demo" | null>(null);

  const refresh = useCallback(async () => {
    if (!api.current) return;
    setNetworkId(await api.current.getNetworkId());
    setAddress(await api.current.getChangeAddress());
    setHoldings(toHoldings(await api.current.getBalance()));
  }, []);

  const connect = useCallback(async () => {
    setStatus("connecting");
    setError(null);
    try {
      // Loaded on demand: Mesh is large and only the browser needs it.
      const { BrowserWallet } = await import("@meshsdk/core");
      api.current = (await BrowserWallet.enable(WALLET)) as unknown as Api;
      await refresh();
      setWallet(api.current);
      setKind("lace");
      localStorage.setItem(STORAGE_KEY, WALLET);
      localStorage.removeItem(DEMO_KEY);
      setStatus("connected");
    } catch (cause) {
      api.current = null;
      setWallet(null);
      localStorage.removeItem(STORAGE_KEY);
      // Mesh wraps the wallet's error as a JSON dump with the stack; show one line.
      const message = cause instanceof Error ? cause.message : "";
      setError(
        /context invalidated/i.test(message) ? t("Lace was reloaded or updated. Reload this page and connect again.")
        : /refus|declin|cancel|reject/i.test(message) ? t("The connection was declined in Lace.")
        : t("Lace did not connect. Reload the page and try again."),
      );
      console.error(cause);
      setStatus("error");
    }
  }, [refresh]);

  /** Signs in the page with the words saved in this browser, through the keyed chain proxy. */
  const openDemo = useCallback(async (words: string[]) => {
    setStatus("connecting");
    setError(null);
    try {
      const { MeshWallet, BlockfrostProvider } = await import("@meshsdk/core");
      const provider = new BlockfrostProvider(`${location.origin}/api/chain`);
      const demo = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
      await demo.init();
      api.current = demo as unknown as Api;
      await refresh();
      setWallet(api.current);
      setKind("demo");
      setStatus("connected");
    } catch (cause) {
      console.error(cause);
      api.current = null;
      setError(t("The demo wallet did not open. Reload the page and try again."));
      setStatus("error");
    }
  }, [refresh]);

  const startDemo = useCallback(async () => {
    setStatus("connecting");
    const ready = await fetch("/api/demo/claim", { method: "POST" }).then((r) => r.json()).then((j: { words?: string[] | null }) => j.words).catch(() => null);
    const words = ready ?? ((await import("@meshsdk/core")).MeshWallet.brew() as string[]);
    localStorage.setItem(DEMO_KEY, JSON.stringify(words));
    localStorage.removeItem(STORAGE_KEY);
    await openDemo(words);
  }, [openDemo]);

  const disconnect = useCallback(() => {
    api.current = null;
    setWallet(null);
    setKind(null);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(DEMO_KEY);
    setAddress(null);
    setNetworkId(null);
    setHoldings([]);
    setError(null);
    setStatus("idle");
  }, []);

  useEffect(() => {
    // Extensions inject after the page starts, so look twice.
    const check = () => {
      const found = laceInjected();
      setInstalled(found);
      return found;
    };
    const resume = () => {
      if (check() && localStorage.getItem(STORAGE_KEY) === WALLET) void connect();
    };
    const demo = localStorage.getItem(DEMO_KEY);
    if (demo) {
      check();
      void openDemo(JSON.parse(demo) as string[]);
      return;
    }
    if (check()) {
      resume();
      return;
    }
    const timer = setTimeout(resume, 600);
    return () => clearTimeout(timer);
  }, [connect, openDemo]);

  const value = useMemo(
    () => ({ installed, status, error, address, networkId, holdings, api: wallet, kind, connect, startDemo, disconnect, refresh }),
    [installed, status, error, address, networkId, holdings, wallet, kind, connect, startDemo, disconnect, refresh],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useWallet(): WalletContext {
  const value = useContext(Context);
  if (!value) throw new Error("useWallet needs a WalletProvider above it");
  return value;
}
