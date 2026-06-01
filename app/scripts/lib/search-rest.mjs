// Shared REST search pipeline used by verify-rest.mjs and serve-local.mjs.
// Mirrors the Worker's src/lib/{rank,search}.ts behavior in plain JS:
// fetch chunks -> count-boosted rank by page -> dedup by canonical URL -> enrich.
const MAX_CHUNKS = 20;
const SNIPPET_MAX = 240;
const BONUS_PER_CHUNK = 0.02;
const MAX_BONUS = 0.1;

function rankPages(chunks) {
  const byKey = new Map();
  for (const ch of chunks) {
    const key = ch.item?.key;
    if (!key) continue;
    const p = byKey.get(key);
    if (!p) byKey.set(key, { key, best: ch.score, bestText: ch.text, count: 1 });
    else {
      p.count++;
      if (ch.score > p.best) {
        p.best = ch.score;
        p.bestText = ch.text;
      }
    }
  }
  return [...byKey.values()]
    .map((p) => ({
      key: p.key,
      score: p.best + Math.min(MAX_BONUS, BONUS_PER_CHUNK * (p.count - 1)),
      bestText: p.bestText,
    }))
    .sort((a, b) => b.score - a.score);
}

function makeSnippet(text) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t.length > SNIPPET_MAX ? t.slice(0, SNIPPET_MAX).trimEnd() + "…" : t;
}

export async function searchPages(query, { base, token, manifest, limit = 5 }) {
  const res = await fetch(`${base}/search`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ query, ai_search_options: { retrieval: { max_num_results: MAX_CHUNKS } } }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text}`);
  const chunks = JSON.parse(text)?.result?.chunks ?? [];

  const results = [];
  const seen = new Set();
  for (const page of rankPages(chunks)) {
    if (results.length >= limit) break;
    const meta = manifest[page.key];
    const url = meta?.url ?? "#";
    const dedupKey = meta?.url ?? page.key;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    results.push({
      title: meta?.title ?? page.key,
      url,
      topic: meta?.topic ?? "",
      score: page.score,
      snippet: makeSnippet(page.bestText),
    });
  }
  return results;
}
