import { describe, expect, it } from "vitest";

import { formatShort } from "./assets";

describe("formatShort", () => {
  it("keeps at most two decimals and drops them on whole amounts", () => {
    expect(formatShort(600_001_334n, 6)).toBe("600");
    expect(formatShort(40_001_334n, 6)).toBe("40");
    expect(formatShort(120_409_999n, 6)).toBe("120.4");
    expect(formatShort(100_000_000_000n, 6)).toBe("100,000");
    expect(formatShort(5n, 0)).toBe("5");
  });
});
