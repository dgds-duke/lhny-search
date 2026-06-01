# lhny-search

Prototype operator search over LawHelpNY `issues/` topic pages, backed by the
Cloudflare AI Search instance `lhny` (default namespace). An operator pastes a
caller's question and gets the top-5 most relevant LawHelpNY topic pages
(title, link, snippet, relevance score).

## How it works

```
pages/www.lawhelpny.org/issues/**.html
        │  npm run extract  (strip nav chrome, keep #content)
        ▼
app/clean/**.md  +  app/manifest.json   (key -> {url, title, topic})
        │  ingest (REST Items API or Worker binding)
        ▼
AI Search instance "lhny"  (Vectorize + R2)
        ▲  query: /search -> chunks
        │  rank (count-boosted) -> dedup by canonical URL -> top 5 -> enrich via manifest
   operator UI  (public/index.html)
```

Two ways to run the query layer:
- **Worker** (`src/worker.ts`) — production artifact; uses the AI Search **binding**.
- **Local preview** (`scripts/serve-local.mjs`) — same UI, answers `/api/search` via the
  AI Search **REST** API. Use it to click through the prototype without deploying.

## Prerequisites

```bash
cd app
npm install
```

- An **API token** with `AI Search: Edit` + `AI Search: Run`
  (https://dash.cloudflare.com/profile/api-tokens). Put it in a git-ignored
  `app/.cf.env`:
  ```
  CLOUDFLARE_API_TOKEN=your_token_here
  ```
  Your `account_id` is already set in `wrangler.jsonc`.

> Note: the binding-based `wrangler dev` flow (below) needs `wrangler`'s remote
> proxy session ("edge-preview"), which requires a registered `*.workers.dev`
> subdomain and the matching token scope. Where that isn't available, use the
> **REST** flow — it's the same data and the same search behavior.

## 1. Build the corpus + manifest

```bash
npm run extract     # -> clean/**.md + manifest.json  (commit manifest.json)
```

## 2. Ingest into AI Search (one-time)

REST path (recommended; no Worker needed):
```bash
npm run ingest:rest   # uploads clean/**.md via the REST Items API
```
Confirm indexing completed (queued/running reach 0):
```bash
node --input-type=module -e "import {loadCfCreds} from './scripts/lib/cf.mjs'; const {base,token}=loadCfCreds(); const s=(await (await fetch(base+'/stats',{headers:{Authorization:'Bearer '+token}})).json()).result; console.log(s)"
```

Worker-binding path (if `wrangler dev` remote works on your account):
```bash
npm run dev     # terminal A (.dev.vars sets ALLOW_INGEST=true)
npm run ingest  # terminal B: POSTs clean/**.md to /admin/ingest
```

## 3. Query

Local preview UI (REST-backed):
```bash
npm run serve   # http://localhost:8788
```
Check relevance from the CLI:
```bash
npm run verify                       # runs a few sample operator queries
npm run verify "how do I get a divorce"
```

## 4. Deploy the Worker (optional, outward-facing)

```bash
npm run deploy   # ingest/stats admin routes are inert in prod (no ALLOW_INGEST)
```
The deployed Worker uses the binding natively (no edge-preview needed) and serves
the UI + `/api/search` at its `*.workers.dev` URL.

## Tests

```bash
npm test          # vitest: extract helpers, rankPages, handleSearch, worker routing
npx tsc --noEmit  # typecheck
```

## Files

| Path | Role |
|------|------|
| `scripts/extract.mjs` (+ `lib/extract.mjs`) | HTML → clean Markdown + manifest |
| `scripts/ingest-rest.mjs` / `ingest.mjs` | upload corpus (REST / Worker binding) |
| `scripts/verify-rest.mjs` | print top-5 for sample queries (REST) |
| `scripts/serve-local.mjs` | localhost UI preview (REST) |
| `scripts/lib/{cf,search-rest}.mjs` | shared creds + REST search pipeline |
| `src/lib/{types,rank,search}.ts` | Worker types, count-boosted ranking, orchestrator |
| `src/worker.ts` | Worker: `/api/search` + guarded `/admin/{ingest,stats}` |
| `public/index.html` | operator UI |
