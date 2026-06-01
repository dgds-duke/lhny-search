import { readFileSync } from "node:fs";
import { loadCfCreds } from "./lib/cf.mjs";

// Verifies search quality against the REST /search endpoint, mirroring the
// Worker's behavior: fetch up to 20 chunks, collapse to distinct pages with the
// count-boosted policy, enrich via manifest.json, print the top 5.
// Usage: node scripts/verify-rest.mjs "query one" "query two" ...
const { base, token } = loadCfCreds();
const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));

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

async function search(query) {
  const res = await fetch(`${base}/search`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ query, ai_search_options: { retrieval: { max_num_results: 20 } } }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text}`);
  return JSON.parse(text);
}

const queries = process.argv.slice(2);
if (queries.length === 0) {
  queries.push(
    "my landlord is trying to evict me",
    "I lost my job and can't pay rent",
    "how do I get a divorce",
    "my employer didn't pay my wages",
  );
}

for (const q of queries) {
  console.log(`\n=== "${q}" ===`);
  try {
    const data = await search(q);
    const chunks = data?.result?.chunks ?? [];
    // dedup by canonical URL (mirrors handleSearch), fall back to key when unknown
    const pages = [];
    const seen = new Set();
    for (const p of rankPages(chunks)) {
      if (pages.length >= 5) break;
      const meta = manifest[p.key];
      const dedupKey = meta?.url ?? p.key;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      pages.push({ ...p, meta });
    }
    if (pages.length === 0) {
      console.log("  (no results — index may still be empty/indexing)");
      continue;
    }
    for (const [i, p] of pages.entries()) {
      const title = p.meta?.title ?? p.key;
      const url = p.meta?.url ?? "(unknown url)";
      console.log(`  ${i + 1}. [${p.score.toFixed(3)}] ${title}  (${p.meta?.topic ?? "?"})`);
      console.log(`     ${url}`);
    }
  } catch (e) {
    console.log("  ERROR:", e.message);
  }
}
