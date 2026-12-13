import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";
import { deserializeDatum, serializeData } from "@meshsdk/core";
import { nftNameFromRef } from "@contracts-library/meshjs";

import {
  action, afterSpend, assetFromParam, assetParam, derive, marketsOf, type Deployment, cardFromJson, cardToData, kycFromJson, kycToData, type LineDatum, lineDatumFromJson, lineDatumToData, marketSettingsFromJson,
  marketSettingsToData, type PoolDatum, poolDatumFromJson, poolDatumToData, priceFromJson, priceToData, spendProblem,
} from "./lending.js";
import { DAY_MS, debtOf, RAY } from "./quote.js";

const addr = "addr_test1qrkhm507pgkclkf7huz2vtnnnx63aq9yc8uygmzqxrlj2uwswd8hdxw7lrzygsqqn0rn95rytg2r5t2zrpwf792xlzkshwgvkd";
const T0 = 1_797_000_000_000n;
const rosa: LineDatum = {
  id: "ab".repeat(32), owner: { kind: "key", hash: "ed".repeat(28) }, borrower: addr, debtNorm: 0n, collateralQty: 1_000000n,
  creditLimit: 1_000_000000n, periodMs: 30n * DAY_MS,
  cards: [
    { holder: { kind: "key", hash: "a1".repeat(28) }, limit: 500_000000n, spent: 0n, periodStart: T0, frozen: false },
    { holder: { kind: "script", hash: "b2".repeat(28) }, limit: 200_000000n, spent: 0n, periodStart: T0, frozen: true },
  ],
  lovelace: 7_000_000n,
  due: T0 + 365n * 86_400_000n,
};
const roundTrip = (d: Parameters<typeof serializeData>[0]) => deserializeDatum(serializeData(d));

describe("datums", () => {
  it("round-trips a line and its cards", () => {
    expect(lineDatumFromJson(roundTrip(lineDatumToData(rosa)), 0)).toEqual(rosa);
    const empty = { ...rosa, cards: [] };
    expect(lineDatumFromJson(roundTrip(lineDatumToData(empty)), 0)).toEqual(empty);
    for (const c of rosa.cards) expect(cardFromJson(roundTrip(cardToData(c)))).toEqual(c);
  });
  it("encodes a card in types.ak field order, frozen as Bool", () => {
    // Card { holder: VerificationKey(h), limit, spent, period_start, frozen: True }
    const c = { holder: { kind: "key" as const, hash: "ed".repeat(28) }, limit: 1n, spent: 2n, periodStart: 3n, frozen: true };
    expect(serializeData(cardToData(c))).toBe(`d8799fd8799f581c${"ed".repeat(28)}ff010203d87a80ff`);
  });
  it("numbers the actions as types.ak", () => {
    expect(serializeData(action.openLine(1, 2))).toBe("d87c9f0102ff");
    expect(serializeData(action.collect(5n, 0, 1))).toBe("d905059f050001ff"); // constructor 12: tag 1280 + (12 - 7)
    expect(serializeData(action.spend(0, 9n, 1, 2))).toBe("d87e9f00090102ff");
  });
  it("round-trips a pool", () => {
    const p: PoolDatum = { totalShares: 100_100_000000n, borrowedNorm: 60_000_000000n, index: 1_080_000_000_000_000_000n, lastAccrual: 1_797_000_000_000n, reserve: 480_000000n, rateBpsYear: 800n, feeBps: 1000n };
    expect(poolDatumFromJson(roundTrip(poolDatumToData(p)))).toEqual(p);
  });
  it("round-trips the settings", () => {
    const s = { rateBpsYear: 800n, feeBps: 1000n, maxLtvBps: 7000n, liquidationThresholdBps: 8000n, liquidationBonusBps: 500n, liquidationFeeBps: 100n, oraclePolicy: "c4".repeat(28), oracleName: "4f7261636c6546656564", oracleScale: 1_000_000n, oracleMaxAgeMs: 3_600_000n, graceMs: 604_800_000n };
    expect(marketSettingsFromJson(roundTrip(marketSettingsToData(s)))).toEqual(s);
    const k = { holders: [{ kind: "key" as const, hash: "ed".repeat(28) }, { kind: "script" as const, hash: "c2".repeat(28) }] };
    expect(kycFromJson(roundTrip(kycToData(k)))).toEqual(k);
  });
  it("reads and writes Charli3's GenericData feed", () => {
    // The example datum of Charli3-Official/oracle-integration-aiken.
    const example = "d8799fd87b9fa3001a00077d62011b0000018d7b69e768021b0000018d7ba0d5e8ffff";
    const p = priceFromJson(deserializeDatum(example));
    expect(p).toEqual({ price: 490_850n, created: 0x18d7b69e768, expiry: 0x18d7ba0d5e8 });
    expect(serializeData(priceToData(p))).toBe(example);
  });
  it("names lines like market.ak id_of", () => {
    // blake2b_256 of the serialised OutputReference, as `id_of` in market.ak.
    expect(nftNameFromRef({ txHash: "00".repeat(32), outputIndex: 0 })).toHaveLength(64);
  });
});

