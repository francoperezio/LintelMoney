// The protocol's formulas with bigint: the same functions as
// on-chain/lib/stocky/math.ak, tested on the same cases (spec: "Formulas").
// No imports, so a browser can use it without the transaction library.
// Amounts are base units; times are POSIX ms. Rounding always favors the pool.

export const YEAR_MS = 31_536_000_000n;
export const DAY_MS = 86_400_000n;
export const BPS = 10_000n;
/** The index unit: an index of RAY is 1. */
export const RAY = 10n ** 18n;
export const MAX_RATE_BPS = 100_000n;

/** `current` of the market's Settings instance. */
export type MarketSettings = {
  rateBpsYear: bigint;
  feeBps: bigint;
  maxLtvBps: bigint;
  liquidationThresholdBps: bigint;
  /** What the buyer earns in a liquidation, on the debt: the "buyback discount". */
  liquidationBonusBps: bigint;
  /** Share of the debt the owner pays to the reserve in a liquidation, as part of the penalty. */
  liquidationFeeBps: bigint;
  oraclePolicy: string;
  /** Hex asset name of the feed NFT. */
  oracleName: string;
  oracleScale: bigint;
  oracleMaxAgeMs: bigint;
  /** After a line's due date, how long before it may be liquidated for default. */
  graceMs: bigint;
};

/** The pool's datum. Cash is the USDrf in the pool UTxO. */
export type PoolDatum = {
  totalShares: bigint;
  borrowedNorm: bigint;
  index: bigint;
  lastAccrual: bigint;
  reserve: bigint;
  rateBpsYear: bigint;
  feeBps: bigint;
};

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
const min = (a: bigint, b: bigint) => (a < b ? a : b);
const max = (a: bigint, b: bigint) => (a > b ? a : b);

export function settingsUsable(s: MarketSettings): boolean {
  return s.rateBpsYear >= 0n && s.rateBpsYear <= MAX_RATE_BPS && s.feeBps >= 0n && s.feeBps <= BPS
    && s.maxLtvBps > 0n && s.maxLtvBps < s.liquidationThresholdBps && s.liquidationThresholdBps <= BPS
    && s.liquidationBonusBps >= 0n && s.liquidationFeeBps >= 0n
    && s.liquidationThresholdBps * (BPS + s.liquidationBonusBps + s.liquidationFeeBps) < BPS * BPS && s.oracleScale > 0n && s.oracleMaxAgeMs > 0n && s.graceMs >= 0n;
}

// ------------------------------------------------------------------ index

export const borrowedDown = (norm: bigint, index: bigint) => (norm * index) / RAY;
/** A debt now, rounded up. */
export const debtOf = (norm: bigint, index: bigint) => ceilDiv(norm * index, RAY);
export const normOfBorrow = (amount: bigint, index: bigint) => ceilDiv(amount * RAY, index);
export const normOfRepay = (amount: bigint, index: bigint) => (amount * RAY) / index;

/** Moves the index to `t` at the pool's rate; `feeBps` of the interest goes to the reserve. */
export function accrue(p: PoolDatum, t: bigint): PoolDatum {
  if (t <= p.lastAccrual) return p;
  const index = p.index + ceilDiv(p.index * p.rateBpsYear * (t - p.lastAccrual), BPS * YEAR_MS);
  const interest = borrowedDown(p.borrowedNorm, index) - borrowedDown(p.borrowedNorm, p.index);
  return { ...p, index, lastAccrual: t, reserve: p.reserve + (interest * p.feeBps) / BPS };
}

export const sync = (p: PoolDatum, s: MarketSettings): PoolDatum => ({ ...p, rateBpsYear: s.rateBpsYear, feeBps: s.feeBps });

// ----------------------------------------------------------------- shares

export const assetsUp = (p: PoolDatum, cash: bigint) => cash + debtOf(p.borrowedNorm, p.index) - p.reserve;
export const assetsDown = (p: PoolDatum, cash: bigint) => cash + borrowedDown(p.borrowedNorm, p.index) - p.reserve;
export const sharesFor = (amount: bigint, p: PoolDatum, cash: bigint) => (amount * p.totalShares) / assetsUp(p, cash);
export const withdrawalFor = (shares: bigint, p: PoolDatum, cash: bigint) => (shares * assetsDown(p, cash)) / p.totalShares;

