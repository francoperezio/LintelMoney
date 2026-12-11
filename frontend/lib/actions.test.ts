import { describe, expect, it } from "vitest";

import { suggestions, type SessionState } from "./actions";
import { formatUnits, parseUnits, toHoldings } from "./assets";

const POLICY = "ab".repeat(28);
const base: SessionState = { view: "user", installed: true, connected: true, networkId: 0, market: true, holder: false, hasStable: false, hasCollateral: false, myPools: [], loans: [] };
const ada = { unit: "lovelace", quantity: "1250500000" };
const token = { unit: POLICY + "53544b592d415054", quantity: "100000" }; // "STKY-APT"
const ids = (state: SessionState) => suggestions(state).map((s) => s.id);

describe("suggestions", () => {
  const enabled = (state: SessionState) => suggestions(state).filter((s) => !(s.kind === "card" && s.disabled)).map((s) => s.id);
  it("offers only the wallet while there is no market", () => {
    expect(ids({ ...base, market: false, connected: false, installed: false })).toEqual(["install"]);
    expect(ids({ ...base, market: false })).toEqual([]);
  });
  it("only warns on the wrong network", () => {
    expect(ids({ ...base, networkId: 1, hasStable: true })).toEqual(["network"]);
  });
  it("puts connect first and still lists every task with no wallet", () => {
    expect(ids({ ...base, connected: false })).toEqual(["connect", "verify", "quote", "pay", "add", "cure", "assets"]);
  });
  it("user: every task, the ones it cannot do yet disabled with a reason", () => {
    expect(enabled(base)).toEqual(["verify", "assets"]);
    const quote = suggestions(base).find((s) => s.id === "quote");
    expect(quote?.kind === "card" && quote.disabled).toBe("Get verified first");
    expect(ids(base)).not.toContain("faucet");
  });
  it("user with LTL and enabled: borrow", () => {
    expect(enabled({ ...base, hasCollateral: true, holder: true })).toEqual(["verify", "quote", "assets"]);
  });
  it("user with a loan: pay and add collateral; a called loan can be cured", () => {
    const state = { ...base, loans: [{ id: "a7a7a7a7", state: "healthy" as const, callDeadline: null }, { id: "b3b3b3b3", state: "called" as const, callDeadline: Date.UTC(2026, 11, 14) }] };
    expect(enabled(state)).toEqual(["verify", "pay:a7a7a7a7", "pay:b3b3b3b3", "add:a7a7a7a7", "add:b3b3b3b3", "cure:b3b3b3b3", "assets"]);
    expect(suggestions(state).find((s) => s.id === "cure:b3b3b3b3")?.label).toBe("Cure loan b3b3b3… by Dec 14, 2026");
  });
  it("provider: the faucet always, a pool once there is USDrf, manage once there is a pool", () => {
    expect(enabled({ ...base, view: "provider" })).toEqual(["faucet", "pools"]);
    expect(enabled({ ...base, view: "provider", hasStable: true, myPools: ["c1c1c1c1"] })).toEqual(["faucet", "lend", "pool:c1c1c1c1", "pools"]);
  });
  it("issuer and admin: their tasks", () => {
    expect(ids({ ...base, view: "issuer" })).toEqual(["price", "holders", "mint"]);
    expect(ids({ ...base, view: "admin", connected: false })).toEqual(["connect", "risk", "loans", "settings", "activity"]);
  });
});

describe("holdings", () => {
  it("puts ada first and formats quantities", () => {
    const [first, second] = toHoldings([token, ada]);
    expect([first.name, first.display]).toEqual(["ADA", "1,250.5"]);
    expect([second.name, second.display, second.policyId]).toEqual(["STKY-APT", "100,000", POLICY]);
  });
  it("formats and parses amounts", () => {
    expect(formatUnits(1n, 6)).toBe("0.000001");
    expect(formatUnits(2_000_000n, 6)).toBe("2");
    expect(parseUnits("20,000.5", 6)).toBe(20_000_500_000n);
    expect(parseUnits("1.1234567", 6)).toBeNull();
    expect(parseUnits("abc", 6)).toBeNull();
  });
});
