import { describe, it, expect } from "vitest";
import { resolveCounty, inferTopic, selectOrgs } from "../src/lib/orgs-select.mjs";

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
});

describe("inferTopic", () => {
  it("returns the topic id of the first result with a mapping", () => {
    expect(inferTopic([{ url: "https://www.lawhelpny.org/issues/housing/eviction" }], dir)).toBe(9234);
  });
  it("returns null when nothing maps", () => {
    expect(inferTopic([{ url: "https://x/none" }], dir)).toBeNull();
    expect(inferTopic([], dir)).toBeNull();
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
  it("no county: all topic orgs in directory order", () => {
    expect(selectOrgs(dir, 9234, "", 10).map((o) => o.name)).toEqual(["A", "B", "C", "D"]);
  });
  it("accepts a numeric or string topic id", () => {
    expect(selectOrgs(dir, "9234", "", 1).map((o) => o.name)).toEqual(["A"]);
  });
});