// ------------------------------------------------------------------- risk

/** debt <= qty * price / scale * limitBps / BPS */
export const within = (debt: bigint, qty: bigint, price: bigint, scale: bigint, limitBps: bigint) => debt * BPS * scale <= qty * price * limitBps;
export const borrowable = (debt: bigint, qty: bigint, price: bigint, s: MarketSettings) => within(debt, qty, price, s.oracleScale, s.maxLtvBps);
export const liquidatable = (debt: bigint, qty: bigint, price: bigint, s: MarketSettings) => !within(debt, qty, price, s.oracleScale, s.liquidationThresholdBps);
/**
 * A liquidation of `qty` owing `debt`, as `math.seize`: the buyer pays `toPool + fee` and takes `taken`; the owner keeps
 * `qty - taken`. Worth `debt * (1 + bonus + fee)` or more, the buyer takes that much (rounded down) and pays the debt and
 * the fee; worth `debt * (1 + bonus)` or more, it takes it all and pays its value less its bonus; less, it takes it all
 * for its value over `1 + bonus` and the rest of the debt is the shortfall.
 */
export function seize(qty: bigint, price: bigint, debt: bigint, s: MarketSettings) {
  const worth = qty * price * BPS;
  const withBonus = debt * (BPS + s.liquidationBonusBps);
  const full = withBonus + debt * s.liquidationFeeBps;
  if (worth >= full * s.oracleScale) return { taken: (full * s.oracleScale) / (BPS * price), toPool: debt, fee: (debt * s.liquidationFeeBps) / BPS, shortfall: 0n };
  if (worth >= withBonus * s.oracleScale) {
    const value = (qty * price) / s.oracleScale;
    return { taken: qty, toPool: debt, fee: value - debt - (debt * s.liquidationBonusBps) / BPS, shortfall: 0n };
  }
  const paid = worth / (s.oracleScale * (BPS + s.liquidationBonusBps));
  return { taken: qty, toPool: paid, fee: 0n, shortfall: debt - paid };
}
/** Past `due` plus the grace, with debt left: the buyer may liquidate at any price. */
export const defaulted = (debt: bigint, due: bigint, s: MarketSettings, now: bigint) => debt > 0n && now > due + s.graceMs;
export const absorb = (reserve: bigint, shortfall: bigint) => max(0n, reserve - shortfall);

// ------------------------------------------------ for people, not the chain

/** Collateral value in USDrf base units, rounded down. */
export const valueOf = (qty: bigint, price: bigint, s: MarketSettings) => (qty * price) / s.oracleScale;

/** Most a new loan against `qty` may borrow at `index`. */
export function maxBorrow(qty: bigint, price: bigint, s: MarketSettings, index: bigint): bigint {
  let a = (qty * price * s.maxLtvBps) / (BPS * s.oracleScale);
  while (a > 0n && !borrowable(debtOf(normOfBorrow(a, index), index), qty, price, s)) a -= 1n;
  return a;
}

/** Most collateral a loan can release and stay borrowable. */
export function maxWithdrawCollateral(debt: bigint, qty: bigint, price: bigint, s: MarketSettings): bigint {
  if (price <= 0n) return 0n;
  const need = ceilDiv(debt * BPS * s.oracleScale, price * s.maxLtvBps);
  return max(0n, qty - max(need, 1n)); // a loan keeps some collateral: to take it all, repay
}

/** Debt against the collateral's value, in bps, rounded up. */
export const ltvBps = (debt: bigint, qty: bigint, price: bigint, s: MarketSettings) =>
  qty * price > 0n ? ceilDiv(debt * BPS * s.oracleScale, qty * price) : 0n;

/** The lowest feed price at which the loan is not liquidatable: below it, it is. */
export const liquidationPrice = (debt: bigint, qty: bigint, s: MarketSettings) =>
  qty > 0n ? ceilDiv(debt * BPS * s.oracleScale, qty * s.liquidationThresholdBps) : 0n;

