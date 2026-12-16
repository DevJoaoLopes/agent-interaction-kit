import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const pkgRoot = path.resolve(import.meta.dirname, "../..");
const bin = path.join(pkgRoot, "dist/bin/toolseam.js");
const missingTools = 3000;

function provider(contextProfile = "default"): object {
  return {
    schemaVersion: "1.0.0",
    producer: { name: "backend", version: "1.0.0", buildId: "b1" },
    protocolProfile: "ag-ui@0.1",
    contextProfile,
    tools: [
      {
        name: "ping",
        executionSide: "backend",
        parameters: { type: "object", properties: {} },
        returns: { format: "json" },
      },
    ],
  };
}

function consumer(requires: object[], contextProfile = "default"): object {
  return {
    schemaVersion: "1.0.0",
    consumer: { name: "frontend", version: "1.0.0", buildId: "c1" },
    protocolProfile: "ag-ui@0.1",
    contextProfile,
    requires,
  };
}

function collect(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  return new Promise((resolve, reject) => {
    stream.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
  });
}

function run(args: string[]) {
  return spawnSync(process.execPath, [bin, ...args], { encoding: "utf-8" });
}

describe("toolseam check (built binary)", () => {
  let dir: string;
  let providerPath: string;
  let consumerPath: string;
  let bigConsumerPath: string;

  beforeAll(() => {
    execFileSync("pnpm", ["exec", "tsup"], { cwd: pkgRoot, stdio: "pipe" });
    expect(fs.existsSync(bin)).toBe(true);

    dir = fs.mkdtempSync(path.join(os.tmpdir(), "toolseam-check-stdout-"));
    providerPath = path.join(dir, "provider.json");
    consumerPath = path.join(dir, "consumer.json");
    bigConsumerPath = path.join(dir, "consumer-big.json");
    fs.writeFileSync(providerPath, JSON.stringify(provider()));
    fs.writeFileSync(
      consumerPath,
      JSON.stringify(consumer([{ toolName: "ping", executionSide: "backend" }])),
    );
    const requires = Array.from({ length: missingTools }, (_, index) => ({
      toolName: `missing_tool_${index}`,
      executionSide: "backend",
    }));
    fs.writeFileSync(bigConsumerPath, JSON.stringify(consumer(requires)));
  }, 60_000);

  afterAll(() => {
    if (dir !== undefined) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("emits the complete JSON report when stdout is piped to a delayed reader", async () => {
    const reader = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "await new Promise((resolve) => setTimeout(resolve, 2000)); const chunks = []; for await (const chunk of process.stdin) chunks.push(chunk); process.stdout.write(Buffer.concat(chunks));",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    const child = spawn(
      process.execPath,
      [bin, "check", "-p", providerPath, "-c", bigConsumerPath, "-f", "json"],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    child.stdout?.pipe(reader.stdin);

    const stdout = collect(reader.stdout ?? process.stdin);
    const childCode = new Promise<number | null>((resolve) => child.once("close", resolve));
    const output = await stdout;

    expect(await childCode).toBe(1);
    expect(output.length).toBeGreaterThan(65_536);
    const report = JSON.parse(output.toString("utf-8")) as { diagnostics: unknown[] };
    expect(report.diagnostics).toHaveLength(missingTools);
  }, 20_000);

  it("exits 2 when a required option is missing", () => {
    const result = run(["check", "-p", providerPath]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("required option");
  });

  it("exits 2 for an unknown command", () => {
    const result = run(["bogus"]);
    expect(result.status).toBe(2);
  });

  it("exits 0 for --help and --version", () => {
    expect(run(["--help"]).status).toBe(0);
    expect(run(["--version"]).status).toBe(0);
  });

  it("exits 2 with [SEAM-ERROR] and no stack trace when a manifest cannot be read", () => {
    const result = run(["check", "-p", dir, "-c", consumerPath]);
    expect(result.status).toBe(2);
    expect(result.stderr.startsWith("[SEAM-ERROR]")).toBe(true);
    expect(result.stderr).not.toContain("node:fs");
    expect(result.stderr).not.toMatch(/\n\s+at /);
  });

  it("exits 2 with [SEAM-ERROR] when the report cannot be written", () => {
    const blocker = path.join(dir, "not-a-directory");
    fs.writeFileSync(blocker, "x");
    const result = run([
      "check",
      "-p",
      providerPath,
      "-c",
      consumerPath,
      "-o",
      path.join(blocker, "report.json"),
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr.startsWith("[SEAM-ERROR]")).toBe(true);
    expect(result.stderr).not.toMatch(/\n\s+at /);
  });

  it("exits 2 for an unsupported --format", () => {
    const result = run(["check", "-p", providerPath, "-c", consumerPath, "-f", "xml"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("xml");
    expect(result.stdout).toBe("");
  });

  it("evaluates under the manifests' context profile when --context is omitted", () => {
    const productionProvider = path.join(dir, "provider-production.json");
    const productionConsumer = path.join(dir, "consumer-production.json");
    fs.writeFileSync(productionProvider, JSON.stringify(provider("production")));
    fs.writeFileSync(
      productionConsumer,
      JSON.stringify(consumer([{ toolName: "ping", executionSide: "backend" }], "production")),
    );
    const omitted = run([
      "check",
      "-p",
      productionProvider,
      "-c",
      productionConsumer,
      "-f",
      "json",
    ]);
    expect(omitted.status).toBe(0);
    expect(JSON.parse(omitted.stdout).contextProfile).toBe("production");

    const mismatch = run([
      "check",
      "-p",
      productionProvider,
      "-c",
      productionConsumer,
      "-f",
      "json",
      "--context",
      "staging",
    ]);
    expect(mismatch.status).toBe(1);
    expect(JSON.parse(mismatch.stdout).diagnostics[0].code).toBe("SEAM-CONTEXT-001");
  });
});
