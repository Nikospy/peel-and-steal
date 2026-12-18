import { describe, expect, it } from "vitest";
import { SHOWDOWN_START_MS, showdownTimes } from "../../src/lib/showdown";

describe("the showdown", () => {
  it("turns passes first, then bids from the lowest up, and the top bid last after a pause", () => {
    const s = showdownTimes({ a: 3, b: 0, c: 1, d: 3, e: 2 }, ["a", "b", "c", "d", "e"]);
    expect(s.at.b).toBe(SHOWDOWN_START_MS);
    expect(s.at.c).toBeGreaterThan(s.at.b);
    expect(s.at.e).toBeGreaterThan(s.at.c);
    expect(s.at.a).toBe(s.at.d);
    expect(s.at.a - s.at.e).toBeGreaterThan(s.at.e - s.at.c);
    expect(s.topIds).toEqual(["a", "d"]);
    expect(s.endMs).toBe(s.at.a);
  });

  it("has no top bid when everybody passed", () => {
    const s = showdownTimes({}, ["a", "b"]);
    expect(s.topIds).toEqual([]);
    expect(s.at.a).toBe(SHOWDOWN_START_MS);
    expect(s.endMs).toBe(SHOWDOWN_START_MS);
  });

  it("shows a lone bidder straight away", () => {
    const s = showdownTimes({ a: 2 }, ["a"]);
    expect(s.at.a).toBe(SHOWDOWN_START_MS);
  });
});

describe("reading a box", () => {
  it("lets three plain shakes tell a rare from a heavy gamble", async () => {
    const { readBox, readLine } = await import("../../shared/box-tells");
    const clunks = readBox(2.4, ["clunk", "clunk", "clunk"]);
    const thuds = readBox(2.4, ["thud", "thud", "thud"]);
    expect(clunks.rare).toBeGreaterThan(0.8);
    expect(thuds.chase + thuds.cursed).toBeGreaterThan(0.8);
    expect(readLine(1.0, [], 3)).toMatch(/won't tell you much/);
    expect(readLine(2.4, ["groan"], 2)).toMatch(/curse/);
    // A room saved before the three plain sounds still reads.
    expect(readBox(2.4, ["rattle"]).rare).toBeGreaterThan(0);
  });
});
