import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { runCheck } from "../../src/cli/commands/check.js";
import { runManifest } from "../../src/cli/commands/manifest.js";

const corpus = fileURLToPath(new URL("../../fixtures/conformance/", import.meta.url));

describe("provider adapter conformance corpus", () => {
  it.each([
    { name: "round-trip", exit: 0, status: "pass", diagnostics: [] },
    { name: "consumer-pass", exit: 0, status: "pass", diagnostics: [] },
    {
      name: "consumer-incompatible",
      exit: 1,
      status: "fail",
      diagnostics: [
        {
          code: "SEAM-RESULT-003",
          toolName: "confirmBooking",
          path: "/returns/schema/properties/confirmed/type",
        },
      ],
    },
    {
      name: "consumer-inconclusive",
      exit: 2,
      status: "unknown",
      diagnostics: [
        {
          code: "SEAM-SCHEMA-001",
          toolName: "confirmBooking",
          path: "/returns/schema/properties/confirmed/$ref",
        },
      ],
    },
  ])("checks $name with --strict (exit $exit)", async ({ name, exit, status, diagnostics }) => {
    const dir = mkdtempSync(join(tmpdir(), "toolseam-conformance-"));
    try {
      const output = join(dir, "report.json");
      const code = await runCheck({
        provider: join(corpus, name, "expected.provider.json"),
        consumer: join(corpus, name, "consumer.json"),
        strict: true,
        format: "json",
        output,
      });
      expect(code).toBe(exit);
      const report = JSON.parse(readFileSync(output, "utf8"));
      expect(report.status).toBe(status);
      expect(report.diagnostics).toHaveLength(diagnostics.length);
      expect(report.diagnostics).toEqual(diagnostics.map((d) => expect.objectContaining(d)));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ["tools.json", /Duplicate tool name "confirmBooking"/],
    ["invalid-parameters.tools.json", /badArguments.*parameters/],
    ["missing-name.tools.json", /tools\[1\].*"name"/],
  ])("rejects %s without writing a partial manifest", async (file, diagnostic) => {
    const dir = mkdtempSync(join(tmpdir(), "toolseam-conformance-"));
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const output = join(dir, "provider.json");
      const code = await runManifest({
        from: "tools-json",
        input: join(corpus, "invalid-declaration", file),
        output,
        producerName: "corpus",
        producerVersion: "1.0.0",
        buildId: "corpus",
      });
      expect(code).toBe(2);
      expect(stderr).toHaveBeenCalledWith(expect.stringMatching(diagnostic));
      expect(existsSync(output)).toBe(false);
    } finally {
      stderr.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
