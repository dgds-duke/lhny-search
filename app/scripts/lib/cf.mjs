import { readFileSync, existsSync } from "node:fs";

// Loads Cloudflare credentials for the REST scripts, in priority order:
//   1. process.env (CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID)
//   2. a gitignored app/.cf.env file (KEY=VALUE per line)
//   3. account_id from wrangler.jsonc (token is never read from there)
// The API token is a secret — keep it in env or .cf.env, never commit it.
function parseEnvFile(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

function accountFromWrangler() {
  try {
    const raw = readFileSync("wrangler.jsonc", "utf8")
      .replace(/\/\/.*$/gm, "")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    return JSON.parse(raw).account_id;
  } catch {
    return undefined;
  }
}

export function loadCfCreds(instance = "lhny") {
  const fileEnv = parseEnvFile(".cf.env");
  const token = process.env.CLOUDFLARE_API_TOKEN || fileEnv.CLOUDFLARE_API_TOKEN;
  const account =
    process.env.CLOUDFLARE_ACCOUNT_ID || fileEnv.CLOUDFLARE_ACCOUNT_ID || accountFromWrangler();

  if (!token) {
    console.error(
      "Missing CLOUDFLARE_API_TOKEN. Set it in the environment or in a gitignored app/.cf.env file.\n" +
        "Create a token at https://dash.cloudflare.com/profile/api-tokens with AI Search: Edit + Run.",
    );
    process.exit(1);
  }
  if (!account) {
    console.error("Missing CLOUDFLARE_ACCOUNT_ID (env, .cf.env, or account_id in wrangler.jsonc).");
    process.exit(1);
  }
  const base = `https://api.cloudflare.com/client/v4/accounts/${account}/ai-search/instances/${instance}`;
  return { token, account, instance, base };
}
