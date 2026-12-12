import { describe, expect, it } from "vitest";
import { localSwapValid } from "./rules";
import type { BoardJ } from "../api";

const rows = ["abcdeab", "cdeabcd", "eabcdea", "bcdeabc", "deabcde", "abcdeab", "cdeabcd"];
const mk = (rs: string[]): BoardJ =>
  rs.map((r) => [...r].map((ch) => (ch === "P" ? [-1, "prism"] : ch === "H" ? [0, "rh"] : ["abcde".indexOf(ch), ""])));

describe("localSwapValid", () => {
  it("rejects non-adjacent and no-match swaps", () => {
    const b = mk(rows);
    expect(localSwapValid(b, [0, 0], [0, 2])).toBe(false);
    expect(localSwapValid(b, [0, 0], [1, 1])).toBe(false);
    expect(localSwapValid(b, [0, 0], [0, 1])).toBe(false);
  });
  it("accepts a swap that makes three in a row", () => {
    const r = rows.slice();
    r[3] = "eeacabc"; // moving (2,2)? build: row3 e e _ ; put e at (2,2)
    r[2] = "eaecdea";
    const b = mk(r);
    expect(localSwapValid(b, [2, 2], [3, 2])).toBe(true);
  });
  it("prism and special pairs are always valid", () => {
    const r = rows.slice();
    r[0] = "Pbcdeab";
    expect(localSwapValid(mk(r), [0, 0], [0, 1])).toBe(true);
    r[0] = "HHcdeab";
    expect(localSwapValid(mk(r), [0, 0], [0, 1])).toBe(true);
  });
});
