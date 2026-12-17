import { readFileSync } from "node:fs";
import { parseProviderManifest } from "@toolseam/core/contracts";
import { jsonSchema, tool } from "ai";
import { describe, expect, it } from "vitest";
import { type AiSdkToolLike, exportProviderManifestFromTools } from "../src/index.js";

const metadata = {
  producer: { name: "corpus", version: "1.0.0", buildId: "corpus" },
  protocolProfile: "ag-ui@0.1",
  contextProfile: "default",
};

const getWeather = tool({
  description: "Get the current weather for a city.",
  inputSchema: jsonSchema({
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
  outputSchema: jsonSchema({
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
  return tool({
    description: "Ask the user to confirm a booking.",
    inputSchema: jsonSchema({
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
    outputSchema: jsonSchema({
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
const trackEvent = tool({
  description: "Record an analytics event.",
  inputSchema: jsonSchema({
    type: "object",
    properties: { name: { type: "string", description: "Event name." } },
    required: ["name"],
  }),
  execute: async () => undefined,
});

const cases: { name: string; tools: Record<string, AiSdkToolLike> }[] = [
  { name: "round-trip", tools: { getWeather, confirmBooking } },
  { name: "missing-result-schema", tools: { trackEvent } },
  { name: "consumer-pass", tools: { confirmBooking } },
  { name: "consumer-incompatible", tools: { confirmBooking } },
  { name: "consumer-inconclusive", tools: { confirmBooking: bookingTool(true) } },
];

describe("AI SDK provider adapter conformance", () => {
  it.each(cases)("exports $name against the shared manifest", async ({ name, tools }) => {
    const manifest = await exportProviderManifestFromTools({ tools, ...metadata });
    const json = JSON.stringify(manifest);
    const expected = new URL(
      `../../core/fixtures/conformance/${name}/expected.provider.json`,
      import.meta.url,
    );
    expect(JSON.parse(json)).toEqual(JSON.parse(readFileSync(expected, "utf8")));
    expect(parseProviderManifest(json).ok).toBe(true);
  });

  it("rejects a supplied result schema that throws during conversion and names the tool", async () => {
    const badOutput = jsonSchema(() => {
      throw new Error("Conversion failed");
    });
    await expect(
      exportProviderManifestFromTools({
        tools: {
          getWeather,
          badResult: { inputSchema: jsonSchema({ type: "object" }), outputSchema: badOutput },
        },
        ...metadata,
      }),
    ).rejects.toThrow(/outputSchema.*"badResult".*Conversion failed/);
  });

  it("rejects a supplied result schema that converts to a boolean root", async () => {
    const badOutput = jsonSchema(() => true as never);
    await expect(
      exportProviderManifestFromTools({
        tools: {
          getWeather,
          badResult: { inputSchema: jsonSchema({ type: "object" }), outputSchema: badOutput },
        },
        ...metadata,
      }),
    ).rejects.toThrow(/outputSchema.*"badResult".*object/);
  });

  it.each([
    ["badArguments", { inputSchema: jsonSchema({ type: "array" }) }, /inputSchema.*badArguments/],
    ["missingSource", {}, /missingSource.*neither execute nor inputSchema/],
    ["", { inputSchema: jsonSchema({ type: "object" }) }, /tools\[1\].*name/],
  ] as const)(
    "rejects an invalid declaration (%j) alongside a valid tool",
    async (name, badTool, error) => {
      await expect(
        exportProviderManifestFromTools({
          tools: { getWeather, [name]: badTool },
          ...metadata,
        }),
      ).rejects.toThrow(error);
    },
  );
});