/** Borrowed part of the pool's assets, in bps. */
export function utilizationBps(p: PoolDatum, cash: bigint): bigint {
  const borrowed = borrowedDown(p.borrowedNorm, p.index);
  return cash + borrowed > 0n ? (borrowed * BPS) / (cash + borrowed) : 0n;
}

/** What providers earn a year at the current rate and utilization, in bps. */
export const supplyRateBps = (p: PoolDatum, cash: bigint) => (p.rateBpsYear * utilizationBps(p, cash) * (BPS - p.feeBps)) / (BPS * BPS);

/** USDrf one whole share (10^decimals base units) is worth now. */
export const shareValue = (p: PoolDatum, cash: bigint, unit = 1_000_000n) => withdrawalFor(unit, p, cash);

/** Why a borrow cannot go through, or null. Same rules as the validator. */
export function borrowProblem(amount: bigint, qty: bigint, price: bigint, s: MarketSettings, p: PoolDatum, cash: bigint): string | null {
  if (amount <= 0n) return "The amount must be above zero";
  if (qty <= 0n) return "Lock some collateral";
  if (amount > cash) return "The pool does not hold that much USDrf";
  if (!borrowable(debtOf(normOfBorrow(amount, p.index), p.index), qty, price, s)) return "The debt would be above the borrow limit for this collateral";
  return null;
}

// ------------------------------------------------------- the family card
// spec/card.md: "The plan" and "Formulas".

/** The lowest feed price at which `debt` on `qty` is still borrowable: below it, cards stop. */
export const stopPrice = (debt: bigint, qty: bigint, s: MarketSettings) =>
  qty > 0n ? ceilDiv(debt * BPS * s.oracleScale, qty * s.maxLtvBps) : 0n;

/** What to lock for a `line` of USDrf at `targetLtvBps`, and what the line looks like at full use. */
export function plan(line: bigint, price: bigint, s: MarketSettings, targetLtvBps = 5000n) {
  const qty = price > 0n && targetLtvBps > 0n ? ceilDiv(line * BPS * s.oracleScale, price * targetLtvBps) : 0n;
  return {
    qty,
    stopPrice: stopPrice(line, qty, s),
    liquidationPrice: liquidationPrice(line, qty, s),
    costYear: (line * s.rateBpsYear) / BPS,
  };
}

export type Holding = { name: string; held: bigint; price: bigint; settings: MarketSettings };

/** Every held asset's plan, cheapest market first; `recommended` is the cheapest one the wallet holds enough of. */
export function planOptions(line: bigint, holdings: Holding[], targetLtvBps = 5000n) {
  const options = holdings
    .map((h) => {
      const p = plan(line, h.price, h.settings, targetLtvBps);
      return { ...h, ...p, enough: p.qty > 0n && p.qty <= h.held };
    })
    .sort((a, b) => Number(a.settings.rateBpsYear - b.settings.rateBpsYear));
  return { options, recommended: options.find((o) => o.enough) ?? null };
}

export type Card = { limit: bigint; spent: bigint; periodStart: bigint; frozen: boolean };

/** A card's spending this period at `now`: a period that ran out starts again at `now`. */
export const cardPeriod = (card: Card, periodMs: bigint, now: bigint) =>
  now >= card.periodStart + periodMs ? { spentBase: 0n, periodStart: now } : { spentBase: card.spent, periodStart: card.periodStart };

/** `floor(collateral_qty * price * max_ltv_bps / (oracle_scale * BPS))` */
export const maxDebt = (qty: bigint, price: bigint, s: MarketSettings) => (qty * price * s.maxLtvBps) / (s.oracleScale * BPS);

/** Most a card can spend now: its limit left, the line's credit left, the LTV left and the pool's cash. */
export function cardAvailable(
  card: Card, periodMs: bigint, now: bigint,
  line: { debt: bigint; creditLimit: bigint; collateralQty: bigint },
  price: bigint, s: MarketSettings, cash: bigint,
): bigint {
  if (card.frozen) return 0n;
  const { spentBase } = cardPeriod(card, periodMs, now);
  const left = [card.limit - spentBase, line.creditLimit - line.debt, maxDebt(line.collateralQty, price, s) - line.debt, cash].reduce(min);
  return max(0n, left);
}
