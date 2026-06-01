import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import {
  extractTitle,
  extractMainText,
  relpathToKey,
  relpathToUrl,
  relpathToTopic,
} from "./lib/extract.mjs";

const PAGES_ROOT = "../pages/www.lawhelpny.org"; // relative to app/
const ISSUES_DIR = join(PAGES_ROOT, "issues");
const OUT_DIR = "clean";
const MANIFEST = "manifest.json";

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (name.endsWith(".html")) out.push(full);
  }
  return out;
}

const files = walk(ISSUES_DIR).sort();
const manifest = {};
let written = 0;
let skipped = 0;

for (const file of files) {
  const relpath = relative(PAGES_ROOT, file).split(sep).join("/"); // posix, e.g. issues/housing/eviction.html
  const html = readFileSync(file, "utf8");
  const title = extractTitle(html);
  const body = extractMainText(html);
  if (!body) {
    skipped++;
    console.warn("skip (empty content):", relpath);
    continue;
  }
  const key = relpathToKey(relpath);
  const outPath = join(OUT_DIR, key);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `# ${title}\n\n${body}\n`);
  manifest[key] = { url: relpathToUrl(relpath), title, topic: relpathToTopic(relpath) };
  written++;
}

writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + "\n");
console.log(`wrote ${written} files, skipped ${skipped}, manifest ${Object.keys(manifest).length} entries`);
