# Organizations Column — Design

- **Date:** 2026-06-01
- **Status:** Draft (awaiting review)
- **Builds on:** [[lhny-ai-search-prototype]]; the search app in `app/`.

## Goal

Add a second column to the operator search UI that surfaces the **top 3 legal-aid
organizations** for the caller's situation, matched by **topic + county** —
mirroring LawHelpNY's own `find-legal-help` directory. This is a **structured
directory lookup, not AI Search**: AI Search still classifies the free-text query
into a topic (the issues side), and that inferred topic drives the org filter.

## Key decisions (from brainstorming)

- **No AI Search for orgs.** The topic→provider mapping is curated and already
  scraped; location is a structured county attribute. Structured filtering is more
  accurate here than embeddings.
- **Topic source:** the **top issue result's topic**, via an issue→topic-ID
  crosswalk (135/138 issue pages match a directory topic by name). Surfaced in a
  **pre-populated, editable Topic dropdown** so the operator can change it.
- **Location:** an **optional county box** (autocomplete over the 62 NY counties +
  borough aliases). **County-only for v1**; ZIP/City→county deferred.
- **Always include statewide orgs.** When no county is given, show topic matches
  (statewide-first). Return **top 3**.

## Data grounding (verified against the scrape)

- **Topic→orgs:** 939 `find-legal-help__…topic-<id>.html` pages, each listing
  `/organization/<slug>` links for one topic ID (paginated; aggregate per topic).
- **Topic name↔ID:** the `find-legal-help` Topic `<select>` (210 options).
- **Org records:** every org page has JSON-LD `LegalService` with `name`,
  `description`, `telephone`, `address`, `url`. (`contactPoint.areaServed` is
  uniformly `State: "New York"` — **not** usable for county filtering.)
- **Counties served:** parsed from the visible **"Locations Served"** section
  (422/449 yield ≥1 county; the rest are statewide, incl. the phrasing
  "State-wide"). NYC boroughs appear as their county names (Kings, Queens, New
  York, Bronx, Richmond).
- **Crosswalk:** issue page title == directory topic name for 135/138 leaf pages.

## Architecture

```
BUILD (one-time)                                QUERY (per request)
scripts/extract-orgs.mjs                        /api/search (issues, AI Search)
  find-legal-help dropdown   ─┐                   └─> top result -> issueUrlToTopicId -> topicId
  939 topic pages            ─┼─> orgs-directory   (returns results + inferredTopicId + topics[])
  449 org pages (JSON-LD +    │     .json
    Locations Served)        ─┘   (bundled into    /api/orgs?topic=<id>&county=<name>
                                   the Worker)        └─> structured lookup over orgs-directory.json
                                                          -> top 3 orgs   (NO AI Search)
client: two columns — issues (left) + organizations (right, with topic dropdown + county box)
```

### `orgs-directory.json` (generated, committed, bundled into the Worker)

```ts
interface OrgsDirectory {
  topics: { id: number; name: string }[];            // for the dropdown
  issueUrlToTopicId: Record<string, number>;          // "https://www.lawhelpny.org/issues/housing/eviction" -> 9234
  orgsByTopicId: Record<number, string[]>;            // topicId -> [orgSlug] (directory order)
  orgs: Record<string, {                              // orgSlug -> record
    name: string;
    url: string;            // https://www.lawhelpny.org/organization/<slug>
    phone: string | null;
    blurb: string;          // first ~200 chars of description
    counties: string[];     // parsed NY counties
    statewide: boolean;
  }>;
}
```

## Build-time: `scripts/extract-orgs.mjs` (+ `scripts/lib/orgs-parse.mjs`)

Pure helpers in `orgs-parse.mjs` (unit-tested): `parseTopicOptions(html)`,
`parseDirectoryOrgSlugs(html)`, `parseOrgRecord(html, slug)` (JSON-LD + Locations
Served → counties/statewide, with borough handling and "State-wide" detection),
`titleToTopicId(title, topicsByName)`.

CLI walks: the dropdown (topics), the 939 directory pages (orgsByTopicId,
aggregating pagination), the 449 org pages (orgs), and the issue manifest
(issueUrlToTopicId via title match). Emits `app/orgs-directory.json`. Reports
counts + unmatched issue pages.

