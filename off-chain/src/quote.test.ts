import { describe, expect, it } from "vitest";

import * as q from "./quote.js";

// The demo values of the spec, the same cases as on-chain/lib/stocky/math.ak.
const USD = 1_000_000n;
const S: q.MarketSettings = {
  rateBpsYear: 800n, feeBps: 1000n, maxLtvBps: 7000n, liquidationThresholdBps: 8000n, liquidationBonusBps: 500n, liquidationFeeBps: 100n,
  oraclePolicy: "", oracleName: "", oracleScale: 1_000_000n, oracleMaxAgeMs: 3_600_000n, graceMs: 7n * q.DAY_MS,
};
const PRICE = 2_000_000_000n; // 2,000 USDrf per lXAU
const POOL: q.PoolDatum = { totalShares: 100_100n * USD, borrowedNorm: 60_000n * USD, index: q.RAY, lastAccrual: 0n, reserve: 0n, rateBpsYear: 800n, feeBps: 1000n };
const CASH = 40_100n * USD;

describe("demo table", () => {
  it("a deposit into the seeded pool mints at par", () => {
    const seeded = { ...POOL, totalShares: 100n * USD, borrowedNorm: 0n };
    expect(q.sharesFor(100_000n * USD, seeded, 100n * USD)).toBe(100_000n * USD);
  });
  it("the loan is under the limit, the limit is inclusive", () => {
    expect(q.normOfBorrow(60_000n * USD, q.RAY)).toBe(60_000n * USD);
    expect(q.borrowable(70_000n * USD, 50n * USD, PRICE, S)).toBe(true);
    expect(q.borrowable(70_000n * USD + 1n, 50n * USD, PRICE, S)).toBe(false);
    expect(q.maxBorrow(50n * USD, PRICE, S, q.RAY)).toBe(70_000n * USD);
  });
  it("one year at 8%", () => {
    const p = q.accrue(POOL, q.YEAR_MS);
    expect(p.index).toBe(1_080_000_000_000_000_000n);
    expect(q.debtOf(60_000n * USD, p.index)).toBe(64_800n * USD);
    expect(p.reserve).toBe(480n * USD);
    expect(q.assetsDown(p, CASH)).toBe(104_420n * USD);
    expect(q.shareValue(p, CASH)).toBe(1_043_156n);
    expect(q.withdrawalFor(1_000n * USD, p, CASH)).toBe(1_043_156_843n);
    expect(q.sharesFor(1_000n * USD, p, CASH)).toBe(958_628_615n);
  });
  it("a rate change keeps what was accrued", () => {
    const a = q.accrue(POOL, q.YEAR_MS);
    expect(q.accrue(q.sync(a, { ...S, rateBpsYear: 1200n }), 2n * q.YEAR_MS).index).toBe(1_209_600_000_000_000_000n);
  });
  it("liquidation at 1,600 and at 1,200", () => {
    const debt = 64_800n * USD;
    expect(q.liquidatable(debt, 50n * USD, PRICE, S)).toBe(false);
    expect(q.liquidatable(debt, 50n * USD, 1_600_000_000n, S)).toBe(true);
    expect(q.seize(50n * USD, 1_600_000_000n, debt, S)).toEqual({ taken: 42_930_000n, toPool: debt, fee: 648n * USD, shortfall: 0n });
    const low = q.seize(50n * USD, 1_200_000_000n, debt, S);
    expect(low).toEqual({ taken: 50n * USD, toPool: 57_142_857_142n, fee: 0n, shortfall: 7_657_142_858n });
    expect(q.seize(1_055n, 1_000_000n, 1_000n, S)).toEqual({ taken: 1_055n, toPool: 1_000n, fee: 5n, shortfall: 0n });
    expect(q.seize(1_000_000n, 3n, 1n, S)).toEqual({ taken: 353_333n, toPool: 1n, fee: 0n, shortfall: 0n });
    expect(q.absorb(480n * USD, low.shortfall)).toBe(0n);
  });
  it("a partial repayment and a borrow after interest", () => {
    const idx = q.accrue(POOL, q.YEAR_MS).index;
    expect(q.normOfRepay(10_000n * USD, idx)).toBe(9_259_259_259n);
    expect(q.normOfBorrow(10_000n * USD, idx)).toBe(9_259_259_260n);
  });
});

