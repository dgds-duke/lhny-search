import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { loadCfCreds } from "./lib/cf.mjs";
import { searchPages } from "./lib/search-rest.mjs";
import { selectOrgs, inferTopic, countTopicOrgs } from "../src/lib/orgs-select.mjs";

// Localhost preview of the operator UI WITHOUT Cloudflare Workers. Serves the
// same public/index.html and answers POST /api/search by calling the AI Search
// REST endpoint (token from .cf.env). Use this to click through the prototype
// while the binding-based `wrangler dev` remote session is unavailable.
// The Worker (src/worker.ts) remains the production artifact.
const PORT = Number(process.env.PORT ?? 8788);
const { base, token } = loadCfCreds();
const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const directory = JSON.parse(readFileSync("orgs-directory.json", "utf8"));
const html = readFileSync("public/index.html", "utf8");

function send(res, status, body, type = "application/json") {
  res.writeHead(status, { "content-type": type });
  res.end(body);
}

const server = createServer((req, res) => {
  if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
    return send(res, 200, html, "text/html; charset=utf-8");
  }
  if (req.method === "POST" && req.url === "/api/search") {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      let query = "";
      try {
        query = (JSON.parse(raw).query ?? "").trim();
      } catch {
        return send(res, 400, JSON.stringify({ error: "invalid JSON body" }));
      }
      if (!query) return send(res, 400, JSON.stringify({ error: "query is required" }));
      if (query.length > 1000) return send(res, 400, JSON.stringify({ error: "query too long" }));
      try {
        const results = await searchPages(query, { base, token, manifest });
        send(res, 200, JSON.stringify({ results, topics: directory.topics, inferredTopicId: inferTopic(results, directory) }));
      } catch (e) {
        send(res, 502, JSON.stringify({ error: "search failed", detail: String(e?.message ?? e) }));
      }
    });
    return;
  }
  if (req.method === "GET" && req.url.startsWith("/api/orgs")) {
    const u = new URL(req.url, "http://localhost");
    const topicRaw = u.searchParams.get("topic");
    const topicId = topicRaw === null ? NaN : Number(topicRaw);
    if (!topicRaw || !Number.isInteger(topicId)) return send(res, 400, JSON.stringify({ error: "topic is required" }));
    const orgs = selectOrgs(directory, topicId, u.searchParams.get("county") || "");
    const total = directory.orgsByTopicId[String(topicId)]?.length ?? 0;
    return send(res, 200, JSON.stringify({ orgs, total }));
  }
  send(res, 404, JSON.stringify({ error: "not found" }));
});

server.listen(PORT, () => {
  console.log(`lhny-search local preview: http://localhost:${PORT}  (REST-backed)`);
});
