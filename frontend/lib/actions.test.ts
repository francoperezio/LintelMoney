import { describe, expect, it } from "vitest";

import { suggestions, type SessionState } from "./actions";
import { formatUnits, parseUnits, toHoldings } from "./assets";

const POLICY = "ab".repeat(28);
const base: SessionState = { view: "user", installed: true, connected: true, networkId: 0, market: true, holder: false, hasStable: false, hasCollateral: false, loans: [] };
const ada = { unit: "lovelace", quantity: "1250500000" };
const token = { unit: POLICY + "53544b592d415054", quantity: "100000" }; // "STKY-APT"
const ids = (state: SessionState) => suggestions(state).map((s) => s.id);

describe("suggestions", () => {
  it("offers only the wallet while there is no market", () => {
    expect(ids({ ...base, market: false, connected: false, installed: false })).toEqual(["install"]);
    expect(ids({ ...base, market: false })).toEqual([]);
  });
  it("only warns on the wrong network", () => {
    expect(ids({ ...base, networkId: 1, hasStable: true })).toEqual(["network"]);
  });
  it("shows read-only cards and the connect button with no wallet", () => {
    expect(ids({ ...base, connected: false })).toEqual(["assets", "connect"]);
  });
  it("user with nothing yet: get verified, never the faucet", () => {
    expect(ids(base)).toEqual(["verify", "assets"]);
    expect(ids({ ...base, hasStable: true })).toEqual(["verify", "assets"]);
    expect(ids({ ...base, hasCollateral: true })).toEqual(["verify", "assets"]);
  });
  it("user with LTL and enabled: borrow against it", () => {
    expect(ids({ ...base, hasCollateral: true, holder: true })).toEqual(["quote", "assets"]);
  });
  it("provider: the faucet until there is USDrf, then open a pool", () => {
    expect(ids({ ...base, view: "provider" })).toEqual(["faucet", "pools"]);
    expect(ids({ ...base, view: "provider", hasStable: true })).toEqual(["lend", "pools"]);
  });
  it("with a loan: pay and add collateral", () => {
    expect(ids({ ...base, hasCollateral: true, holder: true, loans: [{ id: "a7a7a7a7", state: "healthy", callDeadline: null }] })).toEqual(["quote", "pay:a7a7a7a7", "add:a7a7a7a7", "assets"]);
  });
  it("puts a called loan and its deadline first", () => {
    const state = { ...base, loans: [{ id: "a7a7a7a7", state: "healthy" as const, callDeadline: null }, { id: "b3b3b3b3", state: "called" as const, callDeadline: Date.UTC(2026, 11, 14) }] };
    expect(ids(state)).toEqual(["loan:b3b3b3b3", "verify", "pay:a7a7a7a7", "add:a7a7a7a7", "assets"]);
    expect(suggestions(state)[0].label).toBe("Loan b3b3b3… was called: cure it by Dec 14, 2026");
  });
  it("follows the screen", () => {
    expect(ids({ ...base, view: "issuer", hasStable: true, hasCollateral: true, holder: true })).toEqual(["price", "holders"]);
    expect(ids({ ...base, view: "admin", connected: false })).toEqual(["risk", "loans", "settings", "activity", "connect"]);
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
