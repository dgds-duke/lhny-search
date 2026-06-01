import { describe, it, expect } from "vitest";
import worker from "../src/worker";
import type { Env } from "../src/lib/types";

function mockEnv(overrides: Partial<Env> = {}): Env {
  return {
    SEARCH: {
      search: async () => ({
        success: true,
        result: { chunks: [{ id: "1", score: 0.9, text: "eviction help", item: { key: "issues/housing/eviction.md" } }] },
      }),
      items: { upload: async (key: string) => ({ key, status: "queued" }) },
      stats: async () => ({ indexed: 209 }),
    },
    ...overrides,
  } as Env;
}

const req = (path: string, init?: RequestInit) => new Request(`http://localhost${path}`, init);
const post = (path: string, body: unknown, env: Env, extra?: Partial<Env>) =>
  worker.fetch(req(path, { method: "POST", body: JSON.stringify(body) }), { ...env, ...extra } as Env);

describe("worker", () => {
  it("400s on an empty query", async () => {
    const r = await post("/api/search", { query: "" }, mockEnv());
    expect(r.status).toBe(400);
  });

  it("returns a results array for a valid query", async () => {
    const r = await post("/api/search", { query: "eviction" }, mockEnv());
    expect(r.status).toBe(200);
    const data = (await r.json()) as { results: unknown[] };
    expect(Array.isArray(data.results)).toBe(true);
  });

  it("403s on /admin/ingest when ALLOW_INGEST is unset", async () => {
    const r = await post("/admin/ingest", { key: "k.md", content: "c" }, mockEnv());
    expect(r.status).toBe(403);
  });

  it("uploads via /admin/ingest when ALLOW_INGEST=true", async () => {
    const r = await post("/admin/ingest", { key: "k.md", content: "hi" }, mockEnv(), { ALLOW_INGEST: "true" });
    expect(r.status).toBe(200);
  });

  it("404s unknown routes", async () => {
    const r = await worker.fetch(req("/nope"), mockEnv());
    expect(r.status).toBe(404);
  });

  it("GET /api/orgs returns ALL providers for a topic (no 3-cap) with a total", async () => {
    const r = await worker.fetch(req("/api/orgs?topic=9234"), mockEnv());
    expect(r.status).toBe(200);
    const data = (await r.json()) as { orgs: unknown[]; total: number };
    expect(Array.isArray(data.orgs)).toBe(true);
    expect(typeof data.total).toBe("number");
    expect(data.orgs.length).toBe(data.total); // no county => every provider returned
  });
  it("GET /api/orgs 400s without a topic", async () => {
    const r = await worker.fetch(req("/api/orgs"), mockEnv());
    expect(r.status).toBe(400);
  });
  it("/api/search response includes topics + inferredTopicId fields", async () => {
    const r = await post("/api/search", { query: "eviction" }, mockEnv());
    const data = (await r.json()) as { topics: unknown[]; inferredTopicId: unknown };
    expect(Array.isArray(data.topics)).toBe(true);
    expect("inferredTopicId" in data).toBe(true);
  });
});
