import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const root = fileURLToPath(new URL("../../", import.meta.url));
const readJson = (file) => JSON.parse(readFileSync(path.join(root, file), "utf8"));
const readWorkflow = (name) =>
  YAML.parse(readFileSync(path.join(root, ".github/workflows", name), "utf8"));
const runs = (job) => job.steps.map((step) => step.run ?? "").join("\n");

test("ci.yml covers the mastra package and the .NET exporter and requires both", () => {
  const ci = readWorkflow("ci.yml");
  const mastra = ci.jobs.mastra;
  assert.ok(mastra, "ci.yml must define a mastra job");
  const mastraScript = runs(mastra);
  assert.match(mastraScript, /pnpm --filter @agent-interaction-kit\/mastra typecheck/);
  assert.match(mastraScript, /pnpm build:mastra/);
  assert.match(mastraScript, /node scripts\/release\/pack-inspect\.mjs packages\/mastra/);
  assert.match(mastraScript, /node scripts\/release\/smoke-mastra\.mjs/);

  const dotnet = ci.jobs.dotnet;
  assert.ok(dotnet, "ci.yml must define a dotnet job");
  assert.ok(dotnet.steps.some((step) => String(step.uses).startsWith("actions/setup-dotnet@")));
  const dotnetScript = runs(dotnet);
  assert.match(dotnetScript, /dotnet test AikToolsExport\.Tests/);
  assert.match(dotnetScript, /dotnet run --project AikToolsExport -- fixtures\/tools\.json/);
  assert.match(dotnetScript, /git diff --exit-code -- fixtures\/tools\.json/);

  const required = ci.jobs.required;
  assert.ok(required.needs.includes("mastra"));
  assert.ok(required.needs.includes("dotnet"));
  assert.match(runs(required), /needs\.mastra\.result|\$MASTRA/);
  assert.match(runs(required), /\$DOTNET/);
});

test("release.yml skips release-please until RELEASE_APP_ID is configured", () => {
  const release = readWorkflow("release.yml").jobs.release;
  assert.match(release.if, /github\.event_name == 'push'/);
  assert.match(release.if, /vars\.RELEASE_APP_ID != ''/);
});

test("release.yml publish job does not restore a pnpm cache", () => {
  const publish = readWorkflow("release.yml").jobs.publish;
  assert.ok(publish.permissions["id-token"] === "write");
  for (const step of publish.steps) {
    assert.equal(step.with?.cache, undefined, `step "${step.name ?? step.uses}" uses a cache`);
  }
});

test("docs-health.yml runs only when SITE_URL is configured", () => {
  const health = readWorkflow("docs-health.yml").jobs.health;
  assert.match(health.if, /vars\.SITE_URL != ''/);
});
