export interface Chunk {
  id: string;
  score: number;
  text: string;
  type?: string;
  item?: { key: string; metadata?: Record<string, unknown>; timestamp?: number };
  scoring_details?: Record<string, unknown>;
}

// The Workers binding returns {search_query, chunks} at the top level;
// the REST API wraps the same payload in {success, result: {...}}.
export interface SearchResponse {
  chunks?: Chunk[];
  search_query?: string;
  result?: { chunks?: Chunk[]; search_query?: string };
  success?: boolean;
}

export interface RankedPage {
  key: string;
  score: number;
  bestText: string;
}

export interface ManifestEntry {
  url: string;
  title: string;
  topic: string;
}
export type Manifest = Record<string, ManifestEntry>;

export interface SearchResult {
  title: string;
  url: string;
  topic: string;
  score: number;
  snippet: string;
}

export interface AiSearchInstance {
  search(opts: {
    query?: string;
    messages?: { role: string; content: string }[];
    ai_search_options?: Record<string, unknown>;
  }): Promise<SearchResponse>;
  items: {
    upload(
      key: string,
      content: string | ArrayBuffer,
      opts?: { metadata?: Record<string, unknown> },
    ): Promise<unknown>;
  };
  stats(): Promise<unknown>;
}

export interface Env {
  SEARCH: AiSearchInstance;
  ALLOW_INGEST?: string;
}
