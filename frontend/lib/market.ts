// What the four views draw, read from the chain through the off-chain library
// (in the browser, through /api/chain). Every derived number comes from the
// library or quote.ts: the frontend writes no protocol formula. Amounts are
// bigint base units; times are POSIX ms.
import deployment from "../../deployments/preprod.json";
import type { Credential, Deployment, IssuedAsset, LineCard, LineDatum, MarketSettings, MarketView, OutRef, PoolDatum, Stocky, Wallet } from "stocky-off-chain";
import { debtOf, maxDebt, RAY } from "./quote";

export type { Credential, IssuedAsset, LineCard, LineDatum, MarketSettings, OutRef, Stocky, Wallet };
export const DEPLOYMENT = deployment as unknown as Deployment;
export const NO_PROVIDER = "Set BLOCKFROST_PROJECT_ID or DEMETER_API_KEY in .env.local";

export type Token = { ticker: string; decimals: number; unit: string };
export type Pending<T> = T & { applyAfter: number };

/** Under the borrow limit (cards spend), between the limit and the liquidation line (cards stop), or past it. */
export type LineState = "healthy" | "watch" | "liquidatable";
/** A card of a line, with what it spent this period and can spend now. */
export type CardView = LineCard & { spentNow: bigint; available: bigint };
export type Line = {
  ref: string; out: OutRef; id: string; borrower: string; ownerKey: string;
  /** The datum as read: manageLine writes its cards back. */
  datum: LineDatum;
  debt: bigint; collateralQty: bigint; creditLimit: bigint; periodMs: bigint;
  value: bigint; ltvBps: bigint; stopPrice: bigint; liquidationPrice: bigint; freeCollateral: bigint;
  state: LineState;
  liquidation: { sale: bigint; toPool: bigint; surplus: bigint; shortfall: bigint };
  cards: CardView[];
};

export type Pool = {
  /** The pool's datum accrued to `asOf`: what quote.ts reads. */
  datum: PoolDatum;
  cash: bigint; borrowed: bigint; totalShares: bigint; reserve: bigint; index: bigint;
  rateBpsYear: bigint; feeBps: bigint; shareValue: bigint; utilizationBps: bigint; supplyRateBps: bigint;
};
export type Price = { price: bigint; created: number; expiry: number; fresh: boolean };

export type Roles = { issuer: boolean; operator: boolean; holder: boolean };
export type WalletView = { address: string; keyHash: string; roles: Roles; stable: bigint; collateral: bigint; shares: bigint };

/** One market as the Liquidity screen shows it: its collateral's ticker, its pool and the wallet's shares of it. */
export type MarketColumn = { ticker: string; share: Token; pool: Pool | null; shares: bigint };

/** One asset of the issuer: what was minted (null when the provider cannot say) and what the wallet holds. */
export type AssetRow = { asset: IssuedAsset; supply: bigint | null; held: bigint };

export type MarketSnapshot = {
  asOf: number;
  tokens: { stable: Token; collateral: Token; share: Token };
  settings: { current: MarketSettings; pending: Pending<MarketSettings> | null };
  /** Null until the operator creates the pool. */
  pool: Pool | null;
  /** Every market, the first being the one above (tokens, settings, pool, lines). */
  markets: MarketColumn[];
  price: Price | null;
  lines: Line[];
  holders: { current: string[]; pending: Pending<{ holders: string[] }> | null };
  /** Every asset of the issuer, the collateral first. */
  assets: AssetRow[];
  /** Deployment transactions, newest first. */
  activity: { label: string; txHash: string }[];
  wallet: WalletView | null;
};

export type MarketState = { status: "none" } | { status: "error"; reason: string } | { status: "live"; snapshot: MarketSnapshot };

type Settings<T> = { current: T; next: T | null; nextApply: number | null };
type Lib = typeof import("stocky-off-chain");
export type Raw = {
  now: number; units: { stable: string; collateral: string; share: string };
  holders: Settings<{ holders: { hash: string }[] }>;
  market: Settings<MarketSettings>;
  /** marketView, or null when the pool does not exist yet. */
  view: Omit<MarketView, "settings"> | null;
  wallet: { address: string; keyHash: string; stable: bigint; collateral: bigint; shares: bigint } | null;
  assets: AssetRow[];
  /** Every market, the first one's view being `view`; `shares` are the wallet's. */
  markets: { ticker: string; share: string; view: PoolView | null; shares: bigint }[];
};
type PoolView = Pick<MarketView, "pool" | "shareValue" | "utilizationBps" | "supplyRateBps">;

