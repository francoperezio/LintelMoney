import { describe, expect, it } from "vitest";

import { suggestions, type SessionState } from "./actions";
import { formatUnits, marketHoldings, parseUnits, toHoldings } from "./assets";

const POLICY = "ab".repeat(28);
const base: SessionState = { view: "user", installed: true, connected: true, networkId: 0, market: true, pool: true, holder: false, issuer: false, assets: [{ unit: `${POLICY}74584155`, ticker: "lXAU" }], hasStable: false, hasCollateral: false, hasShares: false, ticker: "lXAU", free: "0", lines: 0, owed: null };
const ada = { unit: "lovelace", quantity: "1250500000" };
const token = { unit: POLICY + "74584155", quantity: "100000" };
const ids = (state: SessionState) => suggestions(state).map((s) => s.id);

describe("suggestions", () => {
  const enabled = (state: SessionState) => suggestions(state).filter((s) => !(s.kind === "card" && s.disabled)).map((s) => s.id);
  const reason = (state: SessionState, id: string) => { const s = suggestions(state).find((x) => x.id === id); return s?.kind === "card" ? s.disabled : undefined; };
  it("offers only the wallet while there is no market", () => {
    expect(ids({ ...base, market: false, connected: false, installed: false })).toEqual(["install"]);
    expect(ids({ ...base, market: false })).toEqual([]);
  });
  it("only warns on the wrong network", () => {
    expect(ids({ ...base, networkId: 1, hasStable: true })).toEqual(["network"]);
  });
  it("offers only the wallet, and no task, while none is connected", () => {
    expect(ids({ ...base, connected: false })).toEqual(["connect"]);
    expect(ids({ ...base, view: "provider", connected: false, installed: false })).toEqual(["install"]);
  });
  it("user with no wallet: no task at all, not even disabled; only the way to connect", () => {
    for (const state of [base, { ...base, lines: 2, owed: "5" }, { ...base, pool: false }]) {
      expect(suggestions({ ...state, connected: false })).toEqual([{ id: "connect", label: "Connect Lace", kind: "connect" }]);
      expect(ids({ ...state, connected: false, installed: false })).toEqual(["install"]);
    }
  });
  it("user with no line and no allowance: Send money, primary, and the quiet test assets; off with the reason while no market has a pool", () => {
    expect(ids(base)).toEqual(["send", "verify"]);
    expect(suggestions(base)[0]).toMatchObject({ label: "Send money", primary: true, ref: { card: "send" } });
    expect(reason({ ...base, pool: false }, "send")).toMatch(/not created/);
    expect(ids(base)).not.toContain("faucet");
  });
  it("user whose lines owe: Send money, then Repay with the total", () => {
    const owes = { ...base, lines: 2, owed: "225.74" };
    expect(ids(owes)).toEqual(["send", "repay", "manage", "verify"]);
    expect(suggestions(owes)[1]).toMatchObject({ label: "Repay", note: "225.74 owed", ref: { card: "repay" } });
    expect(ids({ ...base, owed: "1" })).toEqual(["send", "repay", "verify"]);
  });
  it("user who owns a line and owes nothing: Send money and a quiet Manage my line, no Repay", () => {
    const owns = { ...base, lines: 1 };
    expect(ids(owns)).toEqual(["send", "manage", "verify"]);
    expect(suggestions(owns)[1]).toMatchObject({ label: "Manage my line", note: "1 line", quiet: true, ref: { card: "manage" } });
    expect(enabled(owns)).toEqual(["send", "manage", "verify"]);
  });
  it("user holding only an allowance: Send money and test assets (the allowance is a source inside it)", () => {
    expect(ids({ ...base, holder: false, lines: 0, owed: null })).toEqual(["send", "verify"]);
  });
  it("provider: faucet always, deposit with USDrf once a pool exists, withdraw with shares", () => {
    expect(ids({ ...base, view: "provider" })).toEqual(["faucet", "deposit", "withdraw"]);
    expect(enabled({ ...base, view: "provider" })).toEqual(["faucet"]);
    expect(enabled({ ...base, view: "provider", hasStable: true, hasShares: true })).toEqual(["faucet", "deposit", "withdraw"]);
    expect(enabled({ ...base, view: "provider", pool: false, hasStable: true })).toEqual(["faucet"]);
    expect(reason({ ...base, view: "provider" }, "withdraw")).toBe("You hold no shares of any market");
    expect(suggestions({ ...base, view: "provider" }).map((s) => s.kind === "card" && [s.label, Boolean(s.quiet), Boolean(s.primary)])).toEqual([["Get test USDrf", true, false], ["Deposit", false, true], ["Withdraw", false, false]]);
  });
  it("provider: no wallet, no task at all, not even disabled: only the way to connect", () => {
    expect(ids({ ...base, view: "provider", connected: false, hasStable: true, hasShares: true })).toEqual(["connect"]);
    expect(ids({ ...base, view: "provider", networkId: 1, hasStable: true })).toEqual(["network"]);
  });
});

describe("issuer", () => {
  const ag = { unit: `${"cd".repeat(28)}744147`, ticker: "tAG" };
  const issuer = { ...base, view: "issuer" as const, assets: [...base.assets, ag] };
  it("lists the issuer's tasks, then mint and transfer per asset", () => {
    expect(ids({ ...issuer, issuer: true })).toEqual(["asset", "holders", `mint:${POLICY}74584155`, `transfer:${POLICY}74584155`, `mint:${ag.unit}`, `transfer:${ag.unit}`]);
    expect(suggestions({ ...issuer, issuer: true })[4]).toMatchObject({ label: "Mint tAG", ref: { card: "mint", id: ag.unit } });
    expect(suggestions({ ...issuer, issuer: true }).every((s) => s.kind === "card" && !s.disabled)).toBe(true);
  });
  it("shows another wallet every task, disabled until it connects the issuer key", () => {
    const shown = suggestions(issuer);
    expect(shown).toHaveLength(6);
    expect(shown.every((s) => s.kind === "card" && s.disabled === "Connect the issuer wallet")).toBe(true);
  });
});

describe("holdings", () => {
  it("puts ada first and formats quantities", () => {
    const [first, second] = toHoldings([token, ada]);
    expect([first.name, first.display]).toEqual(["ADA", "1,250.5"]);
    expect([second.display, second.policyId]).toEqual(["100,000", POLICY]);
  });
  it("shows only ada and the tokens the market knows", () => {
    const other = { unit: POLICY + "4c544c", quantity: "5" };
    const shown = marketHoldings(toHoldings([token, other, ada]), [token.unit]);
    expect(shown.map((h) => h.unit)).toEqual(["lovelace", token.unit]);
  });
  it("formats and parses amounts", () => {
    expect(formatUnits(1n, 6)).toBe("0.000001");
    expect(formatUnits(2_000_000n, 6)).toBe("2");
    expect(parseUnits("20,000.5", 6)).toBe(20_000_500_000n);
    expect(parseUnits("1.1234567", 6)).toBeNull();
    expect(parseUnits("abc", 6)).toBeNull();
  });
});
