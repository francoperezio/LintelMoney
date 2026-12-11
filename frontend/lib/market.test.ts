import { describe, expect, it } from "vitest";

import { actionBlock, DEPLOYMENT, type MarketState, type Raw, toSnapshot } from "./market";

const OP = "ed7dd1fe0a2d8fd93ebf04a62e7399b51e80a4c1f8446c4030ff2571";
const ME = "aa".repeat(28);
const settings = { maxLtvBps: 7000n, feeBps: 1000n, liquidationDiscountBps: 1000n, graceMs: 259_200_000n, maxTermMs: 31_536_000_000n, liquidators: [OP] };
const attestation = { holders: [{ kind: "key" as const, hash: ME }], priceNum: 9n, priceDen: 10n, valuationRef: "00", priceValidUntil: 2e12 };
const loan = (callDeadline: number | null, flags: { healthy: boolean; callable: boolean; liquidatable: boolean }) => ({
  ref: `${"ff".repeat(32)}#0`, debt: 70_000n,
  datum: { id: "11".repeat(32), borrower: "addr_test1me", borrowerOwner: { kind: "key" as const, hash: ME }, lender: "addr_test1op", principalLeft: 66_000n, interestLeft: 4_000n, due: 3e12, collateralQty: 100_000n, feeBps: 1000n, lovelace: 3_500_000n, callDeadline },
  overdue: false, ...flags, liquidation: { sale: 81_000n, toLender: 70_000n, interestPart: 4_000n, surplus: 11_000n, fee: 400n },
});
const raw = (loans: Raw["loans"], wallet: Raw["wallet"] = null): Raw => ({
  now: 1, units: { stable: "u", collateral: "c" },
  issuer: { current: attestation, next: { ...attestation, priceNum: 1n, priceDen: 1n }, nextApply: 5 },
  market: { current: settings, next: null, nextApply: null },
  pools: [{ ref: `${"ee".repeat(32)}#1`, id: "22".repeat(32), cash: 33_500n, datum: { owner: { kind: "key", hash: OP }, repayTo: "addr_test1op", rateBpsYear: 1200n, maxTermMs: 1n } }],
  loans, wallet,
});
const live = (r: Raw): MarketState => ({ status: "live", snapshot: toSnapshot(r) });
const lace = { connected: true, networkId: 0 };

describe("snapshot mapping", () => {
  it("prices the token, names loan states and flags the wallet's roles", () => {
    const s = toSnapshot(raw([
      loan(null, { healthy: true, callable: false, liquidatable: false }),
      loan(null, { healthy: false, callable: true, liquidatable: false }),
      loan(9, { healthy: false, callable: false, liquidatable: false }),
      loan(9, { healthy: false, callable: false, liquidatable: true }),
      loan(null, { healthy: false, callable: false, liquidatable: false }),
    ], { address: "addr_test1me", keyHash: ME, stable: 5n, collateral: 7n }));
    expect(s.issuer.current.price).toBe(900_000n);
    expect(s.issuer.pending?.applyAfter).toBe(5);
    expect(s.loans.map((l) => l.state)).toEqual(["healthy", "callable", "called", "liquidatable", "unhealthy"]);
    expect([s.loans[0].collateralValue, s.loans[0].limit]).toEqual([90_000n, 63_000n]);
    expect(s.pools[0]).toMatchObject({ out: { outputIndex: 1 }, mine: false, rateBpsYear: 1200n });
    expect(s.wallet?.roles).toEqual({ issuer: false, operator: false, liquidator: false, holder: true });
    expect(s.activity[0].label).toBe(Object.keys(DEPLOYMENT.txs).at(-1));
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
  it("shows issuer, operator and liquidator actions only to their key", () => {
    const stranger = live(raw([], { address: "a", keyHash: "bb".repeat(28), stable: 0n, collateral: 0n }));
    expect(actionBlock(stranger, lace, "issuer")).toEqual({ reason: "Your wallet is not the issuer", hide: true });
    expect(actionBlock(stranger, lace, "operator")).toEqual({ reason: "Your wallet is not the operator", hide: true });
    expect(actionBlock(stranger, lace, "liquidator")).toEqual({ reason: "Your wallet is not in liquidators", hide: true });
    expect(actionBlock(stranger, lace, "holder")).toEqual({ reason: "Your wallet is not enabled by the issuer", hide: false });
    expect(actionBlock(stranger, lace, "wallet")).toBeNull();
    const operator = live(raw([], { address: "a", keyHash: OP, stable: 0n, collateral: 0n }));
    expect(actionBlock(operator, lace, "operator")).toBeNull();
    expect(actionBlock(operator, lace, "liquidator")).toBeNull();
    expect(actionBlock(operator, lace, "issuer")?.hide).toBe(true);
  });
});
