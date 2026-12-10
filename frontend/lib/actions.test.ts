import { describe, expect, it } from "vitest";

import { recommendedActions, type WalletState } from "./actions";
import { formatUnits, toHoldings } from "./assets";

const POLICY = "ab".repeat(28);
const base: WalletState = { installed: true, connected: true, networkId: 0, holdings: [], marketLive: false };
const ada = { unit: "lovelace", quantity: "1250500000" };
const token = { unit: POLICY + "53544b592d415054", quantity: "100000" }; // "STKY-APT"
const ids = (state: WalletState) => recommendedActions(state).map((c) => c.id);

describe("recommended actions", () => {
  it("asks to install Lace when it is missing", () => {
    expect(ids({ ...base, installed: false, connected: false })).toEqual(["install"]);
  });
  it("asks to connect when Lace is there", () => {
    expect(ids({ ...base, connected: false })).toEqual(["connect"]);
  });
  it("only warns on the wrong network", () => {
    expect(ids({ ...base, networkId: 1 })).toEqual(["network"]);
  });
  it("offers the faucet to a wallet with only ada", () => {
    expect(ids({ ...base, holdings: toHoldings([ada]) })).toEqual(["assets", "faucet"]);
  });
  it("offers the protocol actions to a wallet with tokens, marked soon until a market is live", () => {
    const holdings = toHoldings([token, ada]);
    const chips = recommendedActions({ ...base, holdings });
    expect(chips.map((c) => c.id)).toEqual(["assets", "asset", "lend", "borrow", "repay"]);
    expect(chips[1].label).toBe("What can I borrow against STKY-APT?");
    expect(chips.filter((c) => c.kind === "action").every((c) => c.kind === "action" && c.soon)).toBe(true);
    const live = recommendedActions({ ...base, holdings, marketLive: true });
    expect(live.some((c) => c.kind === "action" && c.soon)).toBe(false);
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
