import { describe, expect, it } from "vitest";

import { suggestions, type SessionState } from "./actions";
import { formatUnits, toHoldings } from "./assets";

const POLICY = "ab".repeat(28);
const base: SessionState = { view: "user", installed: true, connected: true, networkId: 0, market: true, holder: true, hasCollateral: true, hasShares: false, loans: [] };
const ada = { unit: "lovelace", quantity: "1250500000" };
const token = { unit: POLICY + "53544b592d415054", quantity: "100000" }; // "STKY-APT"
const ids = (state: SessionState) => suggestions(state).map((s) => s.id);

describe("suggestions", () => {
  it("offers the example data and the wallet while there is no market", () => {
    expect(ids({ ...base, market: false, connected: false, installed: false })).toEqual(["demo", "install"]);
    expect(ids({ ...base, market: false, connected: false })).toEqual(["demo", "connect"]);
    expect(ids({ ...base, market: false })).toEqual(["demo"]);
  });
  it("only warns on the wrong network", () => {
    expect(ids({ ...base, networkId: 1 })).toEqual(["network"]);
  });
  it("lets a visitor with no wallet read a loan quote", () => {
    expect(ids({ ...base, connected: false })).toEqual(["quote", "connect"]);
  });
  it("sends an unverified wallet to get verified, not to borrow", () => {
    expect(ids({ ...base, holder: false })).toEqual(["verify", "assets"]);
  });
  it("offers a loan to an enabled holder with collateral", () => {
    expect(ids(base)).toEqual(["quote", "assets"]);
    expect(ids({ ...base, hasCollateral: false })).toEqual(["assets"]);
  });
  it("puts a called loan first", () => {
    const state = { ...base, loans: [{ id: "a7a7a7a7", state: "healthy" as const }, { id: "b3b3b3b3", state: "called" as const }] };
    expect(ids(state)).toEqual(["loan:b3b3b3b3", "quote", "loan:a7a7a7a7", "assets"]);
    expect(suggestions(state)[0].label).toBe("Loan b3b3b3… needs attention: what can I do?");
  });
  it("follows the screen", () => {
    expect(ids({ ...base, view: "provider" })).toEqual(["pool", "position"]);
    expect(ids({ ...base, view: "provider", connected: false })).toEqual(["pool", "connect"]);
    expect(ids({ ...base, view: "issuer" })).toEqual(["price", "holders"]);
    expect(ids({ ...base, view: "admin" })).toEqual(["risk", "loans", "settings", "activity"]);
  });
});

describe("holdings", () => {
  it("puts ada first and formats quantities", () => {
    const [first, second] = toHoldings([token, ada]);
    expect([first.name, first.display]).toEqual(["ADA", "1,250.5"]);
    expect([second.name, second.display, second.policyId]).toEqual(["STKY-APT", "100,000", POLICY]);
  });
  it("formats small and whole amounts", () => {
    expect(formatUnits(1n, 6)).toBe("0.000001");
    expect(formatUnits(2_000_000n, 6)).toBe("2");
  });
});