## Query-time

- **`/api/search`** (existing, issues): retrieval unchanged. The Worker's
  `apiSearch` then adds `inferredTopicId` (top result's url → `issueUrlToTopicId`,
  via `inferTopic`) and `topics` (the dropdown list) from the bundled directory.
  `handleSearch` itself is unchanged.
- **`/api/orgs`** (new): `{ topicId, county? }` → structured lookup:
  1. `orgsByTopicId[topicId]` → candidate slugs (empty/!topic ⇒ `[]`).
  2. Resolve `county` via borough alias; keep orgs whose `counties` include it
     **or** `statewide`. No county ⇒ keep all (statewide + any).
  3. Rank: county-local first, then statewide; preserve directory order within
     each; take **top 3**. Enrich from `orgs`.
- **Single source of truth for the logic:** `selectOrgs(directory, topicId,
  county, limit=3)` and `inferTopic(results, directory)` live in ONE plain-JS
  module **`src/lib/orgs-select.mjs`** (JSDoc-typed, with a hand-written
  `orgs-select.d.ts`), imported by BOTH `src/worker.ts` and `scripts/serve-local.mjs`.
  This avoids the TS/JS parity drift the issues side has (`rank.ts` vs the copy in
  `search-rest.mjs`).

## UI (`public/index.html`)

- Results area becomes **two columns** (stacks on narrow screens): **Legal
  topics** (left, existing cards + feedback) and **Organizations that can help**
  (right).
- Org column header: a **Topic `<select>`** (options = `topics`, pre-selected =
  `inferredTopicId`) and a **county input** with `<datalist>` autocomplete (62
  counties). Changing either calls `/api/orgs` and re-renders the column.
- Org card: **name** (link → LawHelpNY org page), phone, counties served (or
  "Statewide"), short blurb. Scale Justice styling. (No feedback controls on org
  cards in v1.)
- On a new search: issues render immediately; the org column auto-populates from
  `inferredTopicId` + current county box value.

## Error handling / edge cases

- Issue page with no topic match (3 of 138) ⇒ `inferredTopicId` null ⇒ org column
  shows "Pick a topic to see organizations" with the dropdown still usable.
- Topic with zero orgs, or county with no local orgs ⇒ fall back to statewide;
  if still none, friendly empty state.
- `/api/orgs` bad/missing topic ⇒ 400; internal error ⇒ 502; empty ⇒ `{orgs:[]}`.

## Testing

- Unit (vitest): `parseOrgRecord` county/statewide/borough cases;
  `parseDirectoryOrgSlugs`; `titleToTopicId`; `selectOrgs` (topic filter, county +
  borough, statewide inclusion, local-first ranking, top-3 limit, empty inputs);
  `inferTopic`.
- Extraction verified by running `extract-orgs` on real data: expect ~449 org
  records, ~200 topics, 135/138 issue keys mapped; spot-check 2 orgs' counties.
- Manual: query "evicted in Brooklyn" → Eviction orgs serving Kings; change topic
  & county in the UI → column updates.

## Out of scope (deferred)

ZIP/City→county matching; semantic org search; feedback controls on org cards;
wiring any feedback to a backend; Spanish org pages.

## File structure (new/changed under `app/`)

```
scripts/extract-orgs.mjs            NEW  build orgs-directory.json
scripts/lib/orgs-parse.mjs          NEW  pure parse helpers (topics, dir slugs, org record)
src/lib/orgs-select.mjs             NEW  selectOrgs + inferTopic (shared by worker + serve-local)
src/lib/orgs-select.d.ts            NEW  types for the shared module
src/worker.ts                       EDIT add GET /api/orgs; apiSearch adds inferredTopicId + topics
scripts/serve-local.mjs             EDIT add GET /api/orgs; /api/search adds inferredTopicId + topics
public/index.html                   EDIT two-column layout + org controls (dropdown + county box)
orgs-directory.json                 NEW (generated, committed; bundled into the Worker)
test/orgs-parse.test.mjs            NEW  parse helpers
test/orgs-select.test.mjs           NEW  selectOrgs + inferTopic
```
