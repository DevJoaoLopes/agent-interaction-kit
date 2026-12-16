import { describe, expect, it } from "vitest";
import type {
  ConsumerExpectations,
  ExecutionSide,
  ProviderManifest,
} from "../../src/contracts/types.js";
import { evaluateCompatibility } from "../../src/core/compatibility.js";

// Argument values flow from the provider schema to the consumer schema on both
// execution sides (#50), so every value the provider allows must be accepted
// by the consumer.
function pair(
  executionSide: ExecutionSide,
  providerStatus: Record<string, unknown>,
  consumerStatus: Record<string, unknown>,
): { provider: ProviderManifest; consumer: ConsumerExpectations } {
  return {
    provider: {
      schemaVersion: "1.0.0",
      producer: { name: "backend", version: "1.0.0", buildId: "b1" },
      protocolProfile: "ag-ui@0.1",
      contextProfile: "default",
      tools: [
        {
          name: "setStatus",
          executionSide,
          parameters: {
            type: "object",
            properties: { status: providerStatus },
            required: ["status"],
          },
          returns: { format: "json" },
        },
      ],
    },
    consumer: {
      schemaVersion: "1.0.0",
      consumer: { name: "frontend", version: "1.0.0", buildId: "c1" },
      protocolProfile: "ag-ui@0.1",
      contextProfile: "default",
      requires: [
        {
          toolName: "setStatus",
          executionSide,
          expectedParameters: {
            type: "object",
            properties: { status: consumerStatus },
            required: ["status"],
          },
        },
      ],
    },
  };
}

describe.each(["backend", "frontend"] as const)("argument enums (%s tool)", (side) => {
  it("fails with SEAM-INPUT-002 when the provider can send a value the consumer does not accept", () => {
    const { provider, consumer } = pair(
      side,
      { type: "string", enum: ["a", "b", "c"] },
      { type: "string", enum: ["a", "b"] },
    );
    const report = evaluateCompatibility(provider, consumer);
    expect(report.status).toBe("fail");
    const diag = report.diagnostics.find((d) => d.code === "SEAM-INPUT-002");
    expect(diag?.severity).toBe("error");
    expect(diag?.path).toBe("/parameters/properties/status/enum");
    expect(diag?.message).toContain('"c"');
    expect(diag?.message).not.toContain('"a"');
  });

  it("passes when the provider sends a subset of the consumer enum", () => {
    const { provider, consumer } = pair(
      side,
      { type: "string", enum: ["a"] },
      { type: "string", enum: ["a", "b"] },
    );
    const report = evaluateCompatibility(provider, consumer);
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
  });

  it("passes when the consumer has no enum restriction", () => {
    const { provider, consumer } = pair(side, { type: "string", enum: ["a"] }, { type: "string" });
    const report = evaluateCompatibility(provider, consumer);
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
  });

  it("fails with SEAM-INPUT-002 when the provider is unrestricted and the consumer has an enum", () => {
    const { provider, consumer } = pair(
      side,
      { type: "string" },
      { type: "string", enum: ["a", "b"] },
    );
    const report = evaluateCompatibility(provider, consumer);
    expect(report.status).toBe("fail");
    const diag = report.diagnostics.find((d) => d.code === "SEAM-INPUT-002");
    expect(diag?.message).toContain("does not restrict");
  });

  it("treats a provider const as a single allowed value", () => {
    const accepted = pair(side, { type: "string", const: "a" }, { type: "string", enum: ["a"] });
    expect(evaluateCompatibility(accepted.provider, accepted.consumer).status).toBe("pass");

    const rejected = pair(side, { type: "string", const: "z" }, { type: "string", enum: ["a"] });
    const report = evaluateCompatibility(rejected.provider, rejected.consumer);
    expect(report.status).toBe("fail");
    expect(report.diagnostics.find((d) => d.code === "SEAM-INPUT-002")?.message).toContain('"z"');
  });
});

describe.each(["backend", "frontend"] as const)("argument enum values (%s tool)", (side) => {
  it("compares structured enum members by value, not by reference", () => {
    const status = { enum: [{ code: 1, tags: ["a"] }] };
    const { provider, consumer } = pair(side, structuredClone(status), structuredClone(status));
    const report = evaluateCompatibility(provider, consumer);
    expect(report.diagnostics.filter((d) => d.code === "SEAM-INPUT-002")).toEqual([]);
    expect(report.status).toBe("pass");
  });

  it("still fails when a structured enum member differs", () => {
    const { provider, consumer } = pair(
      side,
      { enum: [{ code: 1 }, { code: 2 }] },
      { enum: [{ code: 1 }] },
    );
    const report = evaluateCompatibility(provider, consumer);
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map((d) => [d.code, d.actual])).toEqual([
      ["SEAM-INPUT-002", [{ code: 1 }, { code: 2 }]],
    ]);
  });

  it("uses the provider const when the provider declares both enum and const", () => {
    const { provider, consumer } = pair(
      side,
      { type: "string", enum: ["a", "b"], const: "a" },
      { type: "string", enum: ["a"] },
    );
    const report = evaluateCompatibility(provider, consumer);
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
  });

  it("fails when the provider const with an enum is not in the consumer's enum", () => {
    const { provider, consumer } = pair(
      side,
      { type: "string", enum: ["a", "b"], const: "b" },
      { type: "string", enum: ["a"] },
    );
    const report = evaluateCompatibility(provider, consumer);
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map((d) => [d.code, d.actual])).toEqual([["SEAM-INPUT-002", ["b"]]]);
  });
});