const poolOf = (v: PoolView): Pool => ({
  datum: v.pool.accrued,
  cash: v.pool.cash, borrowed: debtOf(v.pool.accrued.borrowedNorm, v.pool.accrued.index), totalShares: v.pool.accrued.totalShares,
  reserve: v.pool.accrued.reserve, index: v.pool.accrued.index, rateBpsYear: v.pool.accrued.rateBpsYear, feeBps: v.pool.accrued.feeBps,
  shareValue: v.shareValue, utilizationBps: v.utilizationBps, supplyRateBps: v.supplyRateBps,
});

const out = (ref: string): OutRef => ({ txHash: ref.split("#")[0], outputIndex: Number(ref.split("#")[1]) });

/** Most a line on `qty` may owe at today's price. */
export const debtLimit = (s: MarketSnapshot, qty: bigint) => (s.price ? maxDebt(qty, s.price.price, s.settings.current) : 0n);
/** What the line itself can still lend now: under its credit limit, the price limit and the pool's cash. */
export function lineAvailable(s: MarketSnapshot, l: Line): bigint {
  if (!s.price?.fresh || !s.pool) return 0n;
  const left = [l.creditLimit - l.debt, debtLimit(s, l.collateralQty) - l.debt, s.pool.cash].reduce((a, b) => (a < b ? a : b));
  return left > 0n ? left : 0n;
}
/** The wallet's cards, on any line. */
export const cardsOf = (s: MarketSnapshot, keyHash: string) =>
  s.lines.flatMap((line) => line.cards.flatMap((card, ix) => (card.holder.hash === keyHash ? [{ line, ix, card }] : [])));

/** Pure: what the readers returned, in the shape the screens draw. */
export function toSnapshot(raw: Raw): MarketSnapshot {
  const d = DEPLOYMENT;
  const tokens = {
    stable: { ticker: d.usdrf.name, decimals: d.usdrf.decimals, unit: raw.units.stable },
    collateral: { ticker: d.collateral.ticker ?? d.collateral.name, decimals: d.collateral.decimals, unit: raw.units.collateral },
    share: { ticker: `s${d.usdrf.name}`, decimals: d.usdrf.decimals, unit: raw.units.share },
  };
  const s = raw.market.current;
  const pending = <T, U>(x: Settings<T>, f: (y: T) => U) => (x.next && x.nextApply !== null ? { ...f(x.next), applyAfter: x.nextApply } : null);
  const v = raw.view;
  const key = raw.wallet?.keyHash;
  const holders = (h: { holders: { hash: string }[] }) => ({ holders: h.holders.map((x) => x.hash) });
  return {
    asOf: raw.now, tokens,
    settings: { current: s, pending: pending(raw.market, (x) => x) },
    holders: { current: holders(raw.holders.current).holders, pending: pending(raw.holders, holders) },
    assets: raw.assets,
    pool: v && poolOf(v),
    markets: raw.markets.map((m) => ({ ticker: m.ticker, share: { ...tokens.share, unit: m.share }, pool: m.view && poolOf(m.view), shares: m.shares })),
    price: v?.feed ? { price: v.price, created: v.feed.created, expiry: v.feed.expiry, fresh: v.fresh } : null,
    lines: (v?.lines ?? []).map((l) => ({
      ref: l.ref, out: out(l.ref), id: l.datum.id, borrower: l.datum.borrower, ownerKey: l.datum.owner.hash, datum: l.datum,
      debt: l.debt, collateralQty: l.datum.collateralQty, creditLimit: l.datum.creditLimit, periodMs: l.datum.periodMs,
      value: l.value, ltvBps: l.ltvBps, stopPrice: l.stopPrice, liquidationPrice: l.liquidationPrice,
      freeCollateral: l.freeCollateral, liquidation: l.liquidation, cards: l.cards,
      state: l.liquidatable ? "liquidatable" : l.ltvBps > s.maxLtvBps ? "watch" : "healthy",
    })),
    activity: Object.entries(d.txs).reverse().map(([label, txHash]) => ({ label, txHash })),
    wallet: raw.wallet && {
      ...raw.wallet,
      roles: {
        issuer: raw.wallet.keyHash === d.issuer?.key,
        operator: raw.wallet.keyHash === d.market?.settings.key,
        holder: raw.holders.current.holders.some((h) => h.hash === key),
      },
    },
  };
}

// The library and Mesh load on demand: they are large and only the browser needs them here.
let lib: Promise<Lib> | null = null;
let cached: { wallet: Wallet | null; s: Map<number, Stocky> } | null = null;
/** One Stocky per wallet and market (`market` indexes `marketsOf`, 0 the first): deriving the scripts takes a moment. */
export async function stockyFor(wallet: Wallet | null, market = 0): Promise<Stocky> {
  if (cached?.wallet !== wallet) cached = { wallet, s: new Map() };
  const hit = cached.s.get(market);
  if (hit) return hit;
  const [{ Stocky, marketsOf }, { BlockfrostProvider }] = await Promise.all([(lib ??= import("stocky-off-chain")), import("@meshsdk/core")]);
  const s = new Stocky({ deployment: marketsOf(DEPLOYMENT)[market]!, provider: new BlockfrostProvider(`${location.origin}/api/chain`), network: "preprod", wallet: wallet ?? undefined });
  cached.s.set(market, s);
  return s;
}

