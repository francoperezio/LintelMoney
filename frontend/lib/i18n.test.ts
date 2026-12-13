import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { PARTS, setLang, t } from "./i18n";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === "es" ? [] : files(join(dir, e.name))) : /\.tsx?$/.test(e.name) && !e.name.includes(".test.") ? [join(dir, e.name)] : []);

describe("i18n", () => {
  it("fills the slots and falls back to English", () => {
    setLang("es");
    expect(t("no such string {n}", { n: 2 })).toBe("no such string 2");
    setLang("en");
    expect(t("Language")).toBe("Language");
  });

  it("has Spanish for every literal passed to t()", () => {
    const es = Object.assign({}, ...Object.values(PARTS.es)) as Record<string, string>;
    const missing: string[] = [];
    for (const f of [...files("app"), ...files("lib")]) {
      for (const m of readFileSync(f, "utf8").matchAll(/\b(?:t|tr)\(\s*("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)/g)) {
        const key = m[1]![0] === "`" ? m[1]!.slice(1, -1) : (JSON.parse(m[1]![0] === "'" ? `"${m[1]!.slice(1, -1).replace(/"/g, '\\"').replace(/\\'/g, "'")}"` : m[1]!) as string);
        if (!(key in es)) missing.push(`${f}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("keeps the slots of every string and one Spanish per string", () => {
    for (const parts of Object.values(PARTS)) {
    const seen: Record<string, string> = {};
    for (const part of Object.values(parts)) {
      for (const [en, es] of Object.entries(part)) {
        const slots = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((x) => x[0]).sort().join();
        expect(slots(es), en).toBe(slots(en));
        expect(seen[en] ?? es, en).toBe(es);
        seen[en] = es;
      }
    }
    }
  });

  it("has Portuguese for every string that has Spanish", () => {
    for (const k of ["core", "user", "ops", "issuer"] as const) expect(Object.keys(PARTS.pt[k]).sort(), k).toEqual(Object.keys(PARTS.es[k]).sort());
  });
});
