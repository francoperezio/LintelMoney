// What the four views draw, read from the chain through the off-chain library
// (in the browser, through /api/chain). Every derived number comes from the
// library or quote.ts: the frontend writes no protocol formula. Amounts are
// bigint base units; times are POSIX ms.
import deployment from "../../deployments/preprod.json";
import type { Deployment, IssuerAttestation, MarketSettings, OutRef, Stocky, Wallet } from "stocky-off-chain";
import { collateralValue, maxDebt, type QuoteTerms } from "./quote";

export type { MarketSettings, OutRef, Stocky, Wallet };
export const DEPLOYMENT = deployment as unknown as Deployment;
export const NO_PROVIDER = "Set BLOCKFROST_PROJECT_ID or DEMETER_API_KEY in .env.local";

export type Token = { ticker: string; decimals: number; unit: string };
export type Pending<T> = T & { applyAfter: number };
export type Price = Omit<IssuerAttestation, "holders"> & { holders: string[]; price: bigint };

export type Pool = { ref: string; out: OutRef; id: string; cash: bigint; rateBpsYear: bigint; maxTermMs: bigint; owner: string; repayTo: string; mine: boolean };

export type LoanState = "healthy" | "unhealthy" | "callable" | "called" | "liquidatable";
export type Loan = {
  ref: string; out: OutRef; id: string; borrower: string; borrowerKey: string; lender: string;
  principalLeft: bigint; interestLeft: bigint; debt: bigint; collateralQty: bigint;
  collateralValue: bigint; limit: bigint; due: number; callDeadline: number | null; feeBps: bigint; state: LoanState;
  liquidation: { sale: bigint; toLender: bigint; interestPart: bigint; surplus: bigint; fee: bigint };
};

export type Roles = { issuer: boolean; operator: boolean; liquidator: boolean; holder: boolean };
export type WalletView = { address: string; keyHash: string; roles: Roles; stable: bigint; collateral: bigint };

export type MarketSnapshot = {
  asOf: number;
  tokens: { stable: Token; collateral: Token };
  pools: Pool[];
  loans: Loan[];
  settings: { current: MarketSettings; pending: Pending<MarketSettings> | null };
  issuer: { current: Price; pending: Pending<Price> | null };
  /** Deployment transactions, newest first. */
  activity: { label: string; txHash: string }[];
  wallet: WalletView | null;
};

export type MarketState = { status: "none" } | { status: "error"; reason: string } | { status: "live"; snapshot: MarketSnapshot };

type Settings<T> = { current: T; next: T | null; nextApply: number | null };
type Lib = typeof import("stocky-off-chain");
type RawLoan = Awaited<ReturnType<Stocky["loansWithState"]>>[number];
type RawPool = Awaited<ReturnType<Stocky["listPools"]>>[number];
export type Raw = {
  now: number; units: { stable: string; collateral: string };
  issuer: Settings<IssuerAttestation>; market: Settings<MarketSettings>;
  pools: Omit<RawPool, "utxo">[]; loans: Omit<RawLoan, "utxo">[];
  wallet: { address: string; keyHash: string; stable: bigint; collateral: bigint } | null;
};

const out = (ref: string): OutRef => ({ txHash: ref.split("#")[0], outputIndex: Number(ref.split("#")[1]) });

/** The terms quote.ts reads; `pool` adds its rate and the shorter of its and the market's term. */
export function quoteTerms(s: MarketSnapshot, pool?: Pool): QuoteTerms {
  const a = s.issuer.current, m = s.settings.current;
  const term = pool && pool.maxTermMs < m.maxTermMs ? pool.maxTermMs : m.maxTermMs;
  return { priceNum: a.priceNum, priceDen: a.priceDen, maxLtvBps: m.maxLtvBps, rateBpsYear: pool?.rateBpsYear ?? 0n, maxTermMs: term, collateralUnit: 10n ** BigInt(s.tokens.collateral.decimals) };
}

/** Pure: what the readers returned, in the shape the screens draw. */
export function toSnapshot(raw: Raw): MarketSnapshot {
  const d = DEPLOYMENT;
  const tokens = {
    stable: { ticker: d.usdrf.name, decimals: d.usdrf.decimals, unit: raw.units.stable },
    collateral: { ticker: d.collateral.ticker ?? d.collateral.name, decimals: d.collateral.decimals, unit: raw.units.collateral },
  };
  const unit = 10n ** BigInt(tokens.collateral.decimals);
  const price = (a: IssuerAttestation): Price => {
    const t = { priceNum: a.priceNum, priceDen: a.priceDen, maxLtvBps: raw.market.current.maxLtvBps, rateBpsYear: 0n, maxTermMs: 0n, collateralUnit: unit };
    return { ...a, holders: a.holders.map((h) => h.hash), price: collateralValue(unit, t) };
  };
  const pending = <T, U>(s: Settings<T>, f: (x: T) => U) => (s.next && s.nextApply !== null ? { ...f(s.next), applyAfter: s.nextApply } : null);
  const issuer = { current: price(raw.issuer.current), pending: pending(raw.issuer, price) };
  const settings = { current: raw.market.current, pending: pending(raw.market, (x) => x) };
  const key = raw.wallet?.keyHash;
  const snap: MarketSnapshot = {
    asOf: raw.now, tokens, settings, issuer,
    activity: Object.entries(d.txs).reverse().map(([label, txHash]) => ({ label, txHash })),
    pools: raw.pools.map((p) => ({ ref: p.ref, out: out(p.ref), id: p.id, cash: p.cash, rateBpsYear: p.datum.rateBpsYear, maxTermMs: p.datum.maxTermMs, owner: p.datum.owner.hash, repayTo: p.datum.repayTo, mine: p.datum.owner.hash === key })),
    loans: [],
    wallet: raw.wallet && {
      ...raw.wallet,
      roles: {
        issuer: raw.wallet.keyHash === d.issuer?.key,
        operator: raw.wallet.keyHash === d.market?.settings.key,
        liquidator: raw.market.current.liquidators.includes(raw.wallet.keyHash),
        holder: raw.issuer.current.holders.some((h) => h.hash === raw.wallet!.keyHash),
      },
    },
  };
  const t = quoteTerms(snap);
  snap.loans = raw.loans.map((l) => ({
    ref: l.ref, out: out(l.ref), id: l.datum.id, borrower: l.datum.borrower, borrowerKey: l.datum.borrowerOwner.hash, lender: l.datum.lender,
    principalLeft: l.datum.principalLeft, interestLeft: l.datum.interestLeft, debt: l.debt, collateralQty: l.datum.collateralQty,
    collateralValue: collateralValue(l.datum.collateralQty, t), limit: maxDebt(l.datum.collateralQty, t),
    due: l.datum.due, callDeadline: l.datum.callDeadline, feeBps: l.datum.feeBps, liquidation: l.liquidation,
    state: l.liquidatable ? "liquidatable" : l.datum.callDeadline !== null ? "called" : l.callable ? "callable" : l.healthy ? "healthy" : "unhealthy",
  }));
  return snap;
}

