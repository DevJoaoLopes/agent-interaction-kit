import { describe, expect, it } from "vitest";
import type {
  ConsumerExpectations,
  ProviderManifest,
  ToolParameterSchema,
} from "../../src/contracts/types.js";
import { evaluateCompatibility } from "../../src/core/compatibility.js";

// Constructs the checker does not compare yet must not pass silently: they
// are reported as AIK-SCHEMA-001 (unknown), which fails only with --strict.
function pair(): { provider: ProviderManifest; consumer: ConsumerExpectations } {
  return {
    provider: {
      schemaVersion: "1.0.0",
      producer: { name: "backend", version: "1.0.0", buildId: "b1" },
      protocolProfile: "ag-ui@0.1",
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
      protocolProfile: "ag-ui@0.1",
      contextProfile: "default",
      requires: [{ toolName: "ping", executionSide: "backend" }],
    },
  };
}

function withParameters(provider: ToolParameterSchema, consumer: ToolParameterSchema) {
  const manifests = pair();
  manifests.provider.tools[0].parameters = provider;
  manifests.consumer.requires[0].expectedParameters = consumer;
  return evaluateCompatibility(manifests.provider, manifests.consumer);
}

function withReturns(provider: Record<string, unknown>, consumer: Record<string, unknown>) {
  const manifests = pair();
  manifests.provider.tools[0].returns = { format: "json", schema: provider };
  manifests.consumer.requires[0].expectedReturns = { format: "json", schema: consumer };
  return evaluateCompatibility(manifests.provider, manifests.consumer);
}

function expectUnknownAt(report: ReturnType<typeof evaluateCompatibility>, path: string): void {
  expect(report.status).toBe("unknown");
  expect(report.diagnostics).toContainEqual(
    expect.objectContaining({ code: "AIK-SCHEMA-001", severity: "unknown", path }),
  );
}

describe("uncompared schema constructs", () => {
  it.each(["if", "then", "else", "dependentRequired", "dependentSchemas"])(
    "reports %s in parameters as AIK-SCHEMA-001",
    (keyword) => {
      const schema = { type: "object", properties: {}, [keyword]: {} } as ToolParameterSchema;
      expectUnknownAt(
        withParameters(schema, { type: "object", properties: {} }),
        `/parameters/${keyword}`,
      );
    },
  );

  it("reports a prefixItems tuple in a result as AIK-SCHEMA-001", () => {
    const report = withReturns(
      { type: "array", prefixItems: [{ type: "string" }, { type: "integer" }] },
      { type: "array", prefixItems: [{ type: "string" }, { type: "string" }] },
    );
    expectUnknownAt(report, "/returns/schema/prefixItems");
  });

  it("reports a draft-07 items array in a result as AIK-SCHEMA-001", () => {
    const report = withReturns(
      { type: "array", items: [{ type: "string" }, { type: "integer" }] },
      { type: "array", items: [{ type: "string" }, { type: "string" }] },
    );
    expectUnknownAt(report, "/returns/schema/items");
  });

  it("reports a nested object argument as AIK-SCHEMA-001", () => {
    const report = withParameters(
      {
        type: "object",
        properties: { addr: { type: "object", properties: { zip: { type: "integer" } } } },
        required: ["addr"],
      },
      {
        type: "object",
        properties: { addr: { type: "object", properties: { zip: { type: "string" } } } },
        required: ["addr"],
      },
    );
    expectUnknownAt(report, "/parameters/properties/addr");
  });

  it("reports an array argument as AIK-SCHEMA-001", () => {
    const report = withParameters(
      { type: "object", properties: { tags: { type: "array", items: { type: "integer" } } } },
      { type: "object", properties: { tags: { type: "array", items: { type: "string" } } } },
    );
    expectUnknownAt(report, "/parameters/properties/tags");
  });

  it("still reports argument errors next to an uncompared nested argument", () => {
    const report = withParameters(
      {
        type: "object",
        properties: { addr: { type: "object" }, count: { type: "string" } },
        required: ["addr", "count"],
      },
      {
        type: "object",
        properties: { addr: { type: "object" }, count: { type: "integer" } },
        required: ["addr", "count"],
      },
    );
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map((d) => d.code).sort()).toEqual([
      "AIK-INPUT-003",
      "AIK-SCHEMA-001",
    ]);
  });

  it("reports an optional result field present on both sides as AIK-SCHEMA-001", () => {
    const report = withReturns(
      { type: "object", properties: { count: { type: "string" } } },
      { type: "object", properties: { count: { type: "integer" } } },
    );
    expectUnknownAt(report, "/returns/schema/properties/count");
  });

  it("ignores an optional result field that only the consumer declares", () => {
    const report = withReturns(
      { type: "object", properties: {} },
      { type: "object", properties: { count: { type: "integer" } } },
    );
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
  });

  it("reports a result enum as AIK-SCHEMA-001", () => {
    const report = withReturns(
      { type: "object", properties: { state: { type: "string" } }, required: ["state"] },
      {
        type: "object",
        properties: { state: { type: "string", enum: ["open", "closed"] } },
        required: ["state"],
      },
    );
    expectUnknownAt(report, "/returns/schema/properties/state/enum");
  });

  it("reports an identical result enum as AIK-SCHEMA-001 too (not compared yet)", () => {
    const schema = {
      type: "object",
      properties: { state: { type: "string", enum: ["open", "closed"] } },
      required: ["state"],
    };
    expectUnknownAt(withReturns(schema, schema), "/returns/schema/properties/state/enum");
  });
});
