import { describe, it, expect } from "vitest";
import { resolveCounty, inferTopic, selectOrgs, countTopicOrgs } from "../src/lib/orgs-select.mjs";

const dir = {
  issueUrlToTopicId: { "https://www.lawhelpny.org/issues/housing/eviction": 9234 },
  orgsByTopicId: { "9234": ["a", "b", "c", "d"] },
  orgs: {
    a: { name: "A", url: "u/a", phone: null, blurb: "", counties: ["Kings"], statewide: false },
    b: { name: "B", url: "u/b", phone: null, blurb: "", counties: [], statewide: true },
    c: { name: "C", url: "u/c", phone: null, blurb: "", counties: ["Queens"], statewide: false },
    d: { name: "D", url: "u/d", phone: null, blurb: "", counties: ["Kings"], statewide: false },
  },
};

describe("resolveCounty", () => {
  it("maps boroughs and strips 'County'", () => {
    expect(resolveCounty("Brooklyn")).toBe("Kings");
    expect(resolveCounty("Manhattan")).toBe("New York");
    expect(resolveCounty("Dutchess County")).toBe("Dutchess");
    expect(resolveCounty("")).toBe("");
  });
  it("maps all five boroughs and tolerates null/blank", () => {
    expect(resolveCounty("Staten Island")).toBe("Richmond");
    expect(resolveCounty("Bronx")).toBe("Bronx");
    expect(resolveCounty("Queens")).toBe("Queens");
    expect(resolveCounty(null)).toBe("");
    expect(resolveCounty("   ")).toBe("");
  });
});

describe("inferTopic", () => {
  it("returns the topic id of the first result with a mapping", () => {
    expect(inferTopic([{ url: "https://www.lawhelpny.org/issues/housing/eviction" }], dir)).toBe(9234);
  });
  it("returns null when nothing maps", () => {
    expect(inferTopic([{ url: "https://x/none" }], dir)).toBeNull();
    expect(inferTopic([], dir)).toBeNull();
  });
  it("tolerates null results", () => {
    expect(inferTopic(null, dir)).toBeNull();
  });
});

describe("selectOrgs", () => {
  it("returns [] without a topic", () => {
    expect(selectOrgs(dir, null, "")).toEqual([]);
  });
  it("with a county: local-first then statewide, limited", () => {
    const out = selectOrgs(dir, 9234, "Brooklyn", 3).map((o) => o.name);
    expect(out).toEqual(["A", "D", "B"]); // Kings-local A,D then statewide B; Queens C excluded
  });
  it("includes statewide orgs even when county has no local match", () => {
    const out = selectOrgs(dir, 9234, "Albany").map((o) => o.name);
    expect(out).toEqual(["B"]);
  });
  it("no county: statewide orgs first, then the rest in directory order", () => {
    // B is the only statewide org, so it leads despite being 2nd alphabetically
    expect(selectOrgs(dir, 9234, "", 10).map((o) => o.name)).toEqual(["B", "A", "C", "D"]);
  });
  it("accepts a numeric or string topic id", () => {
    expect(selectOrgs(dir, "9234", "Brooklyn", 1).map((o) => o.name)).toEqual(["A"]);
  });
  it("does not crash when an org record is missing its counties field", () => {
    const d2 = {
      issueUrlToTopicId: {},
      orgsByTopicId: { "1": ["x", "y"] },
      orgs: {
        x: { name: "X", url: "u/x", phone: null, blurb: "", statewide: true }, // no counties
        y: { name: "Y", url: "u/y", phone: null, blurb: "", counties: ["Kings"], statewide: false },
      },
    };
    expect(selectOrgs(d2, 1, "Brooklyn").map((o) => o.name)).toEqual(["Y", "X"]);
  });
});

describe("countTopicOrgs", () => {
  it("counts all providers for a topic, 0 for unknown/empty", () => {
    expect(countTopicOrgs(dir, 9234)).toBe(4);
    expect(countTopicOrgs(dir, "9234")).toBe(4);
    expect(countTopicOrgs(dir, 999)).toBe(0);
    expect(countTopicOrgs(dir, null)).toBe(0);
  });
});
