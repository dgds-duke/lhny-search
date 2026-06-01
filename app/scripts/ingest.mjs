import { readFileSync, readdirSync, statSync, appendFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ENDPOINT = process.env.INGEST_URL ?? "http://localhost:8787/admin/ingest";
const CLEAN_DIR = "clean";
const CONCURRENCY = 5;
const ERROR_LOG = "ingest-errors.log";

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (name.endsWith(".md")) out.push(full);
  }
  return out;
}

const keyFor = (file) => relative(CLEAN_DIR, file).split(sep).join("/"); // issues/housing/eviction.md

async function uploadOne(file) {
  const key = keyFor(file);
  const content = readFileSync(file, "utf8");
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key, content }),
      });
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
      return { key, ok: true };
    } catch (e) {
      if (attempt === 2) {
        appendFileSync(ERROR_LOG, `${key}\t${e.message}\n`);
        return { key, ok: false };
      }
    }
  }
}

const files = walk(CLEAN_DIR);
console.log(`uploading ${files.length} files to ${ENDPOINT} ...`);
let ok = 0;
let fail = 0;
for (let i = 0; i < files.length; i += CONCURRENCY) {
  const batch = files.slice(i, i + CONCURRENCY);
  const results = await Promise.all(batch.map(uploadOne));
  for (const r of results) r.ok ? ok++ : fail++;
  process.stdout.write(`\r${ok + fail}/${files.length} (ok=${ok} fail=${fail})`);
}
console.log(`\ndone: ok=${ok} fail=${fail}${fail ? ` (see ${ERROR_LOG})` : ""}`);
