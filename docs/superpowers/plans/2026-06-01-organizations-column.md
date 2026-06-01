# Organizations Column Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a right-hand "Organizations that can help" column that shows the top-3 legal-aid providers for the caller's situation, matched by topic (inferred from the issues search) + optional NY county — a structured directory lookup, no AI Search.

**Architecture:** A build step parses LawHelpNY's scraped directory into one committed `orgs-directory.json` (topic list, topic→org-slugs from the 939 `find-legal-help` pages, and per-org records with counties). At query time the Worker enriches `/api/search` with an `inferredTopicId`, and a new structured `/api/orgs` endpoint returns the top-3 orgs. The selection logic lives in ONE shared `.mjs` used by both the Worker and the local preview.

**Tech Stack:** Node 24 ESM, Cloudflare Workers, TypeScript, Vitest, `node-html-parser`. Reuses the existing `app/` patterns.

**Reference spec:** `docs/superpowers/specs/2026-06-01-organizations-column-design.md`

---

## File Structure (under `app/`)

```
scripts/lib/orgs-parse.mjs    NEW  pure parse helpers (topics, dir slugs, org record, counties)
scripts/extract-orgs.mjs      NEW  CLI -> orgs-directory.json (reads scrape + existing manifest.json)
src/lib/orgs-select.mjs       NEW  resolveCounty/inferTopic/selectOrgs (shared, runtime JS)
src/lib/orgs-select.d.mts     NEW  TS declarations for the shared module + directory types
src/worker.ts                 EDIT add GET /api/orgs; apiSearch adds inferredTopicId + topics
scripts/serve-local.mjs       EDIT add GET /api/orgs; /api/search adds inferredTopicId + topics
public/index.html             EDIT two-column layout + org controls (dropdown + county datalist)
orgs-directory.json           NEW (generated, committed, bundled into the Worker)
test/orgs-parse.test.mjs      NEW
test/orgs-select.test.mjs     NEW
```

`orgs-directory.json` shape (the contract every task relies on):
```
{
  "topics":            [ { "id": 9234, "name": "Eviction" }, ... ],
  "issueUrlToTopicId": { "https://www.lawhelpny.org/issues/housing/eviction": 9234, ... },
  "orgsByTopicId":     { "9234": ["legal-aid-society-...", ...], ... },
  "orgs": {
    "legal-aid-society-...": {
      "name": "...", "url": "https://www.lawhelpny.org/organization/legal-aid-society-...",
      "phone": "(212) ...", "blurb": "...", "counties": ["Kings","Queens"], "statewide": false
    }, ...
  }
}
```
Keyed by **canonical issue URL** (what `/api/search` results carry), not the `.md` key.

---

## Task 1: Org parse helpers

**Files:** Create `app/scripts/lib/orgs-parse.mjs`; Test `app/test/orgs-parse.test.mjs`

- [ ] **Step 1: Write the failing tests** — `app/test/orgs-parse.test.mjs`:
```js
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
});
```

- [ ] **Step 2: Run to verify it fails** — `cd app && npx vitest run test/orgs-parse.test.mjs` → FAIL (module not found).

