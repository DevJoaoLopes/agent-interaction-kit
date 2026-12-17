import { describe, expect, it } from "vitest";
import { parseConsumerExpectations, parseProviderManifest } from "../../src/contracts/parser.js";

describe("Contracts Parser", () => {
  const validProvider = {
    schemaVersion: "1.0.0",
    producer: { name: "test-backend", version: "1.0.0", buildId: "b1" },
    protocolProfile: "ag-ui@0.1",
    contextProfile: "default",
    tools: [
      {
        name: "searchDocuments",
        executionSide: "backend",
        parameters: {
          type: "object",
          properties: { query: { type: "string" } },
          required: ["query"],
        },
        returns: {
          format: "json",
          schema: {
            type: "array",
            items: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
          },
        },
      },
    ],
  };

  const validConsumer = {
    schemaVersion: "1.0.0",
    consumer: { name: "test-frontend", version: "1.0.0", buildId: "c1" },
    protocolProfile: "ag-ui@0.1",
    contextProfile: "default",
    requires: [
      {
        toolName: "searchDocuments",
        executionSide: "backend",
        expectedParameters: {
          type: "object",
          properties: { query: { type: "string" } },
          required: ["query"],
        },
        expectedReturns: {
          format: "json",
          schema: {
            type: "array",
            items: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
          },
        },
      },
    ],
  };

  it("parses valid provider manifest", () => {
    const result = parseProviderManifest(validProvider);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.producer.name).toBe("test-backend");
      expect(result.data.tools[0].name).toBe("searchDocuments");
    }
  });

  it("fails when provider manifest lacks schemaVersion", () => {
    const invalid = { ...validProvider, schemaVersion: undefined };
    const result = parseProviderManifest(invalid);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContain(
        "Provider manifest: Validation error at (root): must have required property 'schemaVersion'",
      );
    }
  });

  it("parses valid consumer expectations", () => {
    const result = parseConsumerExpectations(validConsumer);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.consumer.name).toBe("test-frontend");
      expect(result.data.requires[0].toolName).toBe("searchDocuments");
    }
  });

  it("fails when tool executionSide is invalid", () => {
    const invalid = {
      ...validProvider,
      tools: [{ ...validProvider.tools[0], executionSide: "cloud" }],
    };
    const result = parseProviderManifest(invalid);
    expect(result.ok).toBe(false);
  });

  describe.each([
    ["provider manifest", parseProviderManifest],
    ["consumer expectations", parseConsumerExpectations],
  ] as const)("%s edge cases", (_name, parse) => {
    it.each(["", "{", "not json"])("rejects malformed or empty JSON: %j", (input) => {
      expect(() => parse(input)).not.toThrow();
      const result = parse(input);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.length).toBeGreaterThan(0);
      }
    });

    it.each(['"raw string"', "42", "true"])("rejects primitive JSON payload: %s", (input) => {
      expect(() => parse(input)).not.toThrow();
      const result = parse(input);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.length).toBeGreaterThan(0);
        expect(result.errors[0]).toContain("Validation error at (root):");
      }
    });
  });

  it("rejects a provider manifest with two tools of the same name", () => {
    const duplicate = JSON.parse(JSON.stringify(validProvider)) as typeof validProvider;
    duplicate.tools = [...duplicate.tools, { ...duplicate.tools[0], executionSide: "frontend" }];
    const result = parseProviderManifest(duplicate);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(
        result.errors.some((error) => /duplicate tool name "searchDocuments"/i.test(error)),
      ).toBe(true);
    }
  });

  it("rejects a provider tool whose parameters type is not object", () => {
    const invalid = JSON.parse(JSON.stringify(validProvider)) as typeof validProvider;
    invalid.tools[0].parameters = { type: "string" } as (typeof invalid.tools)[0]["parameters"];
    const result = parseProviderManifest(invalid);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(
        result.errors.some((error) => /parameters/i.test(error) && /object/i.test(error)),
      ).toBe(true);
    }
  });

  describe("strict manifest shape", () => {
    // biome-ignore lint/suspicious/noExplicitAny: tests mutate manifests into invalid shapes
    const clone = (value: object): any => JSON.parse(JSON.stringify(value));

    function expectError(
      result: ReturnType<typeof parseProviderManifest | typeof parseConsumerExpectations>,
      pattern: RegExp,
    ): void {
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((error) => pattern.test(error))).toBe(true);
      }
    }

    it("rejects a consumer whose expectedParameters.required is a string", () => {
      const invalid = clone(validConsumer);
      invalid.requires[0].expectedParameters.required = "query";
      expectError(
        parseConsumerExpectations(invalid),
        /expectedParameters\/required.*must be array/,
      );
    });

    it("rejects a provider whose parameters.required contains a non-string", () => {
      const invalid = clone(validProvider);
      invalid.tools[0].parameters.required = [1];
      expectError(parseProviderManifest(invalid), /parameters\/required\/0.*must be string/);
    });

    it("rejects consumer expectedParameters whose type is not object", () => {
      const invalid = clone(validConsumer);
      invalid.requires[0].expectedParameters = { type: "string" };
      expectError(
        parseConsumerExpectations(invalid),
        /expectedParameters\/type.*must be equal to "object"/,
      );
    });

    it("rejects an unknown key in a consumer requirement", () => {
      const invalid = clone(validConsumer);
      const { expectedParameters, ...rest } = invalid.requires[0];
      invalid.requires[0] = { ...rest, expectedParamters: expectedParameters };
      expectError(
        parseConsumerExpectations(invalid),
        /must NOT have additional properties.*expectedParamters/,
      );
    });

    it("rejects an unknown key at the provider root and in a provider tool", () => {
      const root = clone(validProvider);
      root.tool = [];
      expectError(parseProviderManifest(root), /additional properties.*"tool"/);

      const tool = clone(validProvider);
      tool.tools[0].requireApproval = true;
      expectError(parseProviderManifest(tool), /additional properties.*requireApproval/);
    });

    it("rejects an unknown key in producer and returns", () => {
      const producer = clone(validProvider);
      producer.producer.build = "x";
      expectError(parseProviderManifest(producer), /\/producer.*additional properties/);

      const returns = clone(validConsumer);
      returns.requires[0].expectedReturns.shape = {};
      expectError(parseConsumerExpectations(returns), /expectedReturns.*additional properties/);
    });

    it("keeps JSON Schema keywords inside parameters and return schemas", () => {
      const provider = clone(validProvider);
      provider.tools[0].parameters.additionalProperties = false;
      provider.tools[0].parameters.description = "search";
      provider.tools[0].returns.schema.$schema = "https://json-schema.org/draft/2020-12/schema";
      expect(parseProviderManifest(provider).ok).toBe(true);
    });

    it("rejects a schemaVersion whose major is not 1", () => {
      for (const schemaVersion of ["999-bogus", "2.0.0", "v1", ""]) {
        const invalid = clone(validProvider);
        invalid.schemaVersion = schemaVersion;
        expectError(parseProviderManifest(invalid), /schemaVersion/);
        const consumer = clone(validConsumer);
        consumer.schemaVersion = schemaVersion;
        expectError(parseConsumerExpectations(consumer), /schemaVersion/);
      }
    });

    it("accepts schemaVersion values with major 1", () => {
      for (const schemaVersion of ["1", "1.0", "1.0.0", "1.2.0"]) {
        const provider = clone(validProvider);
        provider.schemaVersion = schemaVersion;
        expect(parseProviderManifest(provider).ok).toBe(true);
      }
    });

    it("rejects parameters whose properties is null or an array", () => {
      for (const properties of [null, []]) {
        const invalid = clone(validProvider);
        invalid.tools[0].parameters.properties = properties;
        expectError(parseProviderManifest(invalid), /parameters\/properties.*must be object/);
      }
    });
  });
});
