import { describe, expect, it } from "vitest";
import { deserializeDatum, serializeData } from "@meshsdk/core";
import { nftNameFromRef } from "@contracts-library/meshjs";

import {
  kycFromJson, kycToData, type LoanDatum, loanDatumFromJson, loanDatumToData, marketSettingsFromJson, marketSettingsToData,
  type PoolDatum, poolDatumFromJson, poolDatumToData, priceFromJson, priceToData,
} from "./lending.js";

const addr = "addr_test1qrkhm507pgkclkf7huz2vtnnnx63aq9yc8uygmzqxrlj2uwswd8hdxw7lrzygsqqn0rn95rytg2r5t2zrpwf792xlzkshwgvkd";
const roundTrip = (d: Parameters<typeof serializeData>[0]) => deserializeDatum(serializeData(d));

describe("datums", () => {
  it("round-trips a loan", () => {
    const l: LoanDatum = { id: "ab".repeat(32), borrower: addr, owner: { kind: "key", hash: "ed".repeat(28) }, debtNorm: 60_000_000000n, collateralQty: 50_000000n, lovelace: 3_000_000n };
    expect(loanDatumFromJson(roundTrip(loanDatumToData(l)), 0)).toEqual(l);
  });
  it("round-trips a pool", () => {
    const p: PoolDatum = { totalShares: 100_100_000000n, borrowedNorm: 60_000_000000n, index: 1_080_000_000_000_000_000n, lastAccrual: 1_797_000_000_000n, reserve: 480_000000n, rateBpsYear: 800n, feeBps: 1000n };
    expect(poolDatumFromJson(roundTrip(poolDatumToData(p)))).toEqual(p);
  });
  it("round-trips the settings", () => {
    const s = { rateBpsYear: 800n, feeBps: 1000n, maxLtvBps: 7000n, liquidationThresholdBps: 8000n, liquidationDiscountBps: 500n, oraclePolicy: "c4".repeat(28), oracleName: "4f7261636c6546656564", oracleScale: 1_000_000n, oracleMaxAgeMs: 3_600_000n };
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
  it("names loans like market.ak id_of", () => {
    // blake2b_256 of the serialised OutputReference, as `id_of` in market.ak.
    expect(nftNameFromRef({ txHash: "00".repeat(32), outputIndex: 0 })).toHaveLength(64);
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
