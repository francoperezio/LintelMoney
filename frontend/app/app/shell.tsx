"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { formatUnits, short } from "../../lib/assets";
import { actionBlock, DEMO_ROLES, loadMarket, type Block, type DemoRole, type LoanState, type MarketState, type Need, type Token } from "../../lib/market";
import { useWallet, WalletProvider } from "../../lib/wallet";

const EXPLORER = "https://preprod.cardanoscan.io/";
const TABS = [["user", "User"], ["provider", "Provider"], ["issuer", "Issuer"], ["admin", "Admin"]] as const;

// What every screen shares: the market snapshot, whether a wallet is acting, and why an action is off.

type App = {
  market: MarketState;
  /** A wallet is acting: Lace, or the role the example data stands in for. */
  connected: boolean;
  networkId: number | null;
  block: (need?: Need) => Block;
};
const AppContext = createContext<App | null>(null);

export function useApp(): App {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp needs the /app shell above it");
  return value;
}

export const amount = (quantity: bigint, token: Token) => `${formatUnits(quantity, token.decimals)} ${token.ticker}`;
export const percent = (bps: number) => `${formatUnits(BigInt(bps), 2)}%`;
export const day = (ms: number) => new Date(ms).toLocaleDateString("en", { dateStyle: "medium", timeZone: "UTC" });
export const txUrl = (hash: string) => `${EXPLORER}transaction/${hash}`;
export const tokenUrl = (unit: string) => `${EXPLORER}token/${unit}`;

const LOAN_STATE: Record<LoanState, [string, string]> = {
  healthy: ["Healthy", "ok"], callable: ["Can be called", "warn"], called: ["Called", "bad"], liquidatable: ["Can be liquidated", "bad"],
};
export function Health({ state }: { state: LoanState }) {
  const [label, tone] = LOAN_STATE[state];
  return <span className={`tag ${tone}`}>{label}</span>;
}

/** Action buttons, off with the reason beside them; hidden behind the reason when the wallet may not act. */
export function Actions({ need = "wallet", labels }: { need?: Need; labels: string[] }) {
  const { reason, hide } = useApp().block(need);
  if (hide) return <p className="hint">{reason}</p>;
  return (
    <div className="actions">
      {labels.map((label) => <button key={label} className="primary" disabled>{label}</button>)}
      <span className="hint">{reason}</span>
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const wallet = useWallet();
  const pathname = usePathname();
  const params = useSearchParams();
  const [market, setMarket] = useState<MarketState | null>(null);

  // The example data shows only with ?demo=1; &as=<role> stands in for a connected wallet of that role.
  const demo = params.get("demo") === "1";
  const as = demo ? DEMO_ROLES.find((role) => role === params.get("as")) ?? null : null;
  const query = params.size ? `?${params}` : "";
  const connected = as !== null || wallet.status === "connected";
  const networkId = as ? 0 : wallet.networkId;

  useEffect(() => {
    let current = true;
    void loadMarket({ demo, as, address: wallet.address }).then((state) => { if (current) setMarket(state); });
    return () => { current = false; };
  }, [demo, as, wallet.address]);

  const app = useMemo<App | null>(() => market && {
    market, connected, networkId,
    block: (need = "wallet") => actionBlock(market, { connected, networkId }, need),
  }, [market, connected, networkId]);

  return (
    <div className="app">
      <header className="bar">
        <div className="bar-in">
          <Link href="/" className="brand" aria-label="LintelMoney, back to the landing">LintelMoney</Link>
          <nav className="tabs" aria-label="Screens">
            {TABS.map(([slug, label]) => (
              <Link key={slug} href={`/app/${slug}${query}`} aria-current={pathname === `/app/${slug}` ? "page" : undefined}>{label}</Link>
            ))}
          </nav>
          <div className="account">
            {wallet.status === "connected" && wallet.address ? (
              <>
                <span className="mono" title={wallet.address}>{short(wallet.address, 9, 4)}</span>
                <button className="link" onClick={wallet.disconnect}>Disconnect</button>
              </>
            ) : wallet.installed ? (
              <button onClick={() => void wallet.connect()} disabled={wallet.status === "connecting"}>{wallet.status === "connecting" ? "Connecting…" : "Connect Lace"}</button>
            ) : (
              <a className="button" href="https://www.lace.io" target="_blank" rel="noreferrer">Install Lace</a>
            )}
          </div>
        </div>
        {wallet.error && <p className="error bar-note" role="alert">{wallet.error}</p>}
        {demo && (
          <p className="demo" role="status">
            <strong>Example data.</strong> Nothing here is on-chain. View as:{" "}
            {([null, ...DEMO_ROLES] as (DemoRole | null)[]).map((role) => (
              <Link key={role ?? "none"} href={`${pathname}?demo=1${role ? `&as=${role}` : ""}`} aria-current={role === as ? "true" : undefined}>{role ?? "no wallet"}</Link>
            ))}
          </p>
        )}
      </header>
      <main>
        {app ? <AppContext.Provider value={app}>{children}</AppContext.Provider> : <p className="hint thread" role="status">Reading the market…</p>}
      </main>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <WalletProvider>
      <Frame>{children}</Frame>
    </WalletProvider>
  );
}