- [ ] **Step 3: Implement `app/scripts/lib/orgs-parse.mjs`:**
```js
import { parse } from "node-html-parser";

export const NY_COUNTIES = ["Albany","Allegany","Bronx","Broome","Cattaraugus","Cayuga","Chautauqua","Chemung","Chenango","Clinton","Columbia","Cortland","Delaware","Dutchess","Erie","Essex","Franklin","Fulton","Genesee","Greene","Hamilton","Herkimer","Jefferson","Kings","Lewis","Livingston","Madison","Monroe","Montgomery","Nassau","New York","Niagara","Oneida","Onondaga","Ontario","Orange","Orleans","Oswego","Otsego","Putnam","Queens","Rensselaer","Richmond","Rockland","Saratoga","Schenectady","Schoharie","Schuyler","Seneca","St. Lawrence","Steuben","Suffolk","Sullivan","Tioga","Tompkins","Ulster","Warren","Washington","Wayne","Westchester","Wyoming","Yates"];

const countyRe = (c) => new RegExp(`\\b${c.replace(/[.]/g, "\\.")}\\b`);

export function parseTopicOptions(html) {
  const sel = parse(html).querySelector('select[name="topic"]');
  if (!sel) return [];
  const out = [];
  for (const opt of sel.querySelectorAll("option")) {
    const v = opt.getAttribute("value");
    const id = Number(v);
    if (!v || !Number.isInteger(id)) continue;
    const name = opt.text.replace(/\s+/g, " ").trim();
    if (name) out.push({ id, name });
  }
  return out;
}

export function topicIdFromFilename(filename) {
  const base = filename.replace(/^.*\//, "");
  const m = base.match(/^find-legal-help__(?:page-\d+_)?topic-(\d+)\.html$/);
  return m ? Number(m[1]) : null;
}

export function parseDirectoryOrgSlugs(html) {
  const root = parse(html);
  const main = root.querySelector("#content") ?? root;
  const slugs = [];
  for (const a of main.querySelectorAll('a[href*="/organization/"]')) {
    const m = (a.getAttribute("href") || "").match(/\/organization\/([^/?#"]+)/);
    if (m) slugs.push(m[1].replace(/\.html$/, ""));
  }
  return [...new Set(slugs)];
}

export function countiesFromLocationsServed(text) {
  const t = (text || "").replace(/\s+/g, " ");
  const matched = NY_COUNTIES.filter((c) => countyRe(c).test(t));
  const statewide = /state[\s-]?wide|all counties|entire state|new york state/i.test(t) || matched.length >= 40;
  return { counties: statewide ? [] : matched, statewide };
}

export function parseOrgRecord(html, slug) {
  const root = parse(html);
  let svc = {};
  for (const s of root.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = JSON.parse(s.text);
      const nodes = data["@graph"] ?? (Array.isArray(data) ? data : [data]);
      const ls = nodes.find((n) => n && n["@type"] === "LegalService");
      if (ls) { svc = ls; break; }
    } catch { /* skip malformed JSON-LD */ }
  }
  const m = html.match(/Locations Served\s*<\/h3>([\s\S]*?)(?:<h3|<\/main)/i);
  const lsText = m ? parse(m[1]).text : "";
  const { counties, statewide } = countiesFromLocationsServed(lsText);
  const desc = (svc.description || "").replace(/\s+/g, " ").trim();
  return {
    name: (svc.name || slug).trim(),
    url: `https://www.lawhelpny.org/organization/${slug}`,
    phone: svc.telephone || null,
    blurb: desc.length > 200 ? desc.slice(0, 200).trimEnd() + "…" : desc,
    counties,
    statewide,
  };
}
```

- [ ] **Step 4: Run to verify it passes** — `cd app && npx vitest run test/orgs-parse.test.mjs` → PASS.

- [ ] **Step 5: Commit**
```bash
git add app/scripts/lib/orgs-parse.mjs app/test/orgs-parse.test.mjs
git commit -m "feat: org directory parse helpers (topics, slugs, counties, org record)"
```

---

## Task 2: Selection logic (shared by Worker + preview)

**Files:** Create `app/src/lib/orgs-select.mjs`, `app/src/lib/orgs-select.d.mts`; Test `app/test/orgs-select.test.mjs`

- [ ] **Step 1: Write the failing tests** — `app/test/orgs-select.test.mjs`:
```js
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
```

- [ ] **Step 2: Run to verify it fails** — `cd app && npx vitest run test/orgs-select.test.mjs` → FAIL.

- [ ] **Step 3: Implement `app/src/lib/orgs-select.mjs`:**
```js
const BOROUGH_TO_COUNTY = {
  brooklyn: "Kings",
  manhattan: "New York",
  "staten island": "Richmond",
  bronx: "Bronx",
  queens: "Queens",
};