// The library and Mesh load on demand: they are large and only the browser needs them here.
let lib: Promise<Lib> | null = null;
let cached: { wallet: Wallet | null; s: Stocky } | null = null;
/** One Stocky per wallet: deriving the scripts takes a moment. */
export async function stockyFor(wallet: Wallet | null): Promise<Stocky> {
  if (cached?.wallet === wallet) return cached.s;
  const [{ Stocky }, { BlockfrostProvider }] = await Promise.all([(lib ??= import("stocky-off-chain")), import("@meshsdk/core")]);
  const s = new Stocky({ deployment: DEPLOYMENT, provider: new BlockfrostProvider(`${location.origin}/api/chain`), network: "preprod", wallet: wallet ?? undefined });
  cached = { wallet, s };
  return s;
}

/** Reads the market and the wallet's view of it. `wallet` only on Preprod. */
export async function loadMarket(wallet: Wallet | null): Promise<MarketState> {
  if (!DEPLOYMENT.market || !DEPLOYMENT.issuer) return { status: "none" };
  try {
    const { walletKey, qtyOf } = await (lib ??= import("stocky-off-chain"));
    const s = await stockyFor(wallet);
    const now = Date.now();
    const me = async () => {
      if (!wallet) return null;
      const { address, keyHash } = await walletKey(wallet);
      const [utxos, held] = await Promise.all([wallet.getUtxos(), s.collateralOf({ kind: "key", hash: keyHash })]);
      return { address, keyHash, stable: utxos.reduce((sum, u) => sum + qtyOf(u, s.w.usdrf.unit), 0n), collateral: held.qty };
    };
    // ponytail: loansWithState reads both settings again; pass them in if the request count matters.
    const [issuer, market, pools, loans, w] = await Promise.all([s.readIssuer(), s.readMarket(), s.listPools(), s.loansWithState(now), me()]);
    return { status: "live", snapshot: toSnapshot({ now, units: { stable: s.w.usdrf.unit, collateral: s.issuer.unit }, issuer, market, pools, loans, wallet: w }) };
  } catch (cause) {
    console.error(cause);
    const probe = await fetch("/api/chain/health").catch(() => null);
    return { status: "error", reason: probe?.status === 503 ? NO_PROVIDER : `The market could not be read: ${errorText(cause)}` };
  }
}

/** One readable line from a library, Mesh or wallet error. */
export function errorText(cause: unknown): string {
  const e = cause as { message?: string; info?: string };
  const text = typeof cause === "string" ? cause : e?.info || e?.message || JSON.stringify(cause);
  if (/declin|reject|cancel|refus/i.test(text)) return "The signature was declined in Lace.";
  return text.split("\n")[0].slice(0, 300);
}

export type Need = "wallet" | "holder" | "issuer" | "operator" | "liquidator";
/** Why an action cannot run, or null. `hide`: the view shows the reason in place of the action. */
export type Block = { reason: string; hide: boolean } | null;

const NOT_ROLE: Record<Exclude<Need, "wallet">, string> = {
  holder: "Your wallet is not enabled by the issuer",
  issuer: "Your wallet is not the issuer",
  operator: "Your wallet is not the operator",
  liquidator: "Your wallet is not in liquidators",
};

export function actionBlock(market: MarketState, wallet: { connected: boolean; networkId: number | null }, need: Need): Block {
  if (market.status === "none") return { reason: "Market not deployed", hide: false };
  if (market.status === "error") return { reason: market.reason, hide: true };
  if (!wallet.connected) return { reason: "Connect Lace", hide: true };
  if (wallet.networkId !== 0) return { reason: "Switch Lace to Preprod", hide: true };
  const roles = market.snapshot.wallet?.roles;
  // An unverified borrower sees the button and why it is off; issuer, operator and liquidator actions show only to their key.
  if (need !== "wallet" && !roles?.[need]) return { reason: NOT_ROLE[need], hide: need !== "holder" };
  return null;
}
