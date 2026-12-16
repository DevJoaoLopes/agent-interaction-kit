import { describe, expect, it } from "vitest";
import type { ConsumerExpectations, ProviderManifest } from "../../src/contracts/types.js";
import { evaluateCompatibility } from "../../src/core/compatibility.js";

function pair(
  providerProtocol: string,
  consumerProtocol: string,
): { provider: ProviderManifest; consumer: ConsumerExpectations } {
  return {
    provider: {
      schemaVersion: "1.0.0",
      producer: { name: "backend", version: "1.0.0", buildId: "b1" },
      protocolProfile: providerProtocol,
      contextProfile: "default",
      tools: [
        {
          name: "ping",
          executionSide: "backend",
          parameters: { type: "object", properties: {} },
          returns: { format: "json" },
        },
      ],
    },
    consumer: {
      schemaVersion: "1.0.0",
      consumer: { name: "frontend", version: "1.0.0", buildId: "c1" },
      protocolProfile: consumerProtocol,
      contextProfile: "default",
      requires: [{ toolName: "ping", executionSide: "backend" }],
    },
  };
}

describe("protocol profile compatibility", () => {
  it("fails with SEAM-PROTOCOL-001 when the manifests declare different protocol profiles", () => {
    const { provider, consumer } = pair("ag-ui@0.1", "totally-different@9");
    const report = evaluateCompatibility(provider, consumer);
    expect(report.status).toBe("fail");
    const diag = report.diagnostics.find((item) => item.code === "SEAM-PROTOCOL-001");
    expect(diag).toMatchObject({
      severity: "error",
      toolName: "(manifest)",
      path: "/protocolProfile",
      expected: "totally-different@9",
      actual: "ag-ui@0.1",
    });
  });

  it("passes when both manifests declare the same protocol profile", () => {
    const { provider, consumer } = pair("ag-ui@0.1", "ag-ui@0.1");
    const report = evaluateCompatibility(provider, consumer);
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
  });

  it("still evaluates tools when the protocol profiles differ", () => {
    const { provider, consumer } = pair("ag-ui@0.1", "ag-ui@0.2");
    consumer.requires.push({ toolName: "missing", executionSide: "backend" });
    const report = evaluateCompatibility(provider, consumer);
    expect(report.diagnostics.map((d) => d.code).sort()).toEqual([
      "SEAM-PROTOCOL-001",
      "SEAM-TOOL-001",
    ]);
    expect(report.checkedTools).toEqual(["ping", "missing"]);
  });
});
