# LawHelpNY AI Search Prototype — Design

- **Date:** 2026-06-01
- **Status:** Draft (awaiting review)
- **Author:** keith@smallscale.org (with Claude Code)

## Context & Goal

LawHelpNY (`lawhelpny.org`) has been scraped locally into `pages/www.lawhelpny.org/`
(~4,456 pages). A Cloudflare **AI Search** instance named `lhny` already exists in the
account's **`default`** namespace.

We want a prototype that helps **chat operators** surface relevant legal-aid information
in response to free-text user queries. Concretely:

1. **Ingest** the English "issues" topic pages (`pages/www.lawhelpny.org/issues/`, 209 HTML
   files) into the `lhny` AI Search instance, using its built-in storage upload.
2. **Build a small web app** where an operator pastes a user's question (unstructured text)
   and gets back the **top 5 most relevant pages**, each shown as title + link to
   lawhelpny.org + snippet + relevance score.

This is a proof-of-concept for the organization. A second namespace/instance for
**organizations** (legal-aid provider listings) will be added later; the web app should be
structured so querying a second source is a small, additive change.

## Non-Goals / Deferred

- Organizations namespace/instance (design leaves a seam for it; not built now).
- Spanish pages (`es/issues/`, 182 files) — English only for v1.
- AI-generated answer summaries (chat completions) — retrieval only for v1.
- Authentication / access control on the web app.
- Ingesting non-`issues` content (`resource/`, `guide/`, `organization/`, etc.).

## Data Source Analysis

The `issues/` pages are **topic hub pages**, not the deep legal content itself. Each page
(e.g. `issues/housing/disability-and-housing.html`) contains:

