import { describe, expect, it } from "vitest";
import type { ConsumerExpectations, ProviderManifest } from "../../src/contracts/types.js";
import { evaluateCompatibility } from "../../src/core/compatibility.js";

// Optional result fields and result enums are compared like required fields:
// the value flows from the provider to the consumer, so every value the
// provider can return must be accepted by the consumer.
function withReturns(provider: Record<string, unknown>, consumer: Record<string, unknown>) {
  const manifests: { provider: ProviderManifest; consumer: ConsumerExpectations } = {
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
          returns: { format: "json", schema: provider },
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
          toolName: "ping",
          executionSide: "backend",
          expectedReturns: { format: "json", schema: consumer },
        },
      ],
    },
  };
  return evaluateCompatibility(manifests.provider, manifests.consumer);
}

function object(properties: Record<string, unknown>, required: string[] = []) {
  return { type: "object", properties, required };
}

describe("optional result fields", () => {
  it("passes an identical optional field", () => {
    const schema = object({ unit: { type: "string" } });
    const report = withReturns(schema, schema);
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
  });

  it("passes when the provider guarantees a field the consumer reads as optional", () => {
    const report = withReturns(
      object({ unit: { type: "string" } }, ["unit"]),
      object({ unit: { type: "string" } }),
    );
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
  });

  it("fails when an optional field the provider declares has an incompatible type", () => {
    const report = withReturns(
      object({ count: { type: "string" } }),
      object({ count: { type: "integer" } }),
    );
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["SEAM-RESULT-003", "/returns/schema/properties/count/type"],
    ]);
  });

  it("compares the fields of an optional nested object", () => {
    const report = withReturns(
      object({ meta: object({ total: { type: "string" } }, ["total"]) }),
      object({ meta: object({ total: { type: "integer" } }, ["total"]) }),
    );
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["SEAM-RESULT-003", "/returns/schema/properties/meta/properties/total/type"],
    ]);
  });

  it("ignores an optional field that only the consumer declares", () => {
    const report = withReturns(object({}), object({ count: { type: "integer" } }));
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
  });
});

describe("result enums", () => {
  const consumer = object({ state: { type: "string", enum: ["open", "closed"] } }, ["state"]);

  it("passes an identical enum", () => {
    const report = withReturns(consumer, consumer);
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
  });

  it("passes when the provider returns a subset of the consumer's enum", () => {
    const report = withReturns(
      object({ state: { type: "string", enum: ["open"] } }, ["state"]),
      consumer,
    );
    expect(report.status).toBe("pass");
  });

  it("passes a provider const the consumer's enum accepts", () => {
    const report = withReturns(
      object({ state: { type: "string", const: "open" } }, ["state"]),
      consumer,
    );
    expect(report.status).toBe("pass");
  });

  it("fails when the provider can return a value the consumer's enum does not accept", () => {
    const report = withReturns(
      object({ state: { type: "string", enum: ["open", "closed", "archived"] } }, ["state"]),
      consumer,
    );
    expect(report.status).toBe("fail");
    expect(report.diagnostics).toEqual([
      expect.objectContaining({
        code: "SEAM-RESULT-003",
        severity: "error",
        path: "/returns/schema/properties/state/enum",
        actual: ["open", "closed", "archived"],
      }),
    ]);
    expect(report.diagnostics[0].message).toContain('"archived"');
  });

  it("fails when the provider does not restrict a field the consumer reads as an enum", () => {
    const report = withReturns(object({ state: { type: "string" } }, ["state"]), consumer);
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["SEAM-RESULT-003", "/returns/schema/properties/state/enum"],
    ]);
  });

  it("passes when only the provider restricts the values", () => {
    const report = withReturns(consumer, object({ state: { type: "string" } }, ["state"]));
    expect(report.status).toBe("pass");
  });

  it("compares the enum of an optional field", () => {
    const report = withReturns(
      object({ unit: { type: "string", enum: ["c", "f", "k"] } }),
      object({ unit: { type: "string", enum: ["c", "f"] } }),
    );
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["SEAM-RESULT-003", "/returns/schema/properties/unit/enum"],
    ]);
  });

  it("compares structured enum members by value, not by reference", () => {
    const schema = object({ point: { type: "object", enum: [{ x: 1, y: [2, 3] }] } }, ["point"]);
    // Parsed separately, as two manifests are, so no member is the same object.
    const report = withReturns(structuredClone(schema), structuredClone(schema));
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
  });

  it("still fails when a structured enum member differs", () => {
    const report = withReturns(
      object({ point: { type: "object", enum: [{ x: 1 }, { x: 2 }] } }, ["point"]),
      object({ point: { type: "object", enum: [{ x: 1 }] } }, ["point"]),
    );
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map((d) => [d.code, d.actual])).toEqual([
      ["SEAM-RESULT-003", [{ x: 1 }, { x: 2 }]],
    ]);
  });

  it("uses the provider const when the provider declares both enum and const", () => {
    const report = withReturns(
      object({ state: { type: "string", enum: ["open", "archived"], const: "open" } }, ["state"]),
      object({ state: { type: "string", enum: ["open"] } }, ["state"]),
    );
    expect(report.status).toBe("pass");
    expect(report.diagnostics).toEqual([]);
  });

  it("fails when the provider const with an enum is not in the consumer's enum", () => {
    const report = withReturns(
      object({ state: { type: "string", enum: ["open", "archived"], const: "archived" } }, [
        "state",
      ]),
      object({ state: { type: "string", enum: ["open"] } }, ["state"]),
    );
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map((d) => [d.code, d.actual])).toEqual([
      ["SEAM-RESULT-003", ["archived"]],
    ]);
  });
});
