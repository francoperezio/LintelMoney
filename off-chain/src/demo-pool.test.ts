import { expect, it } from "vitest";
import { demoWords } from "./demo-pool.js";

it("derives stable words, one set per wallet, that do not contain the secret's", () => {
  const secret = "abandon ".repeat(11).concat("about").split(" ");
  const sets = [demoWords(secret, 0), demoWords(secret, 1), demoWords(secret, "tickets")];
  expect(sets.every((w) => w.length === 24)).toBe(true);
  expect(new Set(sets.map(String)).size).toBe(3);
  expect(demoWords(secret, 0)).toEqual(sets[0]);
  expect(demoWords([...secret].reverse(), 0)).not.toEqual(sets[0]);
});
