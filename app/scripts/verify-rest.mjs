import { readFileSync } from "node:fs";
import { loadCfCreds } from "./lib/cf.mjs";
import { searchPages } from "./lib/search-rest.mjs";

// Verifies search quality against the REST /search endpoint, using the same
// pipeline (rank -> dedup -> enrich) the Worker uses.
// Usage: node scripts/verify-rest.mjs "query one" "query two" ...
const { base, token } = loadCfCreds();
const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));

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
    const results = await searchPages(q, { base, token, manifest });
    if (results.length === 0) {
      console.log("  (no results — index may still be empty/indexing)");
      continue;
    }
    for (const [i, r] of results.entries()) {
      console.log(`  ${i + 1}. [${r.score.toFixed(3)}] ${r.title}  (${r.topic || "?"})`);
      console.log(`     ${r.url}`);
    }
  } catch (e) {
    console.log("  ERROR:", e.message);
  }
}
