import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { channelFor } from "./policy.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** The @mastra/core version the package is developed and tested against. */
export function mastraPeerVersion() {
  const pkg = JSON.parse(readFileSync(path.join(root, "packages/mastra/package.json"), "utf8"));
  return pkg.devDependencies["@mastra/core"];
}

function resolveSource(source, name, version) {
  if (existsSync(source)) {
    const absolute = path.resolve(source);
    assert.ok(absolute.endsWith(".tgz"), `${name} source must be a .tgz tarball`);
    return absolute;
  }
  assert.equal(
    source,
    `${name}@${version}`,
    `${name} source must be a tarball or ${name}@${version}`,
  );
  return source;
}

export function smokeMastra(mastraSource, coreSource, version, { execFn = spawnSync } = {}) {
  channelFor(version);
  const mastra = resolveSource(mastraSource, "@agent-interaction-kit/mastra", version);
  const core = resolveSource(coreSource, "@agent-interaction-kit/core", version);
  const cwd = mkdtempSync(path.join(os.tmpdir(), "aik-mastra-smoke-"));
  const run = (cmd, args) =>
    execFn(cmd, args, {
      cwd,
      encoding: "utf8",
      timeout: 300000,
      shell: false,
      env: { ...process.env, NODE_PATH: "", NO_COLOR: "1", FORCE_COLOR: "0" },
    });
  try {
    writeFileSync(
      path.join(cwd, "package.json"),
      JSON.stringify({ name: "aik-mastra-smoke", private: true, type: "module" }),
    );
    const install = run("npm", [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--save-exact",
      core,
      mastra,
      `@mastra/core@${mastraPeerVersion()}`,
      "zod@^4",
    ]);
    assert.equal(install.status, 0, install.stderr);

    const installed = (name) =>
      JSON.parse(readFileSync(path.join(cwd, "node_modules", name, "package.json"), "utf8"));
    const mastraPkg = installed("@agent-interaction-kit/mastra");
    assert.equal(mastraPkg.version, version, "Installed mastra version mismatch");
    assert.equal(installed("@agent-interaction-kit/core").version, version);
    assert.equal(
      mastraPkg.dependencies["@agent-interaction-kit/core"],
      `^${version}`,
      "mastra must depend on the core version released with it",
    );

    const script = run(process.execPath, [
      "--input-type=module",
      "-e",
      `
      import { exportProviderManifest } from "@agent-interaction-kit/mastra";
      import { parseProviderManifest } from "@agent-interaction-kit/core/contracts";
      import { createTool } from "@mastra/core/tools";
      import { z } from "zod";
      const tools = {
        weather: createTool({
          id: "weather",
          description: "Get the weather",
          inputSchema: z.object({ city: z.string() }),
          outputSchema: z.object({ temperature: z.number() }),
          execute: async () => ({ temperature: 21 }),
        }),
        confirm: createTool({ id: "confirm", inputSchema: z.object({ title: z.string() }) }),
      };
      const manifest = await exportProviderManifest({
        tools,
        producer: { name: "smoke", version: "1.0.0", buildId: "smoke" },
        protocolProfile: "ag-ui@0.1",
        contextProfile: "default",
      });
      const parsed = parseProviderManifest(manifest);
      if (!parsed.ok) throw new Error(parsed.errors.join("\\n"));
      const sides = Object.fromEntries(manifest.tools.map((t) => [t.name, t.executionSide]));
      if (sides.weather !== "backend" || sides.confirm !== "frontend") {
        throw new Error("Unexpected execution sides: " + JSON.stringify(sides));
      }
      console.log(manifest.tools.length);
      `,
    ]);
    assert.equal(script.status, 0, script.stderr);
    assert.equal(script.stdout.trim(), "2");
    return { mastra: mastraSource, core: coreSource, version, exported: 2 };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mastraSource, coreSource, version] = process.argv.slice(2);
  assert.ok(
    mastraSource && coreSource && version,
    "Usage: smoke-mastra.mjs <mastra tarball|spec> <core tarball|spec> <version>",
  );
  console.log(JSON.stringify(smokeMastra(mastraSource, coreSource, version)));
}
