import { readFileSync, readdirSync, statSync, appendFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { loadCfCreds } from "./lib/cf.mjs";

// Uploads the cleaned corpus to AI Search via the REST Items API.
// Documented path: POST {base}/items  (multipart/form-data, Bearer token).
// The item key is taken from the multipart filename, which we set to the path
// relative to clean/ (e.g. "issues/housing/eviction.md") so it matches the
// manifest keys used for result enrichment.
const CLEAN_DIR = "clean";
const CONCURRENCY = 4;
const ERROR_LOG = "ingest-rest-errors.log";

const { base, token } = loadCfCreds();

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (name.endsWith(".md")) out.push(full);
  }
  return out;
}

const keyFor = (file) => relative(CLEAN_DIR, file).split(sep).join("/");

async function uploadOne(file) {
  const key = keyFor(file);
  const content = readFileSync(file, "utf8");
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const form = new FormData();
      form.append("file", new Blob([content], { type: "text/markdown" }), key);
      const res = await fetch(`${base}/items`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`${res.status} ${text}`);
      let returnedKey = key;
      try {
        returnedKey = JSON.parse(text)?.result?.key ?? key;
      } catch {
        /* non-JSON body; keep local key */
      }
      return { key, returnedKey, ok: true };
    } catch (e) {
      if (attempt === 3) {
        appendFileSync(ERROR_LOG, `${key}\t${e.message}\n`);
        return { key, ok: false, err: e.message };
      }
    }
  }
}

const files = walk(CLEAN_DIR);
console.log(`uploading ${files.length} files to ${base}/items ...`);
let ok = 0;
let fail = 0;
let sampleKey = null;
for (let i = 0; i < files.length; i += CONCURRENCY) {
  const batch = files.slice(i, i + CONCURRENCY);
  const results = await Promise.all(batch.map(uploadOne));
  for (const r of results) {
    if (r.ok) {
      ok++;
      if (!sampleKey) sampleKey = r.returnedKey;
    } else {
      fail++;
    }
  }
  process.stdout.write(`\r${ok + fail}/${files.length} (ok=${ok} fail=${fail})`);
}
console.log(`\ndone: ok=${ok} fail=${fail}${fail ? ` (see ${ERROR_LOG})` : ""}`);
if (sampleKey) console.log(`sample returned key: "${sampleKey}" (expected a path like issues/...md)`);
