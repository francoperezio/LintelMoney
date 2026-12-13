import { describe, expect, it } from "vitest";

import { overLimit } from "./limit";

describe("overLimit", () => {
  it("lets ten calls through per window, then refuses until the window moves on", () => {
    const t = 1_000_000;
    for (let i = 0; i < 10; i++) expect(overLimit("a", t + i)).toBe(false);
    expect(overLimit("a", t + 10)).toBe(true);
    expect(overLimit("b", t + 10)).toBe(false);
    expect(overLimit("a", t + 10 * 60_000 + 1)).toBe(false);
  });
});
