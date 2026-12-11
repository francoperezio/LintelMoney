import { describe, expect, it } from "vitest";

import { collateralFor, DAY_MS, fee, interest, isHealthy, maxDebt, maxPrincipal, saleAmount, splitLiquidation, splitPayment, quoteForNeed, quoteLoan, quoteProblem, type QuoteTerms } from "./quote.js";

// The demo values of the spec ("Formulas", checked on 2026-12-10).
const terms: QuoteTerms = { priceNum: 1n, priceDen: 1n, maxLtvBps: 7000n, rateBpsYear: 1200n, maxTermMs: 365n * DAY_MS, collateralUnit: 1_000000n };
const NOW = Date.UTC(2026, 11, 10);

describe("quote", () => {
  it("matches the spec: 66,000 for 180 days against 100,000 STKY-APT", () => {
    const q = quoteLoan({ amount: 66_000_000000n, termDays: 180, collateralQty: 100_000_000000n }, terms, NOW);
    expect(q.interest).toBe(3_905_753425n);
    expect(q.debt).toBe(69_905_753425n);
    expect(q.maxBorrow).toBe(70_000_000000n);
    expect(q.due).toBe(Date.UTC(2027, 5, 8));
    expect(quoteProblem(q, terms)).toBeNull();
  });
  it("matches the spec when the price drops to 0.9: the limit is 63,000", () => {
    expect(maxDebt(100_000_000000n, { ...terms, priceNum: 9n, priceDen: 10n })).toBe(63_000_000000n);
  });
  it("gives the price below which the loan can be called", () => {
    const q = quoteLoan({ amount: 66_000_000000n, termDays: 180, collateralQty: 100_000_000000n }, terms, NOW);
    expect(q.callPrice).toBe(998654n);
    // at that price the loan is still healthy, one base unit lower it is not
    const at = (price: bigint) => maxDebt(q.collateralQty, { ...terms, priceNum: price, priceDen: 1_000000n });
    expect(at(q.callPrice) >= q.debt).toBe(true);
    expect(at(q.callPrice - 1n) >= q.debt).toBe(false);
  });
  it("starts from the need and leaves the margin asked for", () => {
    const q = quoteForNeed({ amount: 20_000_000000n, termDays: 90, targetLtvBps: 5000n }, terms, NOW);
    expect(q.interest).toBe(591_780822n);
    expect(q.collateralQty).toBe(collateralFor(q.debt, terms, 5000n));
    expect(q.ltvBps).toBe(5000);
    expect(q.debt <= q.maxBorrow).toBe(true);
    expect(maxDebt(q.collateralQty - 1n, terms, 5000n) < q.debt).toBe(true); // not one unit more than needed
  });
  it("says why a quote cannot become a loan", () => {
    const over = quoteLoan({ amount: 70_000_000000n, termDays: 180, collateralQty: 100_000_000000n }, terms, NOW);
    expect(quoteProblem(over, terms)).toBe("The debt is above the limit for this collateral");
    expect(quoteProblem(quoteLoan({ amount: 1n, termDays: 400, collateralQty: 10n }, terms, NOW), terms)).toBe("The term must be between 1 and 365 days");
    expect(quoteProblem(quoteLoan({ amount: 0n, termDays: 30, collateralQty: 10n }, terms, NOW), terms)).toBe("The amount must be above zero");
  });
  it("matches the rest of the demo table", () => {
    const owed = interest(66_000_000000n, 1200n, 180n * DAY_MS);
    const debt = 66_000_000000n + owed;
    expect(isHealthy(debt, 100_000_000000n, 1n, 1n, 7000n)).toBe(true);
    expect(isHealthy(debt, 100_000_000000n, 9n, 10n, 7000n)).toBe(false);
    // Paid in full: fee 390.575342, lender 69,515.178083.
    const [ip] = splitPayment(debt, owed);
    expect(fee(ip, 1000n)).toBe(390_575342n);
    expect(debt - fee(ip, 1000n)).toBe(69_515_178083n);
    // Liquidation at 0.9 and at 0.6.
    const at09 = splitLiquidation(saleAmount(100_000_000000n, 9n, 10n, 1000n), 66_000_000000n, owed);
    expect(saleAmount(100_000_000000n, 9n, 10n, 1000n)).toBe(81_000_000000n);
    expect(at09.toLender - fee(at09.interestPart, 1000n)).toBe(69_515_178083n);
    expect(at09.surplus).toBe(11_094_246575n);
    const at06 = splitLiquidation(saleAmount(100_000_000000n, 6n, 10n, 1000n), 66_000_000000n, owed);
    expect(at06).toEqual({ toLender: 54_000_000000n, interestPart: 0n, surplus: 0n });
    // Rounding: an amount of 1 still owes 1 of interest; a payment of 1 against interest pays no fee.
    expect(interest(1n, 1200n, DAY_MS)).toBe(1n);
    expect(fee(1n, 1000n)).toBe(0n);
  });
  it("finds the largest healthy principal", () => {
    const a = maxPrincipal(100_000_000000n, terms, 180n * DAY_MS);
    expect(a + interest(a, 1200n, 180n * DAY_MS)).toBeLessThanOrEqual(70_000_000000n);
    expect(a + 1n + interest(a + 1n, 1200n, 180n * DAY_MS)).toBeGreaterThan(70_000_000000n);
  });
});
