import { describe, it, expect } from "vitest";
import {
  parseTopicOptions, topicIdFromFilename, parseDirectoryOrgSlugs,
  countiesFromLocationsServed, parseOrgRecord,
} from "../scripts/lib/orgs-parse.mjs";

describe("parseTopicOptions", () => {
  it("reads numeric options from the topic select, skipping 'All'", () => {
    const html = `<select name="topic"><option value="All * Select">All</option>
      <option value="9234">Eviction</option><option value="9167">Housing</option></select>
      <select name="glossary_list"><option value="5">5</option></select>`;
    expect(parseTopicOptions(html)).toEqual([
      { id: 9234, name: "Eviction" }, { id: 9167, name: "Housing" },
    ]);
  });
});

describe("topicIdFromFilename", () => {
  it("extracts id from topic-only directory pages", () => {
    expect(topicIdFromFilename("find-legal-help__topic-9234.html")).toBe(9234);
    expect(topicIdFromFilename("find-legal-help__page-2_topic-9234.html")).toBe(9234);
  });
  it("ignores location/coverage-filtered and non-numeric pages", () => {
    expect(topicIdFromFilename("find-legal-help__coverage_area-_glossary_list-_topic-9302.html")).toBeNull();
    expect(topicIdFromFilename("find-legal-help__location-_subtopic-x_topic-consumer.html")).toBeNull();
  });
});

describe("parseDirectoryOrgSlugs", () => {
  it("collects unique org slugs from /organization/ links", () => {
    const html = `<main id="content">
      <a href="/organization/legal-aid-soc">A</a>
      <a href="https://www.lawhelpny.org/organization/empire-justice">B</a>
      <a href="/organization/legal-aid-soc">dup</a>
      <a href="/issues/housing">nav</a></main>`;
    expect(parseDirectoryOrgSlugs(html)).toEqual(["legal-aid-soc", "empire-justice"]);
  });
});

describe("countiesFromLocationsServed", () => {
  it("parses NY counties", () => {
    expect(countiesFromLocationsServed("Dutchess County, Ulster County")).toEqual({
      counties: ["Dutchess", "Ulster"], statewide: false,
    });
  });
  it("detects statewide (incl. 'State-wide')", () => {
    expect(countiesFromLocationsServed("State-wide")).toEqual({ counties: [], statewide: true });
  });
  it("treats >=40 counties as statewide", () => {
    const r = countiesFromLocationsServed("Albany Erie Kings Queens Bronx Nassau Suffolk Monroe Onondaga Oneida Orange Ulster Dutchess Putnam Rockland Westchester Richmond Saratoga Schenectady Rensselaer Broome Chemung Tompkins Steuben Ontario Wayne Cayuga Oswego Jefferson Lewis Herkimer Fulton Warren Clinton Essex Franklin Greene Columbia Delaware Otsego Chenango");
    expect(r.statewide).toBe(true);
  });
});

describe("parseOrgRecord", () => {
  const html = `<script type="application/ld+json">${JSON.stringify({ "@graph": [
    { "@type": "LegalService", name: "Legal Aid Soc", description: "We help with eviction and housing. ".repeat(20), telephone: "(212) 555-1212" },
  ]})}</script>
  <h3>Locations Served</h3><div>Kings County, Queens County</div><h3>Who We Are</h3>`;
  it("pulls name/phone/url/blurb/counties from JSON-LD + Locations Served", () => {
    const r = parseOrgRecord(html, "legal-aid-soc");
    expect(r.name).toBe("Legal Aid Soc");
    expect(r.phone).toBe("(212) 555-1212");
    expect(r.url).toBe("https://www.lawhelpny.org/organization/legal-aid-soc");
    expect(r.counties).toEqual(["Kings", "Queens"]);
    expect(r.statewide).toBe(false);
    expect(r.blurb.length).toBeLessThanOrEqual(201);
  });
  it("drops placeholder/too-short descriptions (e.g. 'ORGANIZ')", () => {
    const h = `<script type="application/ld+json">${JSON.stringify({ "@graph": [
      { "@type": "LegalService", name: "X", description: "ORGANIZ" },
    ]})}</script><h3>Locations Served</h3><div>Kings County</div><h3>x</h3>`;
    expect(parseOrgRecord(h, "x").blurb).toBe("");
  });
});
