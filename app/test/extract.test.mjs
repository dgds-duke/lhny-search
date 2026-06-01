import { describe, it, expect } from "vitest";
import { relpathToKey, relpathToUrl, relpathToTopic } from "../scripts/lib/extract.mjs";
import { extractTitle, extractMainText } from "../scripts/lib/extract.mjs";

describe("path helpers", () => {
  it("maps an .html relpath to a .md key", () => {
    expect(relpathToKey("issues/housing/eviction.html")).toBe("issues/housing/eviction.md");
  });
  it("builds the canonical lawhelpny URL (no extension)", () => {
    expect(relpathToUrl("issues/housing/eviction.html"))
      .toBe("https://www.lawhelpny.org/issues/housing/eviction");
  });
  it("collapses the __page-N pagination encoding to the canonical topic URL", () => {
    expect(relpathToUrl("issues/housing/eviction__page-2.html"))
      .toBe("https://www.lawhelpny.org/issues/housing/eviction");
  });
  it("derives topic from a leaf page", () => {
    expect(relpathToTopic("issues/housing/eviction.html")).toBe("housing");
  });
  it("derives topic from a category page", () => {
    expect(relpathToTopic("issues/housing.html")).toBe("housing");
  });
});

const SAMPLE = `<!doctype html><html><head>
  <title>Disability and housing | LawHelpNY</title></head><body>
  <nav>All Topics Housing Immigration</nav>
  <main id="content" role="main">
    <script>var x=1;</script>
    <h1>Disability and housing</h1>
    <p>Requesting reasonable accommodations in housing.</p>
    <a href="/r/1">Read More</a>
  </main>
  <footer>Donate</footer></body></html>`;

describe("html extraction", () => {
  it("strips the ' | LawHelpNY' suffix from the title", () => {
    expect(extractTitle(SAMPLE)).toBe("Disability and housing");
  });
  it("extracts only #content text, dropping nav/footer/script", () => {
    const text = extractMainText(SAMPLE);
    expect(text).toContain("reasonable accommodations");
    expect(text).not.toContain("All Topics");
    expect(text).not.toContain("Donate");
    expect(text).not.toContain("var x");
  });
  it("returns empty string when there is no content region", () => {
    expect(extractMainText("<html><body><p>hi</p></body></html>")).toBe("");
  });
  it("strips the repeated .topic-issue-nav sidebar chrome", () => {
    const html = `<main id="content">
      <div class="topic-issue-nav">Disability and housing Emergency rent assistance Eviction</div>
      <p>What is the NYC Rent Freeze Program?</p>
    </main>`;
    const text = extractMainText(html);
    expect(text).toContain("Rent Freeze Program");
    expect(text).not.toContain("Emergency rent assistance");
  });
});
