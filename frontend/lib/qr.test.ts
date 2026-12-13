import { describe, expect, it } from "vitest";
import { divisor, formatBits, qr, remainder } from "./qr";

// Matrices were checked module by module against segno 1.6.6 (v1, v7 and v9, masks 0 and 5) while writing this encoder.
describe("qr", () => {
  it("computes Reed-Solomon error correction (HELLO WORLD, 1-M)", () => {
    expect(remainder([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], divisor(10))).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });
  it("writes the format bits for level M", () => {
    expect(formatBits(0).toString(2).padStart(15, "0")).toBe("101010000010010");
    expect(formatBits(5).toString(2).padStart(15, "0")).toBe("100000011001110");
  });
  it("picks the smallest version and draws the finder patterns", () => {
    expect(qr("hello")).toHaveLength(21);
    const address = "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3jcu5d8ps7zex2k2xt3uqxgjqnnj83ws8lhrn648jjxtwq2ytjqp";
    const m = qr(address);
    expect(m).toHaveLength(45);
    const n = m.length;
    for (const [x, y] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
      expect(m[y].slice(x, x + 7).every(Boolean)).toBe(true);
      expect(m[y + 2][x + 1]).toBe(false);
      expect(m[y + 3][x + 3]).toBe(true);
    }
  });
  it("refuses text past version 10", () => {
    expect(() => qr("x".repeat(214))).toThrow();
  });
});
