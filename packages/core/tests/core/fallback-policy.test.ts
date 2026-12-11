import { describe, expect, it } from "vitest";
import type {
  ConsumerExpectations,
  ConsumerRequirement,
  ProviderManifest,
} from "../../src/contracts/types.js";
import { evaluateCompatibility } from "../../src/core/compatibility.js";

const provider: ProviderManifest = {
  schemaVersion: "1.0.0",
  producer: { name: "backend", version: "1.0.0", buildId: "b1" },
  protocolProfile: "ag-ui@0.1",
  contextProfile: "default",
  tools: [
    {
      name: "ping",
      executionSide: "backend",
      parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      returns: { format: "json" },
    },
  ],
};

function consumer(requirement: ConsumerRequirement): ConsumerExpectations {
  return {
    schemaVersion: "1.0.0",
    consumer: { name: "frontend", version: "1.0.0", buildId: "c1" },
    protocolProfile: "ag-ui@0.1",
    contextProfile: "default",
    requires: [requirement],
  };
}

describe("consumer fallbackPolicy", () => {
  it.each([undefined, "fail-fast"] as const)(
    "fails with SEAM-TOOL-001 for a missing tool when fallbackPolicy is %s",
    (fallbackPolicy) => {
      const requirement: ConsumerRequirement = { toolName: "missing", executionSide: "backend" };
      if (fallbackPolicy) requirement.fallbackPolicy = fallbackPolicy;
      const report = evaluateCompatibility(provider, consumer(requirement));
      expect(report.status).toBe("fail");
      expect(report.diagnostics.map((d) => d.code)).toEqual(["SEAM-TOOL-001"]);
    },
  );

  it("passes without diagnostics for a missing tool when fallbackPolicy is silent-ignore", () => {
    const report = evaluateCompatibility(
      provider,
      consumer({ toolName: "missing", executionSide: "backend", fallbackPolicy: "silent-ignore" }),
    );
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
    expect(report.checkedTools).toEqual(["missing"]);
  });

  it("does not hide an execution side mismatch with silent-ignore", () => {
    const report = evaluateCompatibility(
      provider,
      consumer({ toolName: "ping", executionSide: "frontend", fallbackPolicy: "silent-ignore" }),
    );
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map((d) => d.code)).toContain("SEAM-TOOL-002");
  });

  it("does not hide an argument error with silent-ignore", () => {
    const report = evaluateCompatibility(
      provider,
      consumer({
        toolName: "ping",
        executionSide: "backend",
        fallbackPolicy: "silent-ignore",
        expectedParameters: {
          type: "object",
          properties: { id: { type: "integer" } },
          required: ["id"],
        },
      }),
    );
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map((d) => d.code)).toEqual(["SEAM-INPUT-003"]);
  });
});
