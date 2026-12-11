import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const root = fileURLToPath(new URL("../../", import.meta.url));
const guidePath = path.join(root, "docs/guides/end-to-end.md");

// The guide is the test input. Every fenced block carries one marker in its info string:
//   file=<path>   written into the project (with `copilotkit`, into the CopilotKit project instead)
//   run           executed in the project, in order (`expect-exit=N`, `seed=<dest>:<repo path>`)
//   setup         executed in a checkout of this repository
//   merge=<file>  a JSON fragment merged into a project file
//   output        lines that must appear in the output of the previous `run` block
//   notest        not executed; the guide says why
function parseGuide(markdown) {
  const blocks = [];
  const pattern = /^```([^\n]*)\n([\s\S]*?)^```$/gm;
  for (const match of markdown.matchAll(pattern)) {
    const [lang = "", ...tokens] = match[1].trim().split(/\s+/);
    const attrs = {};
    for (const token of tokens) {
      const eq = token.indexOf("=");
      if (eq === -1) attrs[token] = true;
      else attrs[token.slice(0, eq)] = token.slice(eq + 1);
    }
    blocks.push({ lang, attrs, code: match[2], index: blocks.length });
  }
  return blocks;
}

const MARKERS = ["file", "run", "setup", "merge", "output", "notest"];

function sh(script, options) {
  const { GIT_SHA: _ignored, ...inherited } = process.env;
  return spawnSync("bash", ["-e", "-o", "pipefail", "-c", script], {
    encoding: "utf8",
    timeout: 300000,
    ...options,
    env: { ...inherited, NO_COLOR: "1", FORCE_COLOR: "0", ...options.env },
  });
}

function mergeJson(target, patch) {
  for (const [key, value] of Object.entries(patch)) {
    const mergeable =
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      typeof target[key] === "object";
    target[key] = mergeable ? mergeJson(target[key], value) : value;
  }
  return target;
}

