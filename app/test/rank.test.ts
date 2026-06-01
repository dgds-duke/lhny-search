import { describe, it, expect } from "vitest";
import { rankPages } from "../src/lib/rank";
import type { Chunk } from "../src/lib/types";

const c = (key: string, score: number, text: string): Chunk => ({
  id: `${key}-${score}`,
  score,
  text,
  item: { key },
});

describe("rankPages", () => {
  it("dedups chunks by item.key", () => {
    const out = rankPages([c("a", 0.9, "a1"), c("a", 0.5, "a2"), c("b", 0.7, "b1")]);
    expect(out.map((p) => p.key).sort()).toEqual(["a", "b"]);
  });

  it("orders pages by descending score", () => {
    const out = rankPages([c("a", 0.2, "a"), c("b", 0.9, "b"), c("c", 0.5, "c")]);
    const scores = out.map((p) => p.score);
    expect(scores).toEqual([...scores].sort((x, y) => y - x));
  });

  it("carries the best (highest-scoring) chunk's text as bestText", () => {
    const out = rankPages([c("a", 0.3, "weak"), c("a", 0.95, "strong")]);
    expect(out.find((p) => p.key === "a")?.bestText).toBe("strong");
  });

  it("ignores chunks without an item key", () => {
    const out = rankPages([{ id: "x", score: 0.9, text: "no key" } as Chunk, c("a", 0.4, "a")]);
    expect(out.map((p) => p.key)).toEqual(["a"]);
  });

  it("ignores chunks with an empty-string item key", () => {
    const out = rankPages([
      { id: "x", score: 0.9, text: "empty key", item: { key: "" } } as Chunk,
      c("a", 0.4, "a"),
    ]);
    expect(out.map((p) => p.key)).toEqual(["a"]);
  });

  it("returns empty for empty input", () => {
    expect(rankPages([])).toEqual([]);
  });

  it("count-boosts: several matching chunks beat a marginally-higher single match", () => {
    // page "multi": 3 chunks @0.80 -> 0.80 + 0.02*2 = 0.84
    // page "single": 1 chunk @0.83 -> 0.83  (would win under a plain-max policy)
    const out = rankPages([
      c("multi", 0.8, "m1"),
      c("multi", 0.8, "m2"),
      c("multi", 0.8, "m3"),
      c("single", 0.83, "s1"),
    ]);
    expect(out[0].key).toBe("multi");
    expect(out[0].score).toBeGreaterThan(out[1].score);
  });

  it("caps the count boost so a long page cannot run away", () => {
    // 11 chunks @0.5 -> bonus capped at 0.1 -> score == 0.6 (not 0.5 + 0.02*10)
    const many = Array.from({ length: 11 }, (_, i) => c("p", 0.5, `t${i}`));
    const out = rankPages(many);
    // capped at best(0.5)+MAX_BONUS(0.1)=0.6, NOT the uncapped 0.5+0.02*10=0.7
    expect(out[0].score).toBeCloseTo(0.6, 5);
  });
});
