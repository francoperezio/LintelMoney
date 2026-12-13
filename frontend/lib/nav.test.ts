import { describe, expect, it } from "vitest";

import { activeHref, roleOf } from "../app/app/nav";

describe("nav", () => {
  it("highlights the longest matching prefix", () => {
    const hrefs = ["/app/user", "/app/user/loan"];
    expect(activeHref("/app/user", hrefs)).toBe("/app/user");
    expect(activeHref("/app/user/loan/pay", hrefs)).toBe("/app/user/loan");
    expect(activeHref("/app/user/send", hrefs)).toBe("/app/user");
    expect(activeHref("/app/userx", hrefs)).toBeNull();
  });
  it("finds the role of a path", () => {
    expect(roleOf("/app/admin/lxau")?.key).toBe("admin");
    expect(roleOf("/app/judges")).toBeNull();
  });
});
