# lhny-search

Prototype operator search over LawHelpNY `issues/` topic pages, backed by the
Cloudflare AI Search instance `lhny` (default namespace).

## Prerequisites
- `wrangler whoami` shows you are logged in with `ai-search write` + `run` scopes.

## 1. Build the corpus + manifest
```bash
cd app
npm install
npm run extract     # -> clean/**.md + manifest.json (commit manifest.json)
```

## 2. Ingest into AI Search (one-time)
Terminal A (keeps the binding + ingest route live; `.dev.vars` sets ALLOW_INGEST):
```bash
npm run dev         # wrangler dev on http://localhost:8787
```
Terminal B:
```bash
npm run ingest      # POSTs each clean/**.md to /admin/ingest
curl -s http://localhost:8787/admin/stats   # confirm indexed count
```

## 3. Query
- Browser: http://localhost:8787
- API: `curl -s http://localhost:8787/api/search -H 'content-type: application/json' -d '{"query":"my landlord is evicting me"}'`

## 4. Deploy
```bash
npm run deploy      # ingest/stats routes are inert in prod (no ALLOW_INGEST)
```

## Tests
```bash
npm test
```
