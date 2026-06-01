import type { AiSearchInstance, Chunk, Manifest, SearchResult } from "./types";
import { rankPages } from "./rank";

const MAX_CHUNKS = 20;
const SNIPPET_MAX = 240;

function makeSnippet(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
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
  const chunks: Chunk[] = resp?.result?.chunks ?? [];
  return rankPages(chunks)
    .slice(0, limit)
    .map((page) => {
      const meta = manifest[page.key];
      return {
        title: meta?.title ?? page.key,
        url: meta?.url ?? "#",
        topic: meta?.topic ?? "",
        score: page.score,
        snippet: makeSnippet(page.bestText),
      };
    });
}