export function resolveCounty(input) {
  const s = (input || "").trim();
  if (!s) return "";
  const key = s.toLowerCase().replace(/\s+county$/, "").trim();
  return BOROUGH_TO_COUNTY[key] || s.replace(/\s+county$/i, "").trim();
}

export function inferTopic(results, directory) {
  for (const r of results || []) {
    const id = directory.issueUrlToTopicId?.[r.url];
    if (id) return id;
  }
  return null;
}

export function selectOrgs(directory, topicId, county, limit = 3) {
  if (topicId === null || topicId === undefined || topicId === "") return [];
  const slugs = directory.orgsByTopicId?.[String(topicId)] || [];
  const records = slugs.map((s) => directory.orgs[s]).filter(Boolean);
  const c = resolveCounty(county);
  if (!c) return records.slice(0, limit);
  const local = records.filter((o) => o.counties.includes(c));
  const statewide = records.filter((o) => !o.counties.includes(c) && o.statewide);
  return [...local, ...statewide].slice(0, limit);
}
```

- [ ] **Step 4: Create `app/src/lib/orgs-select.d.mts`** (types for the Worker):
```ts
export interface OrgRecord {
  name: string;
  url: string;
  phone: string | null;
  blurb: string;
  counties: string[];
  statewide: boolean;
}
export interface OrgsDirectory {
  topics: { id: number; name: string }[];
  issueUrlToTopicId: Record<string, number>;
  orgsByTopicId: Record<string, string[]>;
  orgs: Record<string, OrgRecord>;
}
export function resolveCounty(input: string | null | undefined): string;
export function inferTopic(
  results: { url: string }[],
  directory: OrgsDirectory,
): number | null;
export function selectOrgs(
  directory: OrgsDirectory,
  topicId: number | string | null,
  county: string | null | undefined,
  limit?: number,
): OrgRecord[];
```

- [ ] **Step 5: Run to verify it passes** — `cd app && npx vitest run test/orgs-select.test.mjs` → PASS.

- [ ] **Step 6: Commit**
```bash
git add app/src/lib/orgs-select.mjs app/src/lib/orgs-select.d.mts app/test/orgs-select.test.mjs
git commit -m "feat: shared org selection (resolveCounty/inferTopic/selectOrgs) + types"
```

---

## Task 3: Extraction CLI → `orgs-directory.json`

**Files:** Create `app/scripts/extract-orgs.mjs`; generates `app/orgs-directory.json`. Verified by running on real data.

- [ ] **Step 1: Create `app/scripts/extract-orgs.mjs`:**
```js
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  parseTopicOptions, topicIdFromFilename, parseDirectoryOrgSlugs, parseOrgRecord,
} from "./lib/orgs-parse.mjs";

const ROOT = "../pages/www.lawhelpny.org"; // relative to app/
const MANIFEST = "manifest.json";          // existing issue manifest (key -> {url,title,topic})

// 1) topics from the find-legal-help dropdown
const topics = parseTopicOptions(readFileSync(join(ROOT, "find-legal-help.html"), "utf8"));
const idByName = new Map(topics.map((t) => [t.name.toLowerCase(), t.id]));

// 2) topic -> org slugs, aggregated across paginated directory pages
const orgsByTopicId = {};
for (const f of readdirSync(ROOT)) {
  const id = topicIdFromFilename(f);
  if (id === null) continue;
  const slugs = parseDirectoryOrgSlugs(readFileSync(join(ROOT, f), "utf8"));
  const set = new Set(orgsByTopicId[id] || []);
  for (const s of slugs) set.add(s);
  orgsByTopicId[id] = [...set];
}

// 3) org records
const orgs = {};
for (const f of readdirSync(join(ROOT, "organization"))) {
  if (!f.endsWith(".html")) continue;
  const slug = f.replace(/\.html$/, "");
  orgs[slug] = parseOrgRecord(readFileSync(join(ROOT, "organization", f), "utf8"), slug);
}

