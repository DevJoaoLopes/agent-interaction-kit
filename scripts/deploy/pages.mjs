import { existsSync, lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";

const FORBIDDEN_ENTRIES = new Set([
  "_worker.js",
  "_routes.json",
  "functions",
  "_headers",
  "_redirects",
  "wrangler.toml",
  "wrangler.json",
  "wrangler.jsonc",
]);

function checkStaticAssets(directory) {
  for (const name of readdirSync(directory)) {
    // Wrangler can bundle or apply these as Pages runtime/config entries rather than static assets.
    if (FORBIDDEN_ENTRIES.has(name.toLowerCase())) {
      throw new Error(`Unsupported Pages runtime entry: ${name}`);
    }
    const path = join(directory, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      checkStaticAssets(path);
    } else if (!stat.isFile()) {
      throw new Error(`Not a regular static asset: ${name}`);
    }
  }
}

function assertStaticDirectory(target) {
  const indexPath = join(target, "index.html");
  if (!existsSync(target) || !existsSync(indexPath)) {
    throw new Error("Pages assets must be a static output directory with index.html");
  }
  let dirStat;
  let indexStat;
  try {
    dirStat = lstatSync(target);
    indexStat = lstatSync(indexPath);
  } catch {
    throw new Error("Pages assets must be a static output directory with index.html");
  }
  if (!dirStat.isDirectory() || !indexStat.isFile()) {
    throw new Error("Pages assets must be a static output directory with index.html");
  }
}

async function checkProject(projectName, requiredSite) {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
  if (!/^[0-9a-f]{32}$/i.test(account ?? "") || !token) {
    throw new Error("Pages deployment requires an account ID and API token");
  }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(projectName)) {
    throw new Error("Invalid Pages project name");
  }
  let expectedHost = "";
  if (requiredSite !== undefined) {
    let parsedSite;
    try {
      parsedSite = new URL(requiredSite);
    } catch {
      throw new Error("Invalid --require-site URL");
    }
    if (parsedSite.protocol !== "https:") {
      throw new Error("--require-site must use an https origin");
    }
    expectedHost = parsedSite.hostname.toLowerCase();
  }
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/${projectName}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    },
  );
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success || !data?.result) {
    throw new Error(`Could not verify Pages project ${projectName} (HTTP ${response.status})`);
  }
  const source = data.result.source;
  if (source && (typeof source !== "object" || Object.keys(source).length > 0)) {
    throw new Error(`Pages project ${projectName} must use Direct Upload without Git integration`);
  }
  if (data.result.production_branch !== "main") {
    throw new Error(`Pages project ${projectName} must use main as its production branch`);
  }
  if (expectedHost) {
    const domains = Array.isArray(data.result.domains) ? data.result.domains : [];
    const attached = domains.some((domain) => String(domain).toLowerCase() === expectedHost);
    if (!attached) {
      throw new Error(`SITE_URL hostname is not attached to Pages project ${projectName}`);
    }
  }
}

const args = process.argv.slice(2);
const [mode, target] = args;
if (mode === "assets" && target && args.length === 2) {
  assertStaticDirectory(target);
  checkStaticAssets(target);
} else if (mode === "project" && target) {
  if (args.length === 2) {
    await checkProject(target);
  } else if (args.length === 4 && args[2] === "--require-site" && args[3]) {
    await checkProject(target, args[3]);
  } else {
    throw new Error(
      "Usage: node scripts/deploy/pages.mjs assets <directory> | project <name> [--require-site <url>]",
    );
  }
} else {
  throw new Error(
    "Usage: node scripts/deploy/pages.mjs assets <directory> | project <name> [--require-site <url>]",
  );
}
