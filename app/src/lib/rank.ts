import type { Chunk, RankedPage } from "./types";

// Count-boost tuning. A page's score is its best chunk's score plus a small
// bonus for each *additional* matching chunk, capped at MAX_BONUS. This rewards
// pages that match the query in several places (more likely on-topic) while
// keeping the bonus small enough that it cannot override a clearly stronger
// single match or let a merely long page dominate.
const BONUS_PER_CHUNK = 0.02;
const MAX_BONUS = 0.1;

/**
 * Aggregate AI Search chunks (which may repeat item.key) into DISTINCT pages,
 * highest-relevance first. Each page keeps the text of its highest-scoring
 * chunk in `bestText` (used for the result snippet). Chunks with no `item`, a
 * missing `item.key`, or an empty `item.key` are ignored.
 *
 * Scoring policy: count-boosted (see tuning constants above).
 */
export function rankPages(chunks: Chunk[]): RankedPage[] {
  const byKey = new Map<string, { best: number; bestText: string; count: number }>();

  for (const chunk of chunks) {
    const key = chunk.item?.key;
    if (!key) continue;
    const page = byKey.get(key);
    if (!page) {
      byKey.set(key, { best: chunk.score, bestText: chunk.text, count: 1 });
    } else {
      page.count += 1;
      // strict > keeps the first-seen chunk's text when scores tie
      if (chunk.score > page.best) {
        page.best = chunk.score;
        page.bestText = chunk.text;
      }
    }
  }

  return [...byKey.entries()]
    .map(([key, { best, bestText, count }]) => ({
      key,
      score: best + Math.min(MAX_BONUS, BONUS_PER_CHUNK * (count - 1)),
      bestText,
    }))
    .sort((a, b) => b.score - a.score);
}
