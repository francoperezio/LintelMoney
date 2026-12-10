import { describe, expect, it } from "vitest";

import { actionBlock, loadMarket, type DemoRole, type Need } from "./market";

const lace = { connected: true, networkId: 0 };
const demo = (as: DemoRole | null, address: string | null = null) => loadMarket({ demo: true, as, address });

describe("market snapshot", () => {
  it("answers no market until one is deployed", async () => {
    expect(await loadMarket({ demo: false, as: null, address: "addr_test1x" })).toEqual({ status: "none" });
  });
  it("serves the ticket's demo values only when asked", async () => {
    const market = await demo(null);
    if (market.status !== "live") throw new Error("expected the fixture");
    const { pool, loans, wallet } = market.snapshot;
    expect(market.demo).toBe(true);
    expect(pool.cash + pool.outstanding).toBe(100_000_000000n);
    expect(pool.outstanding).toBe(loans.reduce((sum, l) => sum + l.principalLeft, 0n)); // invariant I5
    expect(loans.map((l) => l.state)).toEqual(["healthy", "called"]);
    expect(loans.every((l) => l.debt === l.principalLeft + l.interestLeft)).toBe(true);
    expect(wallet).toBeNull();
  });
});

describe("why an action is off", () => {
  it("says the market is missing and keeps the buttons visible", async () => {
    expect(actionBlock({ status: "none" }, lace, "wallet")).toEqual({ reason: "Market not deployed", hide: false });
  });
  it("hides the actions with no wallet or on the wrong network", async () => {
    const market = await demo(null);
    expect(actionBlock(market, { connected: false, networkId: null }, "wallet")).toEqual({ reason: "Connect Lace", hide: true });
    expect(actionBlock(market, { connected: true, networkId: 1 }, "wallet")).toEqual({ reason: "Switch Lace to Preprod", hide: true });
  });
  it("shows issuer, operator and liquidator actions only to their key", async () => {
    const stranger = await demo(null, "addr_test1stranger");
    const hidden = (need: Need) => actionBlock(stranger, lace, need);
    expect(hidden("issuer")).toEqual({ reason: "Your wallet is not the issuer", hide: true });
    expect(hidden("operator")).toEqual({ reason: "Your wallet is not the operator", hide: true });
    expect(hidden("liquidator")).toEqual({ reason: "Your wallet is not in liquidators", hide: true });
    expect(hidden("holder")).toEqual({ reason: "Your wallet is not enabled by the issuer", hide: false });
    expect(actionBlock(await demo("issuer"), lace, "issuer").hide).toBe(false);
    expect(actionBlock(await demo("issuer"), lace, "operator").hide).toBe(true);
    expect(actionBlock(await demo("operator"), lace, "liquidator").hide).toBe(false);
    expect(actionBlock(await demo("borrower"), lace, "holder").reason).toBe("Example data: nothing is signed");
  });
});
