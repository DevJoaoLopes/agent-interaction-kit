import { readFileSync } from "node:fs";
import { Ajv } from "ajv";
import { describe, expect, it } from "vitest";
import { parseConsumerExpectations, parseProviderManifest } from "../../src/contracts/parser.js";
import { consumerExpectationsSchema, providerManifestSchema } from "../../src/contracts/schemas.js";
import type { ConsumerExpectations, ProviderManifest } from "../../src/contracts/types.js";

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../fixtures/valid/${name}.json`, import.meta.url), "utf8"));
const provider: ProviderManifest = fixture("provider");
const consumer: ConsumerExpectations = fixture("consumer");

function publishedSchema(name: string) {
  return JSON.parse(
    readFileSync(new URL(`../../schemas/${name}.schema.json`, import.meta.url), "utf8"),
  );
}

const compile = (name: string) => new Ajv().compile(publishedSchema(name));

describe.each([
  {
    name: "provider",
    document: provider,
    parse: parseProviderManifest,
    source: providerManifestSchema,
  },
  {
    name: "consumer",
    document: consumer,
    parse: parseConsumerExpectations,
    source: consumerExpectationsSchema,
  },
])("published $name schema", ({ name, document, parse, source }) => {
  it("matches the parser's schema, with the fixture pointing to its canonical ID", () => {
    const schema = publishedSchema(name);
    expect(schema).toEqual(source);
    expect(schema.$schema).toBe("http://json-schema.org/draft-07/schema#");
    expect(schema.$id).toBe(
      `https://github.com/DevJoaoLopes/toolseam/raw/main/packages/core/schemas/${name}.schema.json`,
    );
    expect(document.$schema).toBe(schema.$id);
  });

  it("accepts the valid fixture in both validators", () => {
    expect(compile(name)(document)).toBe(true);
    expect(parse(document).ok).toBe(true);
  });

  it("accepts both omitted and legacy $schema annotations", () => {
    const { $schema: _, ...withoutAnnotation } = document;
    const validate = compile(name);
    const legacy = { ...document, $schema: `https://aik.dev/schemas/v1/${name}.json` };
    for (const input of [withoutAnnotation, legacy]) {
      expect(validate(input)).toBe(true);
      expect(parse(input).ok).toBe(true);
    }
  });

  it("rejects unexpected top-level fields in both validators", () => {
    const invalid = { ...document, unexpected: true };
    expect(compile(name)(invalid)).toBe(false);
    expect(parse(invalid).ok).toBe(false);
  });
});

describe("published argument schemas", () => {
  it.each([
    ["omitted type", { properties: { query: { type: "string" } } }, true],
    ["object type", { type: "object" }, true],
    ["non-object type", { type: "string" }, false],
  ] as const)(
    "handles argument schemas with %s like the parsers do",
    (_name, parameters, valid) => {
      const providerInput = { ...provider, tools: [{ ...provider.tools[0], parameters }] };
      const consumerInput = {
        ...consumer,
        requires: [{ ...consumer.requires[0], expectedParameters: parameters }],
      };
      expect(compile("provider")(providerInput)).toBe(valid);
      expect(parseProviderManifest(providerInput).ok).toBe(valid);
      expect(compile("consumer")(consumerInput)).toBe(valid);
      expect(parseConsumerExpectations(consumerInput).ok).toBe(valid);
    },
  );
});

describe("published return descriptors", () => {
  it.each([
    ["json", { format: "json", schema: { type: "integer" } }, true, true],
    ["text", { format: "text" }, true, true],
    ["raw", { format: "raw" }, true, true],
    ["unsupported format", { format: "xml" }, false, false],
    ["omitted format", { schema: { type: "array" } }, false, true],
  ] as const)("handles %s like the parsers do", (_name, returns, validProvider, validConsumer) => {
    const providerInput = { ...provider, tools: [{ ...provider.tools[0], returns }] };
    const consumerInput = {
      ...consumer,
      requires: [{ ...consumer.requires[0], expectedReturns: returns }],
    };
    expect(compile("provider")(providerInput)).toBe(validProvider);
    expect(parseProviderManifest(providerInput).ok).toBe(validProvider);
    expect(compile("consumer")(consumerInput)).toBe(validConsumer);
    expect(parseConsumerExpectations(consumerInput).ok).toBe(validConsumer);
  });
});

describe("published provider schema boundaries", () => {
  it("allows structurally distinct duplicate-named tools in JSON Schema while parseProviderManifest rejects them", () => {
    const duplicateTools = {
      ...provider,
      tools: [
        provider.tools[0],
        { ...provider.tools[0], description: "Different description with the same tool name" },
      ],
    };
    expect(compile("provider")(duplicateTools)).toBe(true);
    const parsed = parseProviderManifest(duplicateTools);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.errors).toEqual([
        `Provider manifest: Duplicate tool name "${provider.tools[0].name}".`,
      ]);
    }
  });
});

describe("published schemas against the conformance corpus", () => {
  const conformanceFixture = (scenario: string, file: string) =>
    JSON.parse(
      readFileSync(
        new URL(`../../fixtures/conformance/${scenario}/${file}`, import.meta.url),
        "utf8",
      ),
    );

  it.each([
    "round-trip",
    "missing-result-schema",
    "consumer-pass",
    "consumer-incompatible",
    "consumer-inconclusive",
  ])(
    "validates conformance %s expected.provider.json against the published provider schema",
    (scenario) => {
      const manifest: ProviderManifest = conformanceFixture(scenario, "expected.provider.json");
      expect(manifest.$schema).toBe(providerManifestSchema.$id);
      expect(compile("provider")(manifest)).toBe(true);
      expect(parseProviderManifest(manifest).ok).toBe(true);
    },
  );

  it.each(["round-trip", "consumer-pass", "consumer-incompatible", "consumer-inconclusive"])(
    "validates conformance %s consumer.json against the published consumer schema",
    (scenario) => {
      const expectations: ConsumerExpectations = conformanceFixture(scenario, "consumer.json");
      expect(compile("consumer")(expectations)).toBe(true);
      expect(parseConsumerExpectations(expectations).ok).toBe(true);
    },
  );
});