// 4) issue canonical URL -> topic id, via existing manifest titles
const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
const issueUrlToTopicId = {};
let mapped = 0, unmapped = [];
for (const [, entry] of Object.entries(manifest)) {
  const id = idByName.get((entry.title || "").toLowerCase());
  if (id) { issueUrlToTopicId[entry.url] = id; mapped++; }
  else unmapped.push(entry.title);
}

writeFileSync("orgs-directory.json",
  JSON.stringify({ topics, issueUrlToTopicId, orgsByTopicId, orgs }, null, 2) + "\n");

console.log(`topics: ${topics.length}`);
console.log(`topic ids with orgs: ${Object.keys(orgsByTopicId).length}`);
console.log(`org records: ${Object.keys(orgs).length}`);
console.log(`issue urls mapped to a topic: ${mapped} (unmapped: ${unmapped.length})`);
if (unmapped.length) console.log("  unmapped titles:", [...new Set(unmapped)].slice(0, 10));
```

- [ ] **Step 2: Run on real data** — `cd app && node scripts/extract-orgs.mjs`
Expected (approx): `topics: ~207`, `topic ids with orgs: ~145`, `org records: 449`, `issue urls mapped: ` a few hundred (≈135 distinct titles; multiple URLs per title). A small unmapped count is OK.

- [ ] **Step 3: Spot-check** — run:
`cd app && node -e "const d=require('./orgs-directory.json'); const id=d.issueUrlToTopicId['https://www.lawhelpny.org/issues/housing/eviction']; console.log('eviction topic id:', id); const slug=d.orgsByTopicId[id][0]; console.log('first org:', d.orgs[slug])"`
Expected: a topic id (e.g. 9234), and an org record with `name`, `url`, `counties` array.

- [ ] **Step 4: Add `package.json` script + commit.** In `app/package.json` `scripts`, add after `"extract"`: `"extract:orgs": "node scripts/extract-orgs.mjs",`. Then:
```bash
git add app/scripts/extract-orgs.mjs app/orgs-directory.json app/package.json
git commit -m "feat: extract-orgs CLI; generate committed orgs-directory.json"
```

---

## Task 4: Worker — `/api/orgs` + `/api/search` enrichment

**Files:** Modify `app/src/worker.ts`; Test `app/test/worker.test.ts`

- [ ] **Step 1: Add failing tests** — append to `app/test/worker.test.ts` (inside the existing `describe("worker", ...)`):
```js
  it("GET /api/orgs returns an orgs array for a valid topic", async () => {
    const r = await worker.fetch(req("/api/orgs?topic=9234&county=Brooklyn"), mockEnv());
    expect(r.status).toBe(200);
    const data = await r.json();
    expect(Array.isArray(data.orgs)).toBe(true);
  });
  it("GET /api/orgs 400s without a topic", async () => {
    const r = await worker.fetch(req("/api/orgs"), mockEnv());
    expect(r.status).toBe(400);
  });
  it("/api/search response includes topics + inferredTopicId fields", async () => {
    const r = await post("/api/search", { query: "eviction" }, mockEnv());
    const data = await r.json();
    expect(Array.isArray(data.topics)).toBe(true);
    expect("inferredTopicId" in data).toBe(true);
  });
```

- [ ] **Step 2: Run to verify it fails** — `cd app && npx vitest run test/worker.test.ts` → FAIL (404 for /api/orgs; missing fields).

- [ ] **Step 3: Edit `app/src/worker.ts`.** Add imports near the top (after the existing `manifest` import):
```ts
import directory from "../orgs-directory.json";
import { selectOrgs, inferTopic } from "./lib/orgs-select.mjs";
```
In `apiSearch`, replace `return json({ results });` with:
```ts
    return json({ results, topics: directory.topics, inferredTopicId: inferTopic(results, directory) });
```
Add a new handler:
```ts
function apiOrgs(url: URL): Response {
  const topicRaw = url.searchParams.get("topic");
  const topicId = topicRaw === null ? NaN : Number(topicRaw);
  if (!topicRaw || !Number.isInteger(topicId)) return json({ error: "topic is required" }, 400);
  const county = url.searchParams.get("county") ?? "";
  const orgs = selectOrgs(directory, topicId, county);
  return json({ orgs });
}
```
In the `fetch` router, add before the final 404 line:
```ts
    if (request.method === "GET" && pathname === "/api/orgs") return apiOrgs(new URL(request.url));
