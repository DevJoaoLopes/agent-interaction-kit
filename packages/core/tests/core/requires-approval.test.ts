import { describe, expect, it } from "vitest";
import { parseConsumerExpectations } from "../../src/contracts/parser.js";
import type { ConsumerExpectations, ProviderManifest } from "../../src/contracts/types.js";
import { evaluateCompatibility } from "../../src/core/compatibility.js";

function pair(
  providerFlag: boolean | undefined,
  consumerFlag: boolean | undefined,
): { provider: ProviderManifest; consumer: ConsumerExpectations } {
  const provider: ProviderManifest = {
    schemaVersion: "1.0.0",
    producer: { name: "backend", version: "1.0.0", buildId: "b1" },
    protocolProfile: "ag-ui@0.1",
    contextProfile: "default",
    tools: [
      {
        name: "deleteFile",
        executionSide: "backend",
        parameters: { type: "object", properties: {} },
        returns: { format: "json" },
      },
    ],
  };
  if (providerFlag !== undefined) provider.tools[0].requiresApproval = providerFlag;
  const consumer = {
    schemaVersion: "1.0.0",
    consumer: { name: "frontend", version: "1.0.0", buildId: "c1" },
    protocolProfile: "ag-ui@0.1",
    contextProfile: "default",
    requires: [
      {
        toolName: "deleteFile",
        executionSide: "backend",
        ...(consumerFlag === undefined ? {} : { expectedRequiresApproval: consumerFlag }),
      },
    ],
  } as ConsumerExpectations;
  return { provider, consumer };
}

describe("requiresApproval compatibility", () => {
  it("does not compare approval when the consumer omits expectedRequiresApproval", () => {
    const { provider, consumer } = pair(true, undefined);
    const report = evaluateCompatibility(provider, consumer);
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
  });

  it("fails with SEAM-APPROVAL-001 when the consumer expects approval and the provider omits the flag", () => {
    const { provider, consumer } = pair(undefined, true);
    const report = evaluateCompatibility(provider, consumer);
    expect(report.status).toBe("fail");
    expect(report.diagnostics).toEqual([
      expect.objectContaining({
        code: "SEAM-APPROVAL-001",
        severity: "error",
        toolName: "deleteFile",
        path: "/requiresApproval",
        expected: true,
        actual: false,
      }),
    ]);
  });

  it("fails with SEAM-APPROVAL-001 when the provider requires approval and the consumer does not", () => {
    const { provider, consumer } = pair(true, false);
    const report = evaluateCompatibility(provider, consumer);
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map((d) => d.code)).toEqual(["SEAM-APPROVAL-001"]);
  });

  it.each([
    [true, true],
    [false, false],
    [undefined, false],
  ])("passes when provider %s matches consumer %s", (providerFlag, consumerFlag) => {
    const { provider, consumer } = pair(providerFlag, consumerFlag);
    expect(evaluateCompatibility(provider, consumer).status).toBe("pass");
  });

  it("accepts expectedRequiresApproval in a consumer manifest", () => {
    const { consumer } = pair(undefined, true);
    expect(parseConsumerExpectations(consumer).ok).toBe(true);
  });
});