describe("bounds and rounding", () => {
  it("accrual does nothing at or before the last accrual, and moves on 1 ms", () => {
    const p = { ...POOL, lastAccrual: 1000n };
    expect(q.accrue(p, 1000n)).toBe(p);
    expect(q.accrue(POOL, 1n).index).toBe(q.RAY + 2_536_784n);
    expect(q.accrue({ ...POOL, rateBpsYear: 0n }, 10n * q.YEAR_MS).index).toBe(q.RAY);
  });
  it("rounding costs the borrower at most one unit each way", () => {
    const idx = 1_080_000_000_000_000_000n;
    expect(q.debtOf(q.normOfBorrow(1n, idx), idx)).toBe(2n);
    expect(q.normOfRepay(1n, idx)).toBe(0n);
  });
  it("the threshold is exclusive", () => {
    expect(q.liquidatable(80_000n * USD, 50n * USD, PRICE, S)).toBe(false);
    expect(q.liquidatable(80_000n * USD + 1n, 50n * USD, PRICE, S)).toBe(true);
  });
  it("settings bounds", () => {
    expect(q.settingsUsable(S)).toBe(true);
    expect(q.settingsUsable({ ...S, maxLtvBps: 8000n })).toBe(false);
    expect(q.settingsUsable({ ...S, rateBpsYear: q.MAX_RATE_BPS + 1n })).toBe(false);
    expect(q.settingsUsable({ ...S, liquidationBonusBps: 2_399n })).toBe(true);
    expect(q.settingsUsable({ ...S, liquidationBonusBps: 2_400n })).toBe(false);
    expect(q.settingsUsable({ ...S, oracleScale: 0n })).toBe(false);
    expect(q.settingsUsable({ ...S, liquidationFeeBps: -1n })).toBe(false);
    expect(q.settingsUsable({ ...S, graceMs: -1n })).toBe(false);
  });
  it("default starts after the grace", () => {
    const due = 1_000n;
    expect(q.defaulted(1n, due, S, due + S.graceMs)).toBe(false);
    expect(q.defaulted(1n, due, S, due + S.graceMs + 1n)).toBe(true);
    expect(q.defaulted(0n, due, S, due + S.graceMs + 1n)).toBe(false);
  });
});

describe("for people", () => {
  it("withdrawable collateral leaves the loan exactly borrowable", () => {
    const debt = 64_800n * USD;
    const free = q.maxWithdrawCollateral(debt, 50n * USD, PRICE, S);
    expect(q.borrowable(debt, 50n * USD - free, PRICE, S)).toBe(true);
    expect(q.borrowable(debt, 50n * USD - free - 1n, PRICE, S)).toBe(false);
    expect(q.maxWithdrawCollateral(0n, 50n * USD, PRICE, S)).toBe(50n * USD - 1n);
  });
  it("liquidation price, ltv, utilization and supply rate", () => {
    const debt = 64_800n * USD;
    const lp = q.liquidationPrice(debt, 50n * USD, S);
    expect(lp).toBe(1_620_000_000n);
    expect(q.liquidatable(debt, 50n * USD, lp, S)).toBe(false);
    expect(q.liquidatable(debt, 50n * USD, lp - 1n, S)).toBe(true);
    expect(q.ltvBps(60_000n * USD, 50n * USD, PRICE, S)).toBe(6000n);
    expect(q.utilizationBps(POOL, CASH)).toBe(5994n);
    expect(q.supplyRateBps(POOL, CASH)).toBe(431n);
  });
  it("says why a borrow cannot go through", () => {
    expect(q.borrowProblem(60_000n * USD, 50n * USD, PRICE, S, POOL, CASH + 60_000n * USD)).toBeNull();
    expect(q.borrowProblem(70_001n * USD, 50n * USD, PRICE, S, POOL, 100_000n * USD)).toMatch(/limit/);
    expect(q.borrowProblem(50_000n * USD, 50n * USD, PRICE, S, POOL, CASH)).toMatch(/pool/);
    expect(q.borrowProblem(0n, 50n * USD, PRICE, S, POOL, CASH)).toMatch(/above zero/);
  });
});