```

- [ ] **Step 4: Run tests + typecheck** — `cd app && npx vitest run && npx tsc --noEmit`
Expected: all PASS; `tsc` clean. (If `tsc` cannot resolve `./lib/orgs-select.mjs` types, confirm `orgs-select.d.mts` sits beside it; as a fallback add `"allowJs": true` to `tsconfig.json` `compilerOptions`.)

- [ ] **Step 5: Commit**
```bash
git add app/src/worker.ts app/test/worker.test.ts
git commit -m "feat: worker /api/orgs + topics/inferredTopicId on /api/search"
```

---

## Task 5: Local preview parity

**Files:** Modify `app/scripts/serve-local.mjs`

- [ ] **Step 1: Edit `app/scripts/serve-local.mjs`.** Add imports near the existing ones:
```js
import { selectOrgs, inferTopic } from "../src/lib/orgs-select.mjs";
const directory = JSON.parse(readFileSync("orgs-directory.json", "utf8"));
```
In the `/api/search` handler, change the success line from
`send(res, 200, JSON.stringify({ results }));` to:
```js
        send(res, 200, JSON.stringify({ results, topics: directory.topics, inferredTopicId: inferTopic(results, directory) }));
```
Add an `/api/orgs` branch in the request handler (before the final 404 `send`):
```js
  if (req.method === "GET" && req.url.startsWith("/api/orgs")) {
    const u = new URL(req.url, "http://localhost");
    const topicRaw = u.searchParams.get("topic");
    const topicId = topicRaw === null ? NaN : Number(topicRaw);
    if (!topicRaw || !Number.isInteger(topicId)) return send(res, 400, JSON.stringify({ error: "topic is required" }));
    return send(res, 200, JSON.stringify({ orgs: selectOrgs(directory, topicId, u.searchParams.get("county") || "") }));
  }