function writeProjectFile(cwd, relative, content) {
  const file = path.join(cwd, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

describe("end-to-end guide (docs/guides/end-to-end.md)", () => {
  const blocks = parseGuide(readFileSync(guidePath, "utf8"));
  let packDir;
  let project;
  let copilotkitProject;
  let checkoutRoot;

  before(() => {
    project = mkdtempSync(path.join(os.tmpdir(), "toolseam-guide-project-"));
    packDir = path.join(project, "vendor", "toolseam");
    copilotkitProject = mkdtempSync(path.join(os.tmpdir(), "toolseam-guide-copilotkit-"));
    writeFileSync(
      path.join(project, "package.json"),
      JSON.stringify({ name: "toolseam-guide-demo", private: true, type: "module" }),
    );
  });

  after(() => {
    for (const dir of [project, copilotkitProject, checkoutRoot]) {
      if (process.env.TOOLSEAM_GUIDE_KEEP === "1") console.log(`kept ${dir}`);
      else if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  test("every code block declares how it is verified", () => {
    assert.ok(blocks.length > 0, "the guide has no code blocks");
    const unmarked = blocks.filter((block) => !MARKERS.some((marker) => marker in block.attrs));
    assert.deepEqual(
      unmarked.map((block) => `#${block.index} (${block.lang})`),
      [],
      "blocks without file/run/setup/merge/output/notest",
    );
  });

  test("every output block follows a run block", () => {
    for (const block of blocks.filter((item) => "output" in item.attrs)) {
      const previous = blocks[block.index - 1];
      assert.ok(
        previous && "run" in previous.attrs,
        `output block #${block.index} has no run block before it`,
      );
    }
  });

  test("the commands and code in the guide run in a clean project", () => {
    const context = { cwd: project, env: { TOOLSEAM_REPO: root, TOOLSEAM_PACK_DIR: packDir } };
    let previousOutput = "";

    for (const block of blocks) {
      const where = `block #${block.index} (${block.lang})`;
      const { attrs } = block;

      if ("copilotkit" in attrs) continue;
      if ("file" in attrs) {
        writeProjectFile(project, attrs.file, block.code);
      } else if ("merge" in attrs) {
        const file = path.join(project, attrs.merge);
        const merged = mergeJson(JSON.parse(readFileSync(file, "utf8")), JSON.parse(block.code));
        writeFileSync(file, `${JSON.stringify(merged, null, 2)}\n`);
      } else if ("setup" in attrs) {
        const result = sh(block.code, { cwd: root, env: context.env });
        assert.equal(result.status, 0, `${where} failed:\n${result.stdout}\n${result.stderr}`);
      } else if ("run" in attrs) {
        if (attrs.seed) {
          const [destination, source] = attrs.seed.split(":");
          copyFileSync(path.join(root, source), path.join(project, destination));
        }
        const expected = Number(attrs["expect-exit"] ?? 0);
        const result = sh(block.code, { cwd: project, env: context.env });
        previousOutput = `${result.stdout}\n${result.stderr}`;
        assert.equal(
          result.status,
          expected,
          `${where} exit ${result.status}, expected ${expected}:\n${previousOutput}`,
        );
      } else if ("output" in attrs) {
        for (const line of block.code
          .split("\n")
          .map((item) => item.trim())
          .filter(Boolean)) {
          assert.ok(
            previousOutput.includes(line),
            `${where}: expected output line not found: ${line}\n--- actual ---\n${previousOutput}`,
          );
        }
      }
    }

    for (const generated of [
      "toolseam.provider.json",
      "toolseam.provider.maf.json",
      "toolseam.consumer.json",
      "toolseam.wire.json",
    ]) {
      assert.ok(existsSync(path.join(project, generated)), `${generated} was not generated`);
    }
  });

  test("the CI workflow only runs npm ci and scripts defined in the guide", () => {
    const workflow = blocks.find((block) => block.attrs.file === ".github/workflows/contracts.yml");
    assert.ok(workflow, "the guide has no workflow block");
    const parsed = YAML.parse(workflow.code);
    const scripts = JSON.parse(readFileSync(path.join(project, "package.json"), "utf8")).scripts;
    const commands = parsed.jobs.contracts.steps.map((step) => step.run).filter(Boolean);
    assert.ok(commands.length > 0);
    for (const command of commands) {
      const script = command.match(/^npm run (\S+)$/)?.[1];
      assert.ok(
        command === "npm ci" || (script && script in scripts),
        `unexpected CI command: ${command}`,
      );
    }
  });

  test("a fresh checkout of the project passes with npm ci and test:contracts", () => {
    // CI starts from the committed files only: no node_modules and nothing outside the project.
    // The copy sits two levels deeper than the project, so a path outside it cannot resolve by chance.
    checkoutRoot = mkdtempSync(path.join(os.tmpdir(), "toolseam-guide-checkout-"));
    const checkout = path.join(checkoutRoot, "ci", "project");
    cpSync(project, checkout, {
      recursive: true,
      filter: (source) => path.basename(source) !== "node_modules",
    });
    // An empty npm cache, like a new CI runner: a cached tarball would hide a missing file.
    const install = sh("npm ci --no-audit --no-fund", {
      cwd: checkout,
      env: { npm_config_cache: path.join(checkoutRoot, "npm-cache") },
    });
    assert.equal(install.status, 0, `npm ci failed:\n${install.stdout}\n${install.stderr}`);
    const check = sh("npm run test:contracts", { cwd: checkout, env: {} });
    assert.equal(check.status, 0, `test:contracts failed:\n${check.stdout}\n${check.stderr}`);
  });

  test(
    "the CopilotKit snippet type-checks against @copilotkit/react-core",
    { skip: process.env.TOOLSEAM_GUIDE_SKIP_COPILOTKIT === "1" },
    () => {
      const packages = [
        "@copilotkit/react-core@1.90.2",
        "react@19",
        "react-dom@19",
        "@types/react@19",
        "zod@^4",
        "typescript",
        "@types/node@^22",
      ];
      const tarball = path.join(packDir, "toolseam-core-*.tgz");
      writeFileSync(
        path.join(copilotkitProject, "package.json"),
        JSON.stringify({ name: "toolseam-guide-copilotkit", private: true, type: "module" }),
      );
      const install = sh(
        `npm install --save-dev --ignore-scripts --no-audit --no-fund ${tarball} ${packages.join(" ")}`,
        { cwd: copilotkitProject, env: {} },
      );
      assert.equal(install.status, 0, install.stderr);

      for (const block of blocks.filter((item) => item.attrs.file && "copilotkit" in item.attrs)) {
        writeProjectFile(copilotkitProject, block.attrs.file, block.code);
      }
      const frontend = blocks.find((item) => item.attrs.file === "src/frontend-tools.ts");
      assert.ok(frontend);
      writeProjectFile(copilotkitProject, frontend.attrs.file, frontend.code);
      const tsconfig = JSON.parse(blocks.find((item) => item.attrs.file === "tsconfig.json").code);
      tsconfig.compilerOptions.jsx = "react-jsx";
      writeProjectFile(copilotkitProject, "tsconfig.json", JSON.stringify(tsconfig));

      const result = sh("npx --no-install tsc --noEmit", { cwd: copilotkitProject, env: {} });
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    },
  );
});
