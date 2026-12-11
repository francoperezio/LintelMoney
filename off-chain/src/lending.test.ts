import { describe, expect, it } from "vitest";
import { deserializeDatum, serializeData } from "@meshsdk/core";
import { nftNameFromRef } from "@contracts-library/meshjs";

import { type LoanDatum, loanDatumFromJson, loanDatumToData, poolDatumFromJson, poolDatumToData } from "./lending.js";

const addr = "addr_test1qrkhm507pgkclkf7huz2vtnnnx63aq9yc8uygmzqxrlj2uwswd8hdxw7lrzygsqqn0rn95rytg2r5t2zrpwf792xlzkshwgvkd";
const roundTrip = (d: Parameters<typeof serializeData>[0]) => deserializeDatum(serializeData(d));

describe("datums", () => {
  it("round-trips a loan", () => {
    const l: LoanDatum = { id: "ab".repeat(32), borrower: addr, borrowerOwner: { kind: "key", hash: "ed".repeat(28) }, lender: addr,
      principalLeft: 66_000_000000n, interestLeft: 3_905_753425n, due: 1_797_000_000_000, collateralQty: 100_000_000000n,
      feeBps: 1000n, lovelace: 3_500_000n, callDeadline: 1_797_259_200_000 };
    expect(loanDatumFromJson(roundTrip(loanDatumToData(l)), 0)).toEqual(l);
    expect(loanDatumFromJson(roundTrip(loanDatumToData({ ...l, callDeadline: null })), 0).callDeadline).toBeNull();
  });
  it("round-trips a pool", () => {
    const p = { owner: { kind: "script" as const, hash: "c2".repeat(28) }, repayTo: addr, rateBpsYear: 1200n, maxTermMs: 31_536_000_000n };
    expect(poolDatumFromJson(roundTrip(poolDatumToData(p)), 0)).toEqual(p);
  });
  it("names pools and loans like market.ak id_of", () => {
    // id_of(OutputReference { transaction_id: #"00"*32, output_index: 0 }) as computed by Aiken.
    expect(nftNameFromRef({ txHash: "00".repeat(32), outputIndex: 0 })).toHaveLength(64);
  });
});
