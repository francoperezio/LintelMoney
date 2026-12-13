import { describe, expect, it } from "vitest";
import { addMonths, schedule } from "./installments";

describe("schedule", () => {
  it("pays 1000 at 12% over 12 months in equal payments", () => {
    const s = schedule(1000, 1200, 12, new Date(Date.UTC(2026, 0, 15)));
    expect(s.payment).toBeCloseTo(88.85, 2);
    expect(s.rows).toHaveLength(12);
    expect(s.rows.at(-1)!.balance).toBe(0);
    expect(s.total).toBeCloseTo(1066.19, 1);
    expect(s.interest).toBeCloseTo(s.total - 1000, 6);
    expect(s.rows[0].due.toISOString().slice(0, 10)).toBe("2026-02-15");
  });
  it("splits evenly at zero rate", () => {
    const s = schedule(600, 0, 6);
    expect(s.payment).toBe(100);
    expect(s.interest).toBeCloseTo(0, 9);
  });
  it("is empty without debt", () => {
    expect(schedule(0, 800, 12).rows).toEqual([]);
  });
  it("caps the due day at 28", () => {
    expect(addMonths(new Date(Date.UTC(2026, 0, 31)), 1).toISOString().slice(0, 10)).toBe("2026-02-28");
  });
});
