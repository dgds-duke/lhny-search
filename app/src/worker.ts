import type { Env } from "./lib/types";
import { handleSearch } from "./lib/search";
import manifest from "../manifest.json";
import directory from "../orgs-directory.json";
import { selectOrgs, inferTopic, countTopicOrgs } from "./lib/orgs-select.mjs";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function apiSearch(request: Request, env: Env): Promise<Response> {
  let body: { query?: string };
  try {
    body = (await request.json()) as { query?: string };
  } catch {
    return json({ error: "invalid JSON body" }, 400);
  }
  const query = (body.query ?? "").trim();
  if (!query) return json({ error: "query is required" }, 400);
  if (query.length > 1000) return json({ error: "query too long" }, 400);
  try {
    const results = await handleSearch(query, (opts) => env.SEARCH.search(opts), manifest);
    return json({ results, topics: directory.topics, inferredTopicId: inferTopic(results, directory) });
  } catch (e) {
    return json({ error: "search failed", detail: String((e as Error)?.message ?? e) }, 502);
  }
}

function apiOrgs(url: URL): Response {
  const topicRaw = url.searchParams.get("topic");
  const topicId = topicRaw === null ? NaN : Number(topicRaw);
  if (!topicRaw || !Number.isInteger(topicId)) return json({ error: "topic is required" }, 400);
  const county = url.searchParams.get("county") ?? "";
  const orgs = selectOrgs(directory, topicId, county, Infinity);
  const total = countTopicOrgs(directory, topicId);
  return json({ orgs, total });
}

async function adminIngest(request: Request, env: Env): Promise<Response> {
  if (env.ALLOW_INGEST !== "true") return json({ error: "ingest disabled" }, 403);
  let body: { key?: string; content?: string };
  try {
    body = (await request.json()) as { key?: string; content?: string };
  } catch {
    return json({ error: "invalid JSON body" }, 400);
  }
  if (!body.key || !body.content) return json({ error: "key and content are required" }, 400);
  try {
    const item = await env.SEARCH.items.upload(body.key, body.content);
    return json({ ok: true, item });
  } catch (e) {
    return json({ error: "upload failed", detail: String((e as Error)?.message ?? e) }, 502);
  }
}

async function adminStats(env: Env): Promise<Response> {
  if (env.ALLOW_INGEST !== "true") return json({ error: "stats disabled" }, 403);
  try {
    return json({ ok: true, stats: await env.SEARCH.stats() });
  } catch (e) {
    return json({ error: "stats failed", detail: String((e as Error)?.message ?? e) }, 502);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === "POST" && pathname === "/api/search") return apiSearch(request, env);
    if (request.method === "POST" && pathname === "/admin/ingest") return adminIngest(request, env);
    if (request.method === "GET" && pathname === "/admin/stats") return adminStats(env);
    if (request.method === "GET" && pathname === "/api/orgs") return apiOrgs(new URL(request.url));
    return json({ error: "not found" }, 404);
  },
};
