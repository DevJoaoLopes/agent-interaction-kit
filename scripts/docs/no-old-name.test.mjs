import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import test from "node:test";

const root = new URL("../../", import.meta.url);
// Assemble the legacy name so this file also passes the scan.
const legacyName = ["agent", "interaction", "kit"].join("-");

test("tracked file contents do not use the legacy project name", () => {
  const { error, status, stdout, stderr } = spawnSync(
    "git",
    ["grep", "-nF", "-e", legacyName, "--"],
    { cwd: root, encoding: "utf8" },
  );

  assert.ifError(error);
  assert.equal(status, 1, stdout || stderr || "git grep must exit with no matches");
  assert.equal(stdout, "");
});

test("tracked file paths do not use the legacy project name", () => {
  const paths = execFileSync("git", ["ls-files", "--", `*${legacyName}*`], {
    cwd: root,
    encoding: "utf8",
  });

  assert.equal(paths, "", `Rename the following tracked paths:\n${paths}`);
});