```

- [ ] **Step 2: Verify it runs** — `cd app && node --check scripts/serve-local.mjs && echo "syntax ok"`. (Full run is exercised in Task 7.)

- [ ] **Step 3: Commit**
```bash
git add app/scripts/serve-local.mjs
git commit -m "feat: local preview parity for /api/orgs + search enrichment"
```

---

## Task 6: Two-column UI with org controls

**Files:** Modify `app/public/index.html`

- [ ] **Step 1: Add CSS.** Inside the existing `<style>`, before the closing `</style>`, add:
```css
      .columns { display: grid; grid-template-columns: 1fr; gap: 20px; }
      @media (min-width: 780px) { .columns { grid-template-columns: 1.4fr 1fr; align-items: start; } }
      .col h2 { font-size: 14px; font-weight: 500; color: var(--muted); text-transform: uppercase; letter-spacing: .4px; margin: 4px 2px 10px; }
      .org-controls { display: flex; gap: 8px; margin-bottom: 10px; }
      .org-controls select, .org-controls input { padding: 9px 10px; border: 1px solid var(--line); border-radius: var(--radius); font: inherit; }
      .org-controls select { flex: 1; }
      .org-controls input { width: 40%; }
      .org { background: var(--card); border: 1px solid var(--line); border-radius: calc(var(--radius) * 1.5); padding: 14px 16px; margin: 10px 0; box-shadow: 0 1px 2px rgba(22,10,48,.04); }
      .org a.name { color: var(--ink); font-weight: 500; text-decoration: none; }
      .org a.name:hover { color: var(--purple); text-decoration: underline; }
      .org .where { color: var(--muted); font-size: 13px; margin: 3px 0 6px; }
      .org .phone { color: var(--purple); font-size: 14px; }
      .org .blurb { color: #41414b; font-size: 14px; margin: 6px 0 0; }
```

- [ ] **Step 2: Replace the results container markup.** Change:
```html
      <div class="status" id="status"></div>
      <div id="results"></div>
```
to:
```html
      <div class="status" id="status"></div>
      <div class="columns">
        <div class="col">
          <h2 id="issuesHead" hidden>Legal topics</h2>
          <div id="results"></div>
        </div>
        <div class="col">
          <h2 id="orgsHead" hidden>Organizations that can help</h2>
          <div class="org-controls" id="orgControls" hidden>
            <select id="topicSel" aria-label="Topic"></select>
            <input id="countyInput" list="counties" placeholder="County (optional)" aria-label="County" autocomplete="off" />
            <datalist id="counties"></datalist>
          </div>
          <div id="orgs"></div>
        </div>
      </div>
```

- [ ] **Step 3: Add the JS.** Replace the existing `render(items)` function and add org logic. After the `let current = [];` line add:
```js
      let topicsLoaded = false;
      const NY_COUNTIES = ["Albany","Allegany","Bronx","Broome","Cattaraugus","Cayuga","Chautauqua","Chemung","Chenango","Clinton","Columbia","Cortland","Delaware","Dutchess","Erie","Essex","Franklin","Fulton","Genesee","Greene","Hamilton","Herkimer","Jefferson","Kings","Lewis","Livingston","Madison","Monroe","Montgomery","Nassau","New York","Niagara","Oneida","Onondaga","Ontario","Orange","Orleans","Oswego","Otsego","Putnam","Queens","Rensselaer","Richmond","Rockland","Saratoga","Schenectady","Schoharie","Schuyler","Seneca","St. Lawrence","Steuben","Suffolk","Sullivan","Tioga","Tompkins","Ulster","Warren","Washington","Wayne","Westchester","Wyoming","Yates"];
      const topicSel = document.getElementById("topicSel");
      const countyInput = document.getElementById("countyInput");
```
In the submit handler, after `render(data.results || []);` add:
```js
          setupOrgs(data.topics || [], data.inferredTopicId);
```
Add these functions (near `render`):
```js
      function populateTopics(topics, selectedId) {
        if (!topicsLoaded) {
          topicSel.innerHTML = topics
            .map((t) => `<option value="${t.id}">${escapeHtml(t.name)}</option>`)
            .join("");
          document.getElementById("counties").innerHTML = NY_COUNTIES
            .map((c) => `<option value="${escapeHtml(c)}"></option>`)
            .join("");
          topicsLoaded = true;
        }
        if (selectedId != null) topicSel.value = String(selectedId);
      }

      function setupOrgs(topics, inferredTopicId) {
        document.getElementById("issuesHead").hidden = current.length === 0;
        const show = topics.length > 0;
        document.getElementById("orgsHead").hidden = !show;
        document.getElementById("orgControls").hidden = !show;
        if (!show) { document.getElementById("orgs").innerHTML = ""; return; }
        populateTopics(topics, inferredTopicId);
        fetchOrgs();
      }

      async function fetchOrgs() {
        const topic = topicSel.value;
        const orgsEl = document.getElementById("orgs");
        if (!topic) { orgsEl.innerHTML = '<p class="status">Pick a topic to see organizations.</p>'; return; }
        try {
          const res = await fetch(`/api/orgs?topic=${encodeURIComponent(topic)}&county=${encodeURIComponent(countyInput.value.trim())}`);
          const data = await res.json();
          renderOrgs(data.orgs || []);
        } catch {
          orgsEl.innerHTML = '<p class="status">Could not load organizations.</p>';
        }
      }

      function renderOrgs(items) {
        const orgsEl = document.getElementById("orgs");
        if (!items.length) { orgsEl.innerHTML = '<p class="status">No matching organizations.</p>'; return; }
        orgsEl.innerHTML = items
          .map((o) => `
            <div class="org">
              <a class="name" href="${safeHref(o.url)}" target="_blank" rel="noopener">${escapeHtml(o.name)}</a>
              <div class="where">${o.statewide ? "Statewide" : escapeHtml((o.counties || []).slice(0, 4).join(", "))}</div>
              ${o.phone ? `<div class="phone">${escapeHtml(o.phone)}</div>` : ""}
              ${o.blurb ? `<p class="blurb">${escapeHtml(o.blurb)}</p>` : ""}
            </div>`)
          .join("");
      }

      topicSel.addEventListener("change", fetchOrgs);
      countyInput.addEventListener("change", fetchOrgs);
```
Also update the existing `render` so the issues heading shows: at the end of `render`, add `document.getElementById("issuesHead").hidden = items.length === 0;`. Keep the rest of `render` as-is.

- [ ] **Step 4: Verify** — exercised in Task 7 (open in Chrome).

- [ ] **Step 5: Commit**
```bash
git add app/public/index.html
git commit -m "feat: two-column UI with organizations column (topic dropdown + county)"
```

---

## Task 7: End-to-end verification

**Files:** none (verification only).

- [ ] **Step 1: Full suite + typecheck** — `cd app && npm test && npx tsc --noEmit`. Expected: all PASS, tsc clean.

- [ ] **Step 2: Ensure data is built** — `cd app && node scripts/extract-orgs.mjs` (re-confirm counts; `orgs-directory.json` present and committed).

- [ ] **Step 3: Run the preview** — `cd app && node scripts/serve-local.mjs > /tmp/serve.log 2>&1 &` then wait and probe:
```bash
curl -s --retry 20 --retry-connrefused -o /dev/null -w "%{http_code}\n" http://localhost:8788/
curl -s -X POST http://localhost:8788/api/search -H 'content-type: application/json' -d '{"query":"my landlord is evicting me"}' | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log('inferredTopicId:',j.inferredTopicId,'topics:',j.topics.length)})"
curl -s "http://localhost:8788/api/orgs?topic=9234&county=Brooklyn" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log('orgs:',j.orgs.length); j.orgs.forEach(o=>console.log(' -',o.name,'|',o.statewide?'Statewide':o.counties.join('/')))})"
```
Expected: 200; an `inferredTopicId` (e.g. 9234) and topics count; up to 3 orgs serving Kings/Statewide.

- [ ] **Step 4: Visual check** — open `http://localhost:8788` in Chrome (`cmd.exe /c start chrome http://localhost:8788`); run a query; confirm the right column shows orgs with the topic dropdown pre-selected and a county box; change topic/county and confirm the column updates. Stop the preview server by PID when done (find via `ss -ltnp | grep 8788`; do NOT `pkill -f serve-local` — it matches its own shell).

