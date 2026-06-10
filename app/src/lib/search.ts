import type { AiSearchInstance, Chunk, Manifest, SearchResult } from "./types";
import { rankPages } from "./rank";

const MAX_CHUNKS = 20;
const SNIPPET_MAX = 240;

function makeSnippet(text: string): string {
  // String(... ?? "") guards against a null/missing text in the untyped API
  // response (mirrors scripts/lib/search-rest.mjs).
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t.length > SNIPPET_MAX ? t.slice(0, SNIPPET_MAX).trimEnd() + "…" : t;
}

export async function handleSearch(
  query: string,
  search: AiSearchInstance["search"],
  manifest: Manifest,
  limit = 5,
): Promise<SearchResult[]> {
  const resp = await search({
    query,
    ai_search_options: { retrieval: { max_num_results: MAX_CHUNKS } },
  });
  // Binding responses put chunks at the top level; REST responses nest them
  // under result. Accept both so this lib works against either transport.
  const chunks: Chunk[] = resp?.chunks ?? resp?.result?.chunks ?? [];

  // rankPages dedups by item.key; collapse further by canonical URL so paginated
  // variants of one topic (issues/x, issues/x__page-0, ...) -> a single result.
  // rankPages is sorted by score desc, so the first key seen per URL is the best.
  const results: SearchResult[] = [];
  const seen = new Set<string>();
  for (const page of rankPages(chunks)) {
    if (results.length >= limit) break;
    const meta = manifest[page.key];
    const url = meta?.url ?? "#";
    // Dedup by canonical URL when known; otherwise by the page's own key so
    // unknown pages (no manifest entry) don't all collapse under the "#" fallback.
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