describe("spend", () => {
  // lXAU at 2,000 with the demo settings: 1 lXAU borrows up to 1,400.
  const s = { rateBpsYear: 800n, feeBps: 1000n, maxLtvBps: 7000n, liquidationThresholdBps: 8000n, liquidationBonusBps: 500n, liquidationFeeBps: 100n, oraclePolicy: "", oracleName: "", oracleScale: 1_000_000n, oracleMaxAgeMs: 3_600_000n, graceMs: 604_800_000n };
  const price = 2000_000000n, cash = 100_000_000000n;
  const open = { ...rosa, cards: rosa.cards.map((c) => ({ ...c, frozen: false })) };
  it("draws on the card and the line", () => {
    expect(spendProblem(open, 0, 35_000000n, T0 + 1000n, RAY, price, s, cash)).toBeNull();
    const { datum, norm } = afterSpend(open, 0, 35_000000n, T0 + 1000n, RAY);
    expect(norm).toBe(35_000000n);
    expect(datum.debtNorm).toBe(35_000000n);
    expect(datum.cards[0]).toEqual({ ...open.cards[0], spent: 35_000000n });
    expect(datum.cards[1]).toEqual(open.cards[1]);
  });
  it("refuses what the validator refuses", () => {
    const brother = { ...open, cards: [open.cards[0]!, { ...open.cards[1]!, spent: 190_000000n }] };
    expect(spendProblem(brother, 1, 20_000000n, T0 + 1000n, RAY, price, s, cash)).toMatch(/card's limit/);
    expect(spendProblem(rosa, 1, 1n, T0, RAY, price, s, cash)).toMatch(/frozen/);
    expect(spendProblem(open, 2, 1n, T0, RAY, price, s, cash)).toMatch(/no card/);
    expect(spendProblem(open, 0, 0n, T0, RAY, price, s, cash)).toMatch(/above zero/);
    expect(spendProblem(open, 0, 10n, T0, RAY, price, s, 9n)).toMatch(/pool/);
    expect(spendProblem({ ...open, creditLimit: 30_000000n }, 0, 35_000000n, T0, RAY, price, s, cash)).toMatch(/credit limit/);
    // At 1,400 with 1,000 owed, cards stop.
    const owing = { ...open, debtNorm: 1_000_000000n, creditLimit: 2_000_000000n };
    expect(spendProblem(owing, 0, 1n, T0, RAY, 1400_000000n, s, cash)).toMatch(/borrow limit/);
  });
  it("restarts a card's period after period_ms", () => {
    const brother = { ...open, cards: [open.cards[0]!, { ...open.cards[1]!, spent: 190_000000n }] };
    const later = T0 + 30n * DAY_MS;
    expect(spendProblem(brother, 1, 20_000000n, later, RAY, price, s, cash)).toBeNull();
    expect(spendProblem({ ...rosa, due: T0 }, 0, 1n, T0 + 1n, RAY, price, s, cash)).toMatch(/due date/);
    const { datum } = afterSpend(brother, 1, 20_000000n, later, RAY);
    expect(datum.cards[1]).toMatchObject({ spent: 20_000000n, periodStart: later });
  });
  it("rounds the new debt up, like the validator", () => {
    const index = RAY + RAY / 3n;
    const { datum } = afterSpend(open, 0, 10n, T0, index);
    expect(debtOf(datum.debtNorm, index)).toBeGreaterThanOrEqual(10n);
  });
});

describe("alreadyRegistered", () => {
  it("reads the script hashes out of a StakeKeyRegisteredDELEG rejection", async () => {
    const { alreadyRegistered } = await import("./setup.js");
    const a = "f4c94353e295dde8ab9910418004d16deeb6a2aab0c394e0d7a531cf", b = "c7a7981cf124dfa2c32d66f96f50d0c861177c315c73ff6dd8ecdce9";
    const inner = JSON.stringify({ error: [a, b].map((h) => `ConwayCertsFailure (CertFailure (DelegFailure (StakeKeyRegisteredDELEG (ScriptHashObj (ScriptHash "${h}")))))`) });
    expect(alreadyRegistered({ data: { status_code: 400, message: inner } })).toEqual([a, b]);
    expect(alreadyRegistered(new Error("ConwayWithdrawalsMissingAccounts"))).toEqual([]);
  });
});

describe("asset records", () => {
  it("binds decimals and ticker into rwa_issuance's parameter and reads them back", () => {
    expect(assetParam("tAG", 2)).toBe("02744147");
    expect(assetFromParam("02744147")).toEqual({ ticker: "tAG", decimals: 2 });
    for (const bad of ["", "02", "zz744147", "1374"]) expect(() => assetFromParam(bad)).toThrow();
    expect(() => assetParam("has space", 6)).toThrow(/ticker/);
    expect(() => assetParam("tAG", 19)).toThrow(/Decimals/);
  });
  it("derives one policy per record, the collateral unchanged", () => {
    const dep = JSON.parse(readFileSync(new URL("../../deployments/preprod.json", import.meta.url), "utf8")) as Deployment;
    const i = derive(dep).issuer!;
    expect(i.policy).toBe(dep.summary!.collateralPolicy);
    expect(i.collateral.ticker).toBe("tXAU");
    const ag = i.asset(assetParam("tAG", 2)), ag6 = i.asset(assetParam("tAG", 6));
    expect(ag).toMatchObject({ ticker: "tAG", decimals: 2, unit: ag.policy + "744147" });
    expect(new Set([i.policy, ag.policy, ag6.policy]).size).toBe(3);
    expect(ag.transfer.hash).not.toBe(i.transfer.hash);
  });
  it("lists every market, the first unchanged, each later one with its own collateral and market script", () => {
    const dep = JSON.parse(readFileSync(new URL("../../deployments/preprod.json", import.meta.url), "utf8")) as Deployment;
    const all = marketsOf(dep);
    expect(all.map((d) => d.collateral.ticker)).toEqual(["tXAU", "tXAG", "tUSTB"]);
    expect(derive(all[0]!).market!.hash).toBe(dep.summary!.market);
    for (const [i, m] of dep.markets!.entries()) {
      const w = derive(all[i + 1]!);
      expect(w.issuer!.policy).toBe(m.summary!.collateralPolicy);
      expect(w.issuer!.policy).toBe(derive(dep).issuer!.asset(m.collateral.param!).policy);
      expect(w.market!.hash).toBe(m.summary!.market);
    }
  });
});