- [ ] **Step 5: Finish** — invoke `superpowers:finishing-a-development-branch` to merge `feat/orgs-column` into `master`.

---

## Self-Review (completed by author)

- **Spec coverage:** structured directory/no-AI-search (T3 extract, T4/T5 routes) ✓; topic from issues-search via crosswalk (T2 inferTopic, T3 issueUrlToTopicId) ✓; pre-populated editable dropdown (T6) ✓; county-only + borough alias + statewide-always (T2 resolveCounty/selectOrgs) ✓; top-3 local-first ranking (T2) ✓; single shared logic module (T2, imported by T4/T5) ✓; two-column UI (T6) ✓; `orgs-directory.json` shape (T3, consumed everywhere) ✓; error/empty states (T4 400, T6 empty messages) ✓; deferred ZIP/City + org-card feedback (not built) ✓.
- **Placeholder scan:** none — every step has concrete code/commands.
- **Type/název consistency:** `selectOrgs(directory, topicId, county, limit)`, `inferTopic(results, directory)`, `resolveCounty(input)` identical across the `.d.mts`, tests, worker, and serve-local. `orgsByTopicId` keyed by string id; `selectOrgs` does `String(topicId)`. Results carry `url`; `issueUrlToTopicId`/`inferTopic` both key on canonical `url`. `orgs-directory.json` fields (`topics`/`issueUrlToTopicId`/`orgsByTopicId`/`orgs`) match producer (T3) and consumers (T2/T4/T5).
