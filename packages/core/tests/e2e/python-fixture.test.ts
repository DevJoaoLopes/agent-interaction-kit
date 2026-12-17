import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCheck } from "../../src/cli/commands/check.js";
import { runManifest } from "../../src/cli/commands/manifest.js";
import { parseProviderManifest } from "../../src/contracts/parser.js";

const pythonFixturesDir = path.resolve("../../examples/python/fixtures");
const producer = {
  producerName: "python-agent",
  producerVersion: "1.0.0",
  buildId: "fixture",
};

describe("Python tools-json exporter (examples/python)", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "toolseam-py-"));
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("converts examples/python/fixtures/tools.json into expected.provider.json via CLI", async () => {
    const providerPath = path.join(dir, "toolseam.provider.json");
    const exitCode = await runManifest({
      from: "tools-json",
      input: path.join(pythonFixturesDir, "tools.json"),
      output: providerPath,
      ...producer,
    });

    expect(exitCode).toBe(0);
    const generated = JSON.parse(fs.readFileSync(providerPath, "utf-8"));
    const expected = JSON.parse(
      fs.readFileSync(path.join(pythonFixturesDir, "expected.provider.json"), "utf-8"),
    );

    expect(generated).toEqual(expected);
    expect(generated.$schema).toBe(
      "https://github.com/DevJoaoLopes/toolseam/raw/main/packages/core/schemas/provider.schema.json",
    );
    expect(parseProviderManifest(generated).ok).toBe(true);
  });

  it("checks the generated Python provider manifest against compatible and incompatible consumers", async () => {
    const providerPath = path.join(dir, "toolseam.provider.json");
    expect(
      await runManifest({
        from: "tools-json",
        input: path.join(pythonFixturesDir, "tools.json"),
        output: providerPath,
        ...producer,
      }),
    ).toBe(0);

    const compatibleConsumer = path.join(dir, "consumer-ok.json");
    fs.writeFileSync(
      compatibleConsumer,
      JSON.stringify({
        schemaVersion: "1.0.0",
        consumer: { name: "web", version: "1.0.0", buildId: "c1" },
        protocolProfile: "ag-ui@0.1",
        contextProfile: "default",
        requires: [
          {
            toolName: "getWeather",
            executionSide: "backend",
            expectedParameters: {
              type: "object",
              properties: { city: { type: "string" } },
              required: ["city"],
            },
            expectedReturns: {
              format: "json",
              schema: {
                type: "object",
                properties: { temperature: { type: "number" } },
                required: ["temperature"],
              },
            },
          },
        ],
      }),
    );

    expect(
      await runCheck({
        provider: providerPath,
        consumer: compatibleConsumer,
        format: "json",
        output: path.join(dir, "report-ok.json"),
        strict: true,
      }),
    ).toBe(0);

    const incompatibleConsumer = path.join(dir, "consumer-bad.json");
    fs.writeFileSync(
      incompatibleConsumer,
      JSON.stringify({
        schemaVersion: "1.0.0",
        consumer: { name: "web", version: "1.0.0", buildId: "c1" },
        protocolProfile: "ag-ui@0.1",
        contextProfile: "default",
        requires: [
          {
            toolName: "getWeather",
            executionSide: "backend",
            expectedParameters: {
              type: "object",
              properties: { city: { type: "integer" } },
              required: ["city"],
            },
          },
        ],
      }),
    );

    expect(
      await runCheck({
        provider: providerPath,
        consumer: incompatibleConsumer,
        format: "json",
        output: path.join(dir, "report-bad.json"),
        strict: true,
      }),
    ).toBe(1);
  });

  it("keeps mcp out of toolseam manifest --from sources", async () => {
    const exitCode = await runManifest({
      from: "mcp",
      input: path.join(pythonFixturesDir, "tools.json"),
      ...producer,
    });
    expect(exitCode).toBe(2);
  });
});
