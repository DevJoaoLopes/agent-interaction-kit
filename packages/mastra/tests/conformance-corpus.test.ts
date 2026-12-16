import { readFileSync } from "node:fs";
import { Agent } from "@mastra/core/agent";
import { type StandardSchemaWithJSON, toStandardSchema } from "@mastra/core/schema";
import { createTool } from "@mastra/core/tools";
import { parseProviderManifest } from "@toolseam/core/contracts";
import { describe, expect, it } from "vitest";
import { exportProviderManifest } from "../src/index.js";

const metadata = {
  producer: { name: "corpus", version: "1.0.0", buildId: "corpus" },
  protocolProfile: "ag-ui@0.1",
  contextProfile: "default",
};

// These declarations use plain JSON Schema wrapped in the Standard JSON Schema
// interface. Keep the supplied schema as-is, including the absence of a dialect.
function declaredSchema(
  schema: Record<string, unknown>,
  output = () => schema,
): StandardSchemaWithJSON {
  const standard = toStandardSchema({ type: "object", ...schema })["~standard"];
  return {
    "~standard": {
      ...standard,
      jsonSchema: { input: () => schema, output },
    },
  };
}

const getWeather = createTool({
  id: "weather",
  description: "Get the current weather for a city.",
  inputSchema: declaredSchema({
    type: "object",
    properties: {
      city: { type: "string", description: "City name." },
      unit: { type: "string", enum: ["Celsius", "Fahrenheit"], default: "Celsius" },
      days: {
        type: ["integer", "null"],
        default: null,
        description: "Forecast horizon in days.",
      },
    },
    required: ["city"],
  }),
  outputSchema: declaredSchema({
    type: "object",
    properties: {
      city: { type: "string" },
      temperature: { type: "number" },
      unit: { type: "string", enum: ["Celsius", "Fahrenheit"] },
      note: { type: ["string", "null"] },
    },
    required: ["city", "temperature", "unit", "note"],
  }),
  execute: async () => ({ city: "London", temperature: 20, unit: "Celsius", note: null }),
});

function bookingTool(useReference = false) {
  return createTool({
    id: "booking",
    description: "Ask the user to confirm a booking.",
    inputSchema: declaredSchema({
      type: "object",
      properties: {
        bookingId: { type: "string", description: "Booking id." },
        note: {
          type: ["string", "null"],
          default: null,
          description: "Optional note shown to the user.",
        },
      },
      required: ["bookingId"],
    }),
    outputSchema: declaredSchema({
      type: "object",
      properties: {
        confirmed: useReference ? { $ref: "#/definitions/confirmation" } : { type: "boolean" },
        reason: { type: ["string", "null"] },
      },
      required: ["confirmed", "reason"],
      ...(useReference ? { definitions: { confirmation: { type: "boolean" } } } : {}),
    }),
  });
}

const confirmBooking = bookingTool();
const trackEvent = createTool({
  id: "event-tracking",
  description: "Record an analytics event.",
  inputSchema: declaredSchema({
    type: "object",
    properties: { name: { type: "string", description: "Event name." } },
    required: ["name"],
  }),
  execute: async () => undefined,
});

const cases: { name: string; tools: Record<string, ReturnType<typeof createTool>> }[] = [
  { name: "round-trip", tools: { getWeather, confirmBooking } },
  { name: "missing-result-schema", tools: { trackEvent } },
  { name: "consumer-pass", tools: { confirmBooking } },
  { name: "consumer-incompatible", tools: { confirmBooking } },
  { name: "consumer-inconclusive", tools: { confirmBooking: bookingTool(true) } },
];

describe("Mastra provider adapter conformance", () => {
  it.each(cases)("exports $name against the shared manifest", async ({ name, tools }) => {
    const agent = new Agent({
      id: "conformance",
      name: "Conformance agent",
      instructions: "Describe the available tools.",
      model: "openai/gpt-4o-mini",
      tools,
    });
    const manifest = await exportProviderManifest({ agent, ...metadata });
    const json = JSON.stringify(manifest);
    const expected = new URL(
      `../../core/fixtures/conformance/${name}/expected.provider.json`,
      import.meta.url,
    );
    expect(JSON.parse(json)).toEqual(JSON.parse(readFileSync(expected, "utf8")));
    expect(parseProviderManifest(json).ok).toBe(true);
  });

  it("rejects a supplied result schema that throws during conversion and names the tool", async () => {
    const outputSchema = declaredSchema({ type: "string" }, () => {
      throw new Error("Conversion failed");
    });
    await expect(
      exportProviderManifest({
        tools: {
          getWeather,
          badResult: { inputSchema: declaredSchema({ type: "object" }), outputSchema },
        },
        ...metadata,
      }),
    ).rejects.toThrow(/outputSchema.*"badResult".*Conversion failed/);
  });

  it("rejects a supplied result schema that converts to a boolean root", async () => {
    const outputSchema = declaredSchema(
      { type: "string" },
      () => true as unknown as Record<string, unknown>,
    );
    await expect(
      exportProviderManifest({
        tools: {
          getWeather,
          badResult: { inputSchema: declaredSchema({ type: "object" }), outputSchema },
        },
        ...metadata,
      }),
    ).rejects.toThrow(/outputSchema.*"badResult".*object/);
  });

  it.each([
    [
      "badArguments",
      { inputSchema: declaredSchema({ type: "array" }) },
      /inputSchema.*badArguments/,
    ],
    ["missingSource", {}, /missingSource.*neither execute nor inputSchema/],
    ["", { inputSchema: declaredSchema({ type: "object" }) }, /tools\[1\].*name/],
  ] as const)(
    "rejects an invalid declaration (%j) alongside a valid tool",
    async (name, tool, error) => {
      await expect(
        exportProviderManifest({ tools: { getWeather, [name]: tool }, ...metadata }),
      ).rejects.toThrow(error);
    },
  );
});
