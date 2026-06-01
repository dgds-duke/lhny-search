import { describe, it, expect } from "vitest";
import { relpathToKey, relpathToUrl, relpathToTopic } from "../scripts/lib/extract.mjs";

describe("path helpers", () => {
  it("maps an .html relpath to a .md key", () => {
    expect(relpathToKey("issues/housing/eviction.html")).toBe("issues/housing/eviction.md");
  });
  it("builds the canonical lawhelpny URL (no extension)", () => {
    expect(relpathToUrl("issues/housing/eviction.html"))
      .toBe("https://www.lawhelpny.org/issues/housing/eviction");
  });
  it("derives topic from a leaf page", () => {
    expect(relpathToTopic("issues/housing/eviction.html")).toBe("housing");
  });
  it("derives topic from a category page", () => {
    expect(relpathToTopic("issues/housing.html")).toBe("housing");
  });
});
