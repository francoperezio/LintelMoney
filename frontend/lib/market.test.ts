import { describe, expect, it } from "vitest";

import { actionBlock, cardsOf, debtLimit, DEPLOYMENT, lineAvailable, type MarketState, type Raw, toSnapshot } from "./market";
import { RAY } from "./quote";

const OP = DEPLOYMENT.market?.settings.key ?? "ed".repeat(28);
const ME = "aa".repeat(28);
const USD = 1_000_000n;
const settings = {
  rateBpsYear: 800n, feeBps: 1000n, maxLtvBps: 7000n, liquidationThresholdBps: 8000n, liquidationDiscountBps: 500n,
  oraclePolicy: "c4".repeat(28), oracleName: "4f7261636c6546656564", oracleScale: 1_000_000n, oracleMaxAgeMs: 3_600_000n,
};
const datum = { totalShares: 100_100n * USD, borrowedNorm: 60_000n * USD, index: RAY, lastAccrual: 0, reserve: 0n, rateBpsYear: 800n, feeBps: 1000n };
const KIN = "cc".repeat(28);
const card = (hash: string, limit: bigint, spentNow: bigint, available: bigint) => ({ holder: { kind: "key" as const, hash }, limit, spent: spentNow, periodStart: 0n, frozen: false, spentNow, available });
const line = (ltvBps: bigint, liquidatable: boolean) => ({
  ref: `${"ff".repeat(32)}#0`, debt: 60_000n * USD, value: 100_000n * USD, ltvBps, stopPrice: 1_700n * USD, liquidationPrice: 1_500n * USD, liquidatable, freeCollateral: 7n * USD,
  liquidation: { sale: 95_000n * USD, toPool: 60_000n * USD, surplus: 35_000n * USD, shortfall: 0n },
  cards: [card(KIN, 500n * USD, 35n * USD, 465n * USD), card(ME, 300n * USD, 0n, 300n * USD)],
  datum: { id: "11".repeat(32), borrower: "addr_test1me", owner: { kind: "key" as const, hash: ME }, debtNorm: 60_000n * USD, collateralQty: 50n * USD, creditLimit: 65_000n * USD, periodMs: 2_592_000_000n, cards: [], lovelace: 7_000_000n },
});
const raw = (lines: ReturnType<typeof line>[], wallet: Raw["wallet"] = null): Raw => ({
  now: 1, units: { stable: "u", collateral: "c", share: "s" },
  holders: { current: { holders: [{ hash: ME }] }, next: { holders: [{ hash: ME }, { hash: OP }] }, nextApply: 5 },
  market: { current: settings, next: null, nextApply: null },
  view: {
    now: 1, price: 2_000n * USD, fresh: true, feed: { price: 2_000n * USD, created: 0, expiry: 9, utxo: {} as never },
    pool: { utxo: {} as never, datum: datum as never, cash: 40_100n * USD, accrued: datum as never },
    shareValue: USD, utilizationBps: 5994n, supplyRateBps: 431n, lines: lines as never,
  },
  wallet,
  assets: [],
  markets: [],
});
const live = (r: Raw): MarketState => ({ status: "live", snapshot: toSnapshot(r) });
const lace = { connected: true, networkId: 0 };

describe("snapshot mapping", () => {
  it("names line states, reads the pool and the price, and flags the wallet's roles", () => {
    const s = toSnapshot(raw([line(6000n, false), line(7500n, false), line(8500n, true)], { address: "addr_test1me", keyHash: ME, stable: 5n, collateral: 7n, shares: 3n }));
    expect(s.lines.map((l) => l.state)).toEqual(["healthy", "watch", "liquidatable"]);
    expect(s.lines[0]).toMatchObject({ creditLimit: 65_000n * USD, collateralQty: 50n * USD, stopPrice: 1_700n * USD });
    expect(s.pool).toMatchObject({ cash: 40_100n * USD, borrowed: 60_000n * USD, supplyRateBps: 431n, shareValue: USD });
    expect(s.price).toMatchObject({ price: 2_000n * USD, fresh: true });
    expect(s.holders.pending?.applyAfter).toBe(5);
    expect(s.wallet?.roles).toEqual({ issuer: false, operator: false, holder: true });
    expect(s.lines[0].out).toEqual({ txHash: "ff".repeat(32), outputIndex: 0 });
    expect(debtLimit(s, 50n * USD)).toBe(70_000n * USD);
  });
  it("maps every market to a column: its pool, or none yet, and the wallet's shares", () => {
    const r = raw([]);
    const s = toSnapshot({ ...r, markets: [{ ticker: "tXAU", share: "s", view: r.view, shares: 3n }, { ticker: "tXAG", share: "s2", view: null, shares: 0n }] });
    expect(s.markets.map((m) => [m.ticker, m.share.unit, m.shares])).toEqual([["tXAU", "s", 3n], ["tXAG", "s2", 0n]]);
    expect(s.markets[0].pool).toEqual(s.pool);
    expect(s.markets[1].pool).toBeNull();
  });
  it("what a line can still lend: the credit limit left, then the price limit, then the pool's cash", () => {
    const s = toSnapshot(raw([line(6000n, false)]));
    expect(lineAvailable(s, s.lines[0])).toBe(5_000n * USD);
    expect(lineAvailable(s, { ...s.lines[0], creditLimit: 90_000n * USD })).toBe(10_000n * USD);
    expect(lineAvailable({ ...s, price: { ...s.price!, fresh: false } }, s.lines[0])).toBe(0n);
  });
  it("finds the wallet's cards on every line, with their index", () => {
    const s = toSnapshot(raw([line(6000n, false)]));
    expect(cardsOf(s, KIN).map((c) => [c.ix, c.card.available])).toEqual([[0, 465n * USD]]);
    expect(cardsOf(s, ME).map((c) => c.ix)).toEqual([1]);
    expect(cardsOf(s, OP)).toEqual([]);
  });
  it("a market with no pool yet has no pool, no price and no lines", () => {
    const s = toSnapshot({ ...raw([]), view: null });
    expect([s.pool, s.price, s.lines]).toEqual([null, null, []]);
    expect(debtLimit(s, 50n * USD)).toBe(0n);
  });
});

describe("why an action is off", () => {
  it("says the market is missing, and shows a read error in place of the actions", () => {
    expect(actionBlock({ status: "none" }, lace, "wallet")).toEqual({ reason: "Market not deployed", hide: false });
    expect(actionBlock({ status: "error", reason: "x" }, lace, "wallet")).toEqual({ reason: "x", hide: true });
  });
  it("hides the actions with no wallet or on the wrong network", () => {
    const market = live(raw([]));
    expect(actionBlock(market, { connected: false, networkId: null }, "wallet")).toEqual({ reason: "Connect Lace", hide: true });
    expect(actionBlock(market, { connected: true, networkId: 1 }, "wallet")).toEqual({ reason: "Switch Lace to Preprod", hide: true });
  });
  it("shows issuer and operator actions only to their key", () => {
    const stranger = live(raw([], { address: "a", keyHash: "bb".repeat(28), stable: 0n, collateral: 0n, shares: 0n }));
    expect(actionBlock(stranger, lace, "issuer")).toEqual({ reason: "Your wallet is not the issuer", hide: true });
    expect(actionBlock(stranger, lace, "operator")).toEqual({ reason: "Your wallet is not the operator", hide: true });
    expect(actionBlock(stranger, lace, "holder")).toEqual({ reason: "Your wallet is not enabled by the issuer", hide: false });
    expect(actionBlock(stranger, lace, "wallet")).toBeNull();
  });
});