describe("family card (spec/card.md demo values)", () => {
  const LINE = 1_000n * USD;
  const PERIOD = 30n * q.DAY_MS;
  const card = (limit: bigint, spent = 0n, periodStart = 0n): q.Card => ({ limit: limit * USD, spent, periodStart, frozen: false });
  const line = (debt: bigint) => ({ debt, creditLimit: LINE, collateralQty: USD });

  it("plans a 1,000 USDrf line at 50% on lXAU at 2,000", () => {
    const p = q.plan(LINE, PRICE, S);
    expect(p.qty).toBe(USD);
    expect(p.stopPrice).toBe(1_428_571_429n);
    expect(p.liquidationPrice).toBe(1_250_000_000n);
    expect(p.costYear).toBe(80n * USD);
    expect(q.borrowable(LINE, p.qty, p.stopPrice, S)).toBe(true);
    expect(q.borrowable(LINE, p.qty, p.stopPrice - 1n, S)).toBe(false);
  });
  it("recommends the cheapest market the wallet holds enough of", () => {
    const { options, recommended } = q.planOptions(LINE, [
      { name: "lXAU", held: USD, price: PRICE, settings: S },
      { name: "cheap", held: 1n, price: PRICE, settings: { ...S, rateBpsYear: 500n } },
      { name: "dear", held: 10n * USD, price: PRICE, settings: { ...S, rateBpsYear: 1200n } },
    ]);
    expect(options.map((o) => o.name)).toEqual(["cheap", "lXAU", "dear"]);
    expect(recommended?.name).toBe("lXAU");
  });
  it("mother spends 35 of 500", () => {
    expect(q.cardAvailable(card(500n, 35n * USD), PERIOD, 1n, line(35n * USD), PRICE, S, 100_000n * USD)).toBe(465n * USD);
  });
  it("brother spends 190 of 200: 20 more fails, 10 is left", () => {
    const avail = q.cardAvailable(card(200n, 190n * USD), PERIOD, 1n, line(225n * USD), PRICE, S, 100_000n * USD);
    expect(avail).toBe(10n * USD);
    expect(20n * USD > avail).toBe(true);
  });
  it("30 days at 8% on 225", () => {
    const pool = { ...POOL, borrowedNorm: 225n * USD };
    const idx = q.accrue(pool, PERIOD).index;
    expect(q.debtOf(q.normOfBorrow(225n * USD, q.RAY), idx)).toBe(226_479_453n);
  });
  it("at 1,400 with 1,000 owed, spending stops", () => {
    expect(q.cardAvailable(card(300n), PERIOD, 1n, line(LINE), 1_400_000_000n, S, 100_000n * USD)).toBe(0n);
    expect(q.borrowable(LINE, USD, 1_400_000_000n, S)).toBe(false);
  });
  it("a period resets after 30 days", () => {
    const c = card(200n, 190n * USD, 0n);
    expect(q.cardPeriod(c, PERIOD, PERIOD - 1n)).toEqual({ spentBase: 190n * USD, periodStart: 0n });
    expect(q.cardPeriod(c, PERIOD, PERIOD)).toEqual({ spentBase: 0n, periodStart: PERIOD });
    expect(q.cardAvailable(c, PERIOD, PERIOD, line(0n), PRICE, S, 100_000n * USD)).toBe(200n * USD);
  });
  it("a frozen card spends nothing", () => {
    expect(q.cardAvailable({ ...card(500n), frozen: true }, PERIOD, 1n, line(0n), PRICE, S, 100_000n * USD)).toBe(0n);
  });
});
