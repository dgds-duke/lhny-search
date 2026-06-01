import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  parseTopicOptions, topicIdFromFilename, parseDirectoryOrgSlugs, parseOrgRecord,
} from "./lib/orgs-parse.mjs";

const ROOT = "../pages/www.lawhelpny.org"; // relative to app/
const MANIFEST = "manifest.json";          // existing issue manifest (key -> {url,title,topic})

// 1) topics from the find-legal-help dropdown
const topics = parseTopicOptions(readFileSync(join(ROOT, "find-legal-help.html"), "utf8"));
const idByName = new Map(topics.map((t) => [t.name.toLowerCase(), t.id]));

// 2) topic -> org slugs, aggregated across paginated directory pages
const orgsByTopicId = {};
for (const f of readdirSync(ROOT)) {
  const id = topicIdFromFilename(f);
  if (id === null) continue;
  const slugs = parseDirectoryOrgSlugs(readFileSync(join(ROOT, f), "utf8"));
  const set = new Set(orgsByTopicId[id] || []);
  for (const s of slugs) set.add(s);
  orgsByTopicId[id] = [...set];
}

// 3) org records
const orgs = {};
for (const f of readdirSync(join(ROOT, "organization"))) {
  if (!f.endsWith(".html")) continue;
  const slug = f.replace(/\.html$/, "");
  orgs[slug] = parseOrgRecord(readFileSync(join(ROOT, "organization", f), "utf8"), slug);
}

// 4) issue canonical URL -> topic id, via existing manifest titles
const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
const issueUrlToTopicId = {};
let mapped = 0, unmapped = [];
for (const [, entry] of Object.entries(manifest)) {
  const id = idByName.get((entry.title || "").toLowerCase());
  if (id) { issueUrlToTopicId[entry.url] = id; mapped++; }
  else unmapped.push(entry.title);
}

writeFileSync("orgs-directory.json",
  JSON.stringify({ topics, issueUrlToTopicId, orgsByTopicId, orgs }, null, 2) + "\n");

console.log(`topics: ${topics.length}`);
console.log(`topic ids with orgs: ${Object.keys(orgsByTopicId).length}`);
console.log(`org records: ${Object.keys(orgs).length}`);
console.log(`issue urls mapped to a topic: ${mapped} (unmapped: ${unmapped.length})`);
if (unmapped.length) console.log("  unmapped titles:", [...new Set(unmapped)].slice(0, 10));
