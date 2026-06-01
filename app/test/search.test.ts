import { describe, it, expect } from "vitest";
import { handleSearch } from "../src/lib/search";
import type { Manifest, SearchResponse } from "../src/lib/types";

const manifest: Manifest = {
  "issues/housing/eviction.md": {
    url: "https://www.lawhelpny.org/issues/housing/eviction",
    title: "Eviction",
    topic: "housing",
  },
};

const fakeSearch = async (): Promise<SearchResponse> => ({
  success: true,
  result: {
    search_query: "eviction",
    chunks: [
      { id: "1", score: 0.9, text: "Eviction help and tenant rights in New York.", item: { key: "issues/housing/eviction.md" } },
      { id: "2", score: 0.4, text: "second chunk", item: { key: "issues/housing/eviction.md" } },
    ],
  },
});

describe("handleSearch", () => {
  it("returns distinct pages enriched from the manifest", async () => {
    const out = await handleSearch("eviction", fakeSearch, manifest, 5);
    expect(out).toHaveLength(1);
    expect(out[0].title).toBe("Eviction");
    expect(out[0].url).toContain("lawhelpny.org/issues/housing/eviction");
    expect(out[0].snippet.length).toBeGreaterThan(0);
  });

  it("limits results to the requested count", async () => {
    const many = async (): Promise<SearchResponse> => ({
      success: true,
      result: {
        chunks: Array.from({ length: 12 }, (_, i) => ({
          id: String(i),
          score: 1 - i * 0.05,
          text: `chunk ${i}`,
          item: { key: `issues/x/p${i}.md` },
        })),
      },
    });
    const out = await handleSearch("q", many, {}, 5);
    expect(out).toHaveLength(5);
  });

  it("falls back to the key as title when the manifest lacks the page", async () => {
    const out = await handleSearch("q", fakeSearch, {}, 5);
    expect(out[0].title).toBe("issues/housing/eviction.md");
  });

  it("collapses paginated variants that share a canonical URL, keeping the best", async () => {
    const m: Manifest = {
      "issues/housing/eviction.md": { url: "https://www.lawhelpny.org/issues/housing/eviction", title: "Eviction", topic: "housing" },
      "issues/housing/eviction__page-1.md": { url: "https://www.lawhelpny.org/issues/housing/eviction", title: "Eviction", topic: "housing" },
      "issues/housing/repairs.md": { url: "https://www.lawhelpny.org/issues/housing/repairs", title: "Repairs", topic: "housing" },
    };
    const s = async (): Promise<SearchResponse> => ({
      success: true,
      result: {
        chunks: [
          { id: "1", score: 0.9, text: "eviction a", item: { key: "issues/housing/eviction.md" } },
          { id: "2", score: 0.8, text: "eviction b", item: { key: "issues/housing/eviction__page-1.md" } },
          { id: "3", score: 0.7, text: "repairs", item: { key: "issues/housing/repairs.md" } },
        ],
      },
    });
    const out = await handleSearch("eviction", s, m, 5);
    expect(out.map((r) => r.url)).toEqual([
      "https://www.lawhelpny.org/issues/housing/eviction",
      "https://www.lawhelpny.org/issues/housing/repairs",
    ]);
  });

  it("dedups by URL BEFORE applying the limit (not after)", async () => {
    // 7 pages; k0 and k1 share one canonical URL. With limit=5, dedup-after-slice
    // would yield only 4 distinct URLs; dedup-before-slice must yield a full 5.
    const m: Manifest = {};
    for (let i = 0; i < 7; i++) {
      const url = i === 1 ? "https://x/topic0" : `https://x/topic${i}`; // k1 shares k0's URL
      m[`k${i}.md`] = { url, title: `T${i}`, topic: "t" };
    }
    const s = async (): Promise<SearchResponse> => ({
      success: true,
      result: {
        chunks: Array.from({ length: 7 }, (_, i) => ({
          id: String(i),
          score: 1 - i * 0.05,
          text: `c${i}`,
          item: { key: `k${i}.md` },
        })),
      },
    });
    const out = await handleSearch("q", s, m, 5);
    expect(out).toHaveLength(5);
    expect(new Set(out.map((r) => r.url)).size).toBe(5);
  });
});
