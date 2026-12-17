// Manifest-level objects reject unknown keys. Parameter and return schemas are
// JSON Schema documents, so they keep `additionalProperties` open and only
// the keywords Toolseam relies on are checked.
const SCHEMA_VERSION_PATTERN = "^1(?:\\.\\d+)*$";
const DRAFT_07 = "http://json-schema.org/draft-07/schema#";
const SCHEMA_BASE_URL = "https://github.com/DevJoaoLopes/toolseam/raw/main/packages/core/schemas";

export const PROVIDER_SCHEMA_URL = `${SCHEMA_BASE_URL}/provider.schema.json`;
export const CONSUMER_SCHEMA_URL = `${SCHEMA_BASE_URL}/consumer.schema.json`;

const jsonSchemaObject = {
  type: "object",
  properties: {
    properties: { type: "object" },
    required: { type: "array", items: { type: "string" } },
  },
};

// Legacy manifests can omit the root type. When present, it must be "object".
const argumentSchema = {
  ...jsonSchemaObject,
  properties: { ...jsonSchemaObject.properties, type: { const: "object" } },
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
  $schema: DRAFT_07,
  $id: PROVIDER_SCHEMA_URL,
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
      description: "Tool names must be unique. The Toolseam parser enforces this rule.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "executionSide", "parameters", "returns"],
        properties: {
          name: { type: "string" },
          executionSide: { enum: ["backend", "frontend"] },
          description: { type: "string" },
          parameters: argumentSchema,
          returns: returnDescriptor(["format"]),
          requiresApproval: { type: "boolean" },
        },
      },
    },
  },
};

export const consumerExpectationsSchema = {
  $schema: DRAFT_07,
  $id: CONSUMER_SCHEMA_URL,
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
          expectedParameters: argumentSchema,
          expectedReturns: returnDescriptor([]),
          fallbackPolicy: { enum: ["fail-fast", "silent-ignore"] },
          expectedRequiresApproval: { type: "boolean" },
        },
      },
    },
  },
};