/** Reads the market and the wallet's view of it. `wallet` only on Preprod. */
export async function loadMarket(wallet: Wallet | null): Promise<MarketState> {
  if (!DEPLOYMENT.market || !DEPLOYMENT.issuer) return { status: "none" };
  try {
    const { walletKey, qtyOf, marketsOf } = await (lib ??= import("stocky-off-chain"));
    const s = await stockyFor(wallet);
    // Every market with a pool script; the first is `s`.
    const others = await Promise.all(marketsOf(DEPLOYMENT).map((d, i) => (d.market ? stockyFor(wallet, i) : null)));
    const all = others.filter((x): x is Stocky => x !== null);
    const now = Date.now();
    const me = async () => {
      if (!wallet) return null;
      const { address, keyHash } = await walletKey(wallet);
      const [utxos, held] = await Promise.all([wallet.getUtxos(), s.heldBy({ kind: "key", hash: keyHash })]);
      const sum = (unit: string) => utxos.reduce((t, u) => t + qtyOf(u, unit), 0n);
      return { address, keyHash, held, stable: sum(s.w.usdrf.unit), shares: sum(s.market.shareUnit), collateral: held[s.issuer.unit] ?? 0n, sharesOf: all.map((x) => sum(x.market.shareUnit)) };
    };
    // The issuer's assets, read from chain; the collateral alone if the registry cannot be read.
    const assets = async (held: Promise<Record<string, bigint> | undefined>) => {
      const list = await s.assets().catch(() => [s.issuer.collateral]);
      const [supplies, mine] = await Promise.all([Promise.all(list.map((a) => s.supplyOf(a))), held]);
      return list.map((asset, i) => ({ asset, supply: supplies[i]!, held: mine?.[asset.unit] ?? 0n }));
    };
    // A market with no pool yet reads as live, with no pool: the admin screen creates it.
    const mine = me();
    const [holders, market, view, w, rows, pools] = await Promise.all([s.readIssuer(), s.readMarket(), s.marketView(now).catch(() => null), mine, assets(mine.then((x) => x?.held)),
      Promise.all(all.slice(1).map((x) => x.marketView(now).catch(() => null)))]);
    const mineView = w && { address: w.address, keyHash: w.keyHash, stable: w.stable, shares: w.shares, collateral: w.collateral };
    const markets = all.map((x, i) => ({ ticker: x.issuer.ticker, share: x.market.shareUnit, view: i === 0 ? view : pools[i - 1]!, shares: w?.sharesOf[i] ?? 0n }));
    return { status: "live", snapshot: toSnapshot({ now, units: { stable: s.w.usdrf.unit, collateral: s.issuer.unit, share: s.market.shareUnit }, holders, market, view, wallet: mineView, assets: rows, markets }) };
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
  if (/StakeKeyRegisteredDELEG/.test(text)) return "These scripts are already registered: go on to the next step.";
  if (/declin|reject|cancel|refus/i.test(text)) return "The signature was declined in Lace.";
  return text.split("\n")[0].slice(0, 300);
}

export type Need = "wallet" | "holder" | "issuer" | "operator";
/** Why an action cannot run, or null. `hide`: the view shows the reason in place of the action. */
export type Block = { reason: string; hide: boolean } | null;

const NOT_ROLE: Record<Exclude<Need, "wallet">, string> = {
  holder: "Your wallet is not enabled by the issuer",
  issuer: "Your wallet is not the issuer",
  operator: "Your wallet is not the operator",
};

export function actionBlock(market: MarketState, wallet: { connected: boolean; networkId: number | null }, need: Need): Block {
  if (market.status === "none") return { reason: "Market not deployed", hide: false };
  if (market.status === "error") return { reason: market.reason, hide: true };
  if (!wallet.connected) return { reason: "Connect Lace", hide: true };
  if (wallet.networkId !== 0) return { reason: "Switch Lace to Preprod", hide: true };
  const roles = market.snapshot.wallet?.roles;
  // An owner or liquidator who is not enabled sees the button and why it is off; issuer and operator actions show only to their key.
  if (need !== "wallet" && !roles?.[need]) return { reason: NOT_ROLE[need], hide: need !== "holder" };
  return null;
}

export { RAY };
