// Borrow quotes. Pure integer arithmetic with bigint, the same formulas the
// market validator checks (spec: "Formulas"). No imports, so a browser can use
// it without the transaction library. Amounts are base units; times are ms.

export const YEAR_MS = 31_536_000_000n;
export const DAY_MS = 86_400_000n;
const BPS = 10_000n;

/** What a quote depends on: the issuer's price, the market settings and the pool. */
export type QuoteTerms = {
  /** USDrf base units per collateral base unit, as a fraction. */
  priceNum: bigint;
  priceDen: bigint;
  maxLtvBps: bigint;
  /** The pool's rate. */
  rateBpsYear: bigint;
  /** The shorter of the pool's and the market's longest term. */
  maxTermMs: bigint;
  /** Base units in one whole collateral token (10^decimals). */
  collateralUnit: bigint;
};

export type Quote = {
  collateralQty: bigint;
  collateralValue: bigint;
  amount: bigint;
  termDays: number;
  /** Most debt this collateral backs at the current price. */
  maxBorrow: bigint;
  interest: bigint;
  debt: bigint;
  /** Debt against the collateral's value, in bps, rounded up. */
  ltvBps: number;
  due: number;
  /** USDrf base units per whole collateral token below which the loan can be called. */
  callPrice: bigint;
};

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

/** Simple interest for the whole term, rounded up. */
export const interest = (amount: bigint, rateBpsYear: bigint, termMs: bigint) => ceilDiv(amount * rateBpsYear * termMs, BPS * YEAR_MS);

export const collateralValue = (qty: bigint, t: QuoteTerms) => (qty * t.priceNum) / t.priceDen;

/** Most debt `qty` of collateral backs: the Healthy rule solved for debt. */
export const maxDebt = (qty: bigint, t: QuoteTerms, ltvBps = t.maxLtvBps) => (qty * t.priceNum * ltvBps) / (t.priceDen * BPS);

/** Least collateral that keeps `debt` at or under `ltvBps` of its value. */
export const collateralFor = (debt: bigint, t: QuoteTerms, ltvBps = t.maxLtvBps) => ceilDiv(debt * t.priceDen * BPS, t.priceNum * ltvBps);

/** Price of one whole token below which `debt` is above the limit for `qty`. */
export const callPrice = (debt: bigint, qty: bigint, t: QuoteTerms) => ceilDiv(debt * BPS * t.collateralUnit, qty * t.maxLtvBps);

/** A loan of `amount` for `termDays` against `collateralQty`, read at `now`. */
export function quoteLoan(input: { amount: bigint; termDays: number; collateralQty: bigint }, t: QuoteTerms, now: number): Quote {
  const termMs = BigInt(input.termDays) * DAY_MS;
  const owed = interest(input.amount, t.rateBpsYear, termMs);
  const debt = input.amount + owed;
  const value = collateralValue(input.collateralQty, t);
  return {
    collateralQty: input.collateralQty,
    collateralValue: value,
    amount: input.amount,
    termDays: input.termDays,
    maxBorrow: maxDebt(input.collateralQty, t),
    interest: owed,
    debt,
    ltvBps: value > 0n ? Number(ceilDiv(debt * BPS, value)) : 0,
    due: now + Number(termMs),
    callPrice: input.collateralQty > 0n ? callPrice(debt, input.collateralQty, t) : 0n,
  };
}

/** Starts from the need: the collateral that keeps the debt at `targetLtvBps` of its value. */
export function quoteForNeed(input: { amount: bigint; termDays: number; targetLtvBps: bigint }, t: QuoteTerms, now: number): Quote {
  const debt = input.amount + interest(input.amount, t.rateBpsYear, BigInt(input.termDays) * DAY_MS);
  return quoteLoan({ ...input, collateralQty: collateralFor(debt, t, input.targetLtvBps) }, t, now);
}

/** Why a quote cannot become a loan, or null when it can. */
export function quoteProblem(q: Quote, t: QuoteTerms): string | null {
  if (q.amount <= 0n) return "The amount must be above zero";
  if (q.termDays <= 0 || BigInt(q.termDays) * DAY_MS > t.maxTermMs) return `The term must be between 1 and ${t.maxTermMs / DAY_MS} days`;
  if (q.debt > q.maxBorrow) return "The debt is above the limit for this collateral";
  return null;
}

// ------------------------------------------------- the rest of "Formulas"

/** debt * den * 10000 <= qty * num * max_ltv_bps */
export const isHealthy = (debt: bigint, qty: bigint, priceNum: bigint, priceDen: bigint, maxLtvBps: bigint) =>
  debt * priceDen * BPS <= qty * priceNum * maxLtvBps;

/** Most principal `qty` backs for a term: the largest amount whose debt is healthy. */
export function maxPrincipal(qty: bigint, t: QuoteTerms, termMs: bigint): bigint {
  const limit = maxDebt(qty, t);
  // debt(a) = a + interest(a) is increasing; start from the closed form and step down past rounding.
  let a = (limit * BPS * YEAR_MS) / (BPS * YEAR_MS + t.rateBpsYear * termMs);
  while (a > 0n && a + interest(a, t.rateBpsYear, termMs) > limit) a -= 1n;
  return a;
}

/** Interest first: [interestPart, principalPart]. */
export function splitPayment(amount: bigint, interestLeft: bigint): [bigint, bigint] {
  const i = amount < interestLeft ? amount : interestLeft;
  return [i, amount - i];
}

/** Our share of the interest part, rounded down. */
export const fee = (interestPart: bigint, feeBps: bigint) => (interestPart * feeBps) / BPS;

/** What a liquidator pays for the whole collateral, rounded down. */
export const saleAmount = (qty: bigint, priceNum: bigint, priceDen: bigint, discountBps: bigint) =>
  (qty * priceNum * (BPS - discountBps)) / (priceDen * BPS);

/** Principal first: what goes to the lender, the interest part of it, and the borrower's surplus. */
export function splitLiquidation(sale: bigint, principalLeft: bigint, interestLeft: bigint) {
  const debt = principalLeft + interestLeft;
  const toLender = sale < debt ? sale : debt;
  const principalPart = toLender < principalLeft ? toLender : principalLeft;
  return { toLender, interestPart: toLender - principalPart, surplus: sale - toLender };
}
