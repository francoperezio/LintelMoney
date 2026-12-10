// What the four views draw. Every derived number (debt, health, share price,
// quotes, what a liquidator pays) arrives in the snapshot: the frontend writes
// no protocol formula. Amounts are bigint base units; times are POSIX ms.
import { demoSnapshot } from "./market.fixture";
import type { QuoteTerms } from "./quote";

export type Token = { ticker: string; decimals: number };

export type MarketSettings = {
  maxLtvBps: number;
  rateBpsYear: number;
  feeBps: number;
  liquidationDiscountBps: number;
  graceMs: number;
  maxTermMs: number;
  /** Key hashes that may liquidate. */
  liquidators: string[];
};

export type IssuerAttestation = {
  /** Credentials that may own the collateral token. */
  holders: string[];
  priceNum: bigint;
  priceDen: bigint;
  /** USDrf base units per whole collateral token, derived from num/den. */
  price: bigint;
  /** SHA-256 of the appraisal document behind the price. */
  valuationRef: string;
  setAt: number;
  priceValidUntil: number;
};

/** A staged Settings change and when it can be applied. */
export type Pending<T> = T & { applyAfter: number };

export type Pool = {
  cash: bigint;
  outstanding: bigint;
  totalShares: bigint;
  /** USDrf base units one whole share is worth. */
  sharePrice: bigint;
};

export type LoanState = "healthy" | "callable" | "called" | "liquidatable";

export type Loan = {
  id: string;
  borrower: string;
  principalLeft: bigint;
  interestLeft: bigint;
  debt: bigint;
  collateralQty: bigint;
  collateralValue: bigint;
  /** Most debt the collateral backs at the current price. */
  limit: bigint;
  ltvBps: number;
  due: number;
  callDeadline: number | null;
  state: LoanState;
  /** What a liquidation would move at the current price; null while the loan is healthy. */
  liquidation: { pays: bigint; receives: bigint; toPool: bigint; surplus: bigint } | null;
};

export type Activity = { txHash: string; at: number; action: string; detail: string };

export type Roles = { issuer: boolean; operator: boolean; liquidator: boolean; holder: boolean };

export type WalletView = {
  address: string;
  roles: Roles;
  stable: bigint;
  shares: bigint;
  sharesValue: bigint;
  /** Collateral at the PLB address under the wallet's credential. */
  collateral: bigint;
};

export type MarketSnapshot = {
  /** When the snapshot was read. */
  asOf: number;
  tokens: { stable: Token; share: Token; collateral: Token };
  pool: Pool;
  settings: { current: MarketSettings; pending: Pending<MarketSettings> | null };
  issuer: { current: IssuerAttestation; pending: Pending<IssuerAttestation> | null };
  loans: Loan[];
  /** Newest first. */
  activity: Activity[];
  /** Null with no wallet connected. */
  wallet: WalletView | null;
};

export type MarketState = { status: "none" } | { status: "live"; demo: boolean; snapshot: MarketSnapshot };

export const DEMO_ROLES = ["borrower", "lender", "issuer", "operator"] as const;
export type DemoRole = (typeof DEMO_ROLES)[number];

// ponytail: no market is deployed and off-chain/ has no lending.ts or quote.ts,
// so this answers "none" unless the demo fixture is asked for. Read
// deployments/preprod.json and the chain here once they exist.
export async function loadMarket(opts: { demo: boolean; as: DemoRole | null; address: string | null }): Promise<MarketState> {
  if (opts.demo) return { status: "live", demo: true, snapshot: demoSnapshot(opts.as, opts.address) };
  return { status: "none" };
}

export type Need = "wallet" | "holder" | "issuer" | "operator" | "liquidator";
/** Why an action cannot run. `hide`: the view shows the reason in place of the buttons. */
export type Block = { reason: string; hide: boolean };

const NOT_ROLE: Record<Exclude<Need, "wallet">, string> = {
  holder: "Your wallet is not enabled by the issuer",
  issuer: "Your wallet is not the issuer",
  operator: "Your wallet is not the operator",
  liquidator: "Your wallet is not in liquidators",
};

export function actionBlock(market: MarketState, wallet: { connected: boolean; networkId: number | null }, need: Need): Block {
  if (market.status === "none") return { reason: "Market not deployed", hide: false };
  if (!wallet.connected) return { reason: "Connect Lace", hide: true };
  if (wallet.networkId !== 0) return { reason: "Switch Lace to Preprod", hide: true };
  const roles = market.snapshot.wallet?.roles;
  // An unverified borrower sees the button and why it is off; issuer, operator and liquidator actions show only to their key.
  if (need !== "wallet" && !roles?.[need]) return { reason: NOT_ROLE[need], hide: need !== "holder" };
  if (market.demo) return { reason: "Example data: nothing is signed", hide: false };
  // ponytail: nothing builds or signs yet, so every action stays off. Return null here once lending.ts is wired.
  return { reason: "Transactions are not wired yet", hide: false };
}

/** What a borrow quote depends on, read from the snapshot. */
export function quoteTerms(s: MarketSnapshot): QuoteTerms {
  const { current: price } = s.issuer, { current: settings } = s.settings;
  return {
    priceNum: price.priceNum, priceDen: price.priceDen,
    maxLtvBps: BigInt(settings.maxLtvBps), rateBpsYear: BigInt(settings.rateBpsYear), maxTermMs: BigInt(settings.maxTermMs),
    collateralUnit: 10n ** BigInt(s.tokens.collateral.decimals),
  };
}
