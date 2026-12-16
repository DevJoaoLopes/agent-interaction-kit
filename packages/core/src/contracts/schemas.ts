// Manifest-level objects reject unknown keys. Parameter and return schemas are
// JSON Schema documents, so they keep `additionalProperties` open and only the
// keywords Toolseam reads (`required`, `properties`) are type-checked.
const SCHEMA_VERSION_PATTERN = "^1(?:\\.\\d+)*$";

const jsonSchemaObject = {
  type: "object",
  properties: {
    properties: { type: "object" },
    required: { type: "array", items: { type: "string" } },
  },
};

const returnDescriptor = (required: string[]) => ({
  type: "object",
  additionalProperties: false,
  required,
  properties: {
    format: { enum: ["json", "text", "raw"] },
    schema: jsonSchemaObject,
  },
});

const party = {
  type: "object",
  additionalProperties: false,
  required: ["name", "version", "buildId"],
  properties: {
    name: { type: "string" },
    version: { type: "string" },
    buildId: { type: "string" },
  },
};

export const providerManifestSchema = {
  type: "object",
  additionalProperties: false,
  required: ["schemaVersion", "producer", "protocolProfile", "contextProfile", "tools"],
  properties: {
    $schema: { type: "string" },
    schemaVersion: { type: "string", pattern: SCHEMA_VERSION_PATTERN },
    producer: party,
    protocolProfile: { type: "string" },
    contextProfile: { type: "string" },
    tools: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "executionSide", "parameters", "returns"],
        properties: {
          name: { type: "string" },
          executionSide: { enum: ["backend", "frontend"] },
          description: { type: "string" },
          parameters: jsonSchemaObject,
          returns: returnDescriptor(["format"]),
          requiresApproval: { type: "boolean" },
        },
      },
    },
  },
};

export const consumerExpectationsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["schemaVersion", "consumer", "protocolProfile", "contextProfile", "requires"],
  properties: {
    $schema: { type: "string" },
    schemaVersion: { type: "string", pattern: SCHEMA_VERSION_PATTERN },
    consumer: party,
    protocolProfile: { type: "string" },
    contextProfile: { type: "string" },
    requires: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["toolName", "executionSide"],
        properties: {
          toolName: { type: "string" },
          executionSide: { enum: ["backend", "frontend"] },
          expectedParameters: jsonSchemaObject,
          expectedReturns: returnDescriptor([]),
          fallbackPolicy: { enum: ["fail-fast", "silent-ignore"] },
          expectedRequiresApproval: { type: "boolean" },
        },
      },
    },
  },
};