- A page title (`<title>… | LawHelpNY</title>`).
- A `<main id="content">` region listing the topic's sub-topics and a curated set of
  resource titles ("What is the NYC Rent Freeze Program?", "Requesting reasonable
  accommodations in housing", …) with "Read More" links.

The actual article text lives under `/resource/` pages (out of scope for v1). For an
operator triaging a query, returning the right **topic hub** is genuinely useful: it is the
curated entry point into a subject area.

Key consequence for retrieval quality: the raw HTML is ~30–85 KB but the *unique* content
is < 1 KB; the rest is site-wide navigation/menu chrome repeated identically on every page.
If we uploaded raw HTML, that chrome would be indexed on all 209 pages and blur retrieval.
**We therefore extract just the `<main id="content">` text before upload.**

- File count (English issues): **209**.
- Longest relative path: **89 chars** — safely under the AI Search item-key limit of 128,
  so we use the relative path as the item `key`.

## AI Search API Facts (from `ai-search-docs.md`)

- **Built-in storage** (Items API) is available on instances created after 2026-04-16.
  *Assumption to verify during implementation:* `lhny` has built-in storage (Overview tab
  in the dashboard, or a successful `items.upload` confirms it).
- **Upload** via Workers binding: `env.SEARCH.items.upload(key, content[, {metadata}])`
  (string content accepted; returns immediately, queued) or `items.uploadAndPoll(...)`
  (waits for indexing).
- **Search** via binding: `env.SEARCH.search({ query | messages, ai_search_options })`.
  Returns `{ result: { chunks: [{ id, score, text, type, item: { key, metadata,
  timestamp }, scoring_details }], search_query }, success }`.
  - Results are **chunks, not pages** — one page can produce several chunks. "Top 5 pages"
    requires deduping by `item.key`.
  - `ai_search_options.retrieval.max_num_results` controls how many chunks come back.
- **Local dev:** add `"remote": true` to the binding so `wrangler dev` proxies to the real
  deployed instance.

## Authentication

The existing `wrangler` OAuth session already holds `ai-search (write)` and
`ai-search (run)` scopes (verified via `wrangler whoami`). **No separate API token is
needed** — both ingest (via the binding, `remote: true`) and query use the OAuth session.
Note: global `wrangler` is 4.64.0; the project pins a newer `wrangler` (>= 4.68.1) in
`devDependencies` so binding types and `remote: true` behave correctly.

## Architecture Overview

Two loosely-coupled parts in one project:

```
┌─ Part 1: Ingestion (one-time) ───────────────┐   ┌─ Part 2: Query web app (Worker) ─────────┐
│ extract.mjs                                   │   │ wrangler dev / deploy                    │
│   issues/**.html ──► clean/**.md              │   │                                          │
│                  └─► manifest.json            │   │  GET  /            → static UI           │
│                                               │   │  POST /api/search  → SEARCH.search()     │
│ ingest.mjs (local) ──HTTP──► /admin/ingest ───┼──►│                      dedup→top5 + manifest│
│   (reads clean/**.md, posts each file)        │   │                                          │
│                                  env.SEARCH.items.upload(key, content)                       │
└───────────────────────────────────────────────┘   └──────────────────────────────────────────┘
                         both talk to the same deployed `lhny` instance (remote:true)
```

### Part 1 — Ingestion

**`scripts/extract.mjs`** (Node, run locally):
- Walk `pages/www.lawhelpny.org/issues/**/*.html` (English only — exclude `es/`).
- For each file:
  - Parse out `<main id="content">…</main>`; strip `<script>`, `<style>`, `<nav>`.
  - Reduce to clean whitespace-collapsed text.
  - Extract title from `<title>` (drop the ` | LawHelpNY` suffix).
  - Write `clean/<relpath>.md` where the file begins with `# {title}` followed by the
    content text. (Title-as-H1 strengthens retrieval; content gives the body.)
- Emit **`manifest.json`**: `{ "<key>": { "url", "title", "topic" } }`, where:
  - `key` = relative path with `.html` → `.md`, e.g. `issues/housing/eviction.md`.
  - `url` = `https://www.lawhelpny.org/` + relpath without extension, e.g.
    `https://www.lawhelpny.org/issues/housing/eviction`.
  - `topic` = first path segment under `issues/` (e.g. `housing`), for display/grouping.
- Skips pages with empty extracted content; logs them.

**`scripts/ingest.mjs`** (Node, run locally while `wrangler dev` is running):
- Read every `clean/**/*.md`.
- POST each `{ key, content }` to `http://localhost:8787/admin/ingest` with small
  concurrency (e.g. 5 at a time).
- On completion, GET `/admin/stats` (proxies `env.SEARCH.stats()`) and report indexed item
  count. Retry transient failures per-file; write failures to `ingest-errors.log`; never
  abort the whole batch.

**Worker ingest route** `POST /admin/ingest` (guarded — only mounted when an
`ALLOW_INGEST` env/var flag is set, so it is inert in production):
- Body: `{ key: string, content: string }`.
- Calls `env.SEARCH.items.upload(key, content)` and returns the queued item status.

> Why an HTTP bridge instead of a pure Node uploader? The binding (and thus token-free
> auth) only exists inside the Worker runtime, and a Worker cannot read the local
> filesystem. The local driver reads files; the Worker route forwards them to the binding.

### Part 2 — Query Web App (Cloudflare Worker)

**`wrangler.jsonc`:**
```jsonc
{
  "name": "lhny-search",
  "main": "src/worker.ts",
  "compatibility_date": "2026-05-01",
  "assets": { "directory": "public" },
  "ai_search": [
    { "binding": "SEARCH", "instance_name": "lhny", "remote": true }
  ]
}
```

**`src/worker.ts`:**
- `GET /` and other non-API paths → served from `public/` static assets.
- `POST /api/search` with `{ query: string }`:
  1. Validate (non-empty, reasonable length) → else `400`.
  2. `env.SEARCH.search({ query, ai_search_options: { retrieval: { max_num_results: 20 } } })`.
  3. **Aggregate chunks → pages** (the ranking decision — see below).
  4. Take top 5 pages; enrich each with `manifest[key]` → `{ title, url }`; build snippet
     from the best chunk's `text`.
  5. Return `{ results: [{ title, url, topic, score, snippet }] }`.
  - AI Search error → `502` with a short message; no results → `{ results: [] }` (UI shows
    a friendly empty state).
- `POST /admin/ingest` (guarded) as described in Part 1.

**`public/index.html` (+ small JS/CSS):**
- A single search box + submit; on submit, `fetch('/api/search')` and render up to 5
  results: **title** (anchor to `url`, opens lawhelpny.org), topic tag, snippet, and a
  relevance score. Loading + empty + error states. Plain, fast, operator-focused.

## Key Data Structures

```ts
// manifest.json entry
type ManifestEntry = { url: string; title: string; topic: string };

// /api/search response
type SearchResult = { title: string; url: string; topic: string; score: number; snippet: string };
```

## Ranking: chunk → page aggregation  (← user contribution point)

This is the one piece with multiple valid designs and a direct effect on result quality, so
per our working style it will be left as a scaffolded function with a clear signature + TODO
for the user to implement (~8 lines) during build. The decision: given ~20 chunks that may
repeat `item.key`, how do we score and order the distinct pages?

Candidate policies to weigh:
- **Best chunk wins:** page score = max chunk score. Simple, predictable.
- **Average:** page score = mean of its chunks. Penalizes pages with one strong + several
  weak chunks.
- **Count-boosted:** combine best score with a small bonus for multiple matching chunks
  (a page matching the query in several places may be more on-topic).

Function shape (in `src/worker.ts`):
```ts
// chunks: search result chunks (each has item.key, score, text)
// returns distinct pages, highest-relevance first
function rankPages(chunks: Chunk[]): { key: string; score: number; bestText: string }[] { /* TODO */ }
```

## Project Structure

```
lhny/                         (existing)
├─ pages/www.lawhelpny.org/issues/**     existing scraped HTML (input)
├─ ai-search-docs.md                     existing
├─ docs/superpowers/specs/…-design.md    this spec
└─ app/                                  NEW — the prototype
   ├─ package.json                       pins wrangler >=4.68.1, @cloudflare/workers-types
   ├─ wrangler.jsonc
   ├─ tsconfig.json
   ├─ src/worker.ts                      query API + guarded ingest route
   ├─ manifest.json                      generated by extract.mjs (bundled into worker)
   ├─ public/index.html                  operator UI
   ├─ scripts/extract.mjs                HTML → clean/**.md + manifest.json
   ├─ scripts/ingest.mjs                 local driver → /admin/ingest
   └─ clean/issues/**.md                 generated cleaned corpus (input to ingest)
```
**Decided:** prototype lives in `app/` (repo root keeps `pages/`, docs, scraper). The repo
is initialized with git and the spec is committed.

## Verification / Acceptance Criteria

1. `extract.mjs` produces 209 (minus any empty) `clean/**.md` files and a `manifest.json`
   whose keys exactly match the cleaned files; spot-check 3 files contain real topic text
   and no nav chrome.
2. After `ingest.mjs`, `env.SEARCH.stats()` reports ≈209 indexed items with no errors.
3. `wrangler dev` running: `POST /api/search {"query":"my landlord is evicting me"}`
   returns 5 distinct pages; the housing/eviction topic page ranks in the top results, each
   with a valid lawhelpny.org URL and a non-empty snippet.
4. The UI renders those 5 results with working links, snippets, and scores; empty/error
   states behave.

## Open Questions / To Confirm During Implementation

- Confirm `lhny` has built-in storage (created after 2026-04-16). If not, fall back to the
  REST Items API or migrate; this would change the ingest path only.
```
