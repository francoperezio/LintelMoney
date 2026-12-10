import { describe, expect, it } from "vitest";

import { collateralFor, DAY_MS, maxDebt, quoteForNeed, quoteLoan, quoteProblem, type QuoteTerms } from "./quote.js";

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
});
