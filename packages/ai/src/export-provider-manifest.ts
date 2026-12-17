import { createProviderManifest, toolFromJsonSchema } from "@toolseam/core/builders";
import type { ExecutionSide, ProviderManifest } from "@toolseam/core/contracts";
import { toJsonSchema } from "@toolseam/core/standard-schema";
import { asSchema } from "ai";

export type AiSdkToolLike = object;

interface ToolFields {
  description?: unknown;
  inputSchema?: unknown;
  outputSchema?: unknown;
  execute?: unknown;
  needsApproval?: unknown;
}

export interface ExportProviderManifestFromToolsInput {
  $schema?: string;
  schemaVersion?: string;
  producer: ProviderManifest["producer"];
  protocolProfile: string;
  contextProfile: string;
  tools: Record<string, AiSdkToolLike>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasStandardJsonSchema(schema: unknown): boolean {
  if (!isRecord(schema) && typeof schema !== "function") {
    return false;
  }
  const standard = (schema as Record<string, unknown>)["~standard"];
  if (!isRecord(standard)) {
    return false;
  }
  const jsonSchema = standard.jsonSchema;
  return (
    isRecord(jsonSchema) &&
    typeof jsonSchema.input === "function" &&
    typeof jsonSchema.output === "function"
  );
}

async function convertSchema(
  schema: unknown,
  io: "input" | "output",
  name: string,
): Promise<Record<string, unknown>> {
  const subject = `exportProviderManifestFromTools: ${io}Schema of tool "${name}"`;
  const unsupportedMessage = `${subject} is not a supported AI SDK schema (pass Zod, a Standard JSON Schema, or jsonSchema() from "ai").`;
  let converted: unknown;

  if (hasStandardJsonSchema(schema)) {
    const result = toJsonSchema(schema, io);
    if (!result.ok) {
      throw new TypeError(`${subject} could not be converted: ${result.errors.join("; ")}`);
    }
    converted = result.data;
  } else {
    if (!isRecord(schema)) {
      throw new TypeError(unsupportedMessage);
    }
    if ("~standard" in schema) {
      const standard = schema["~standard"];
      const isZodWithoutStandardJson =
        isRecord(standard) && standard.vendor === "zod" && standard.jsonSchema === undefined;
      if (!isZodWithoutStandardJson) {
        throw new TypeError(unsupportedMessage);
      }
    } else if (!("jsonSchema" in schema) && !("_def" in schema)) {
      throw new TypeError(unsupportedMessage);
    }
    try {
      const resolved = asSchema(schema as never);
      converted = await resolved.jsonSchema;
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      throw new TypeError(`${subject} could not be converted: ${reason}`, { cause });
    }
  }

  if (!isRecord(converted)) {
    throw new TypeError(`${subject} must convert to a JSON Schema object.`);
  }
  if (io === "input" && converted.type !== undefined && converted.type !== "object") {
    throw new TypeError(`${subject} must describe object arguments.`);
  }
  return converted;
}

export async function exportProviderManifestFromTools(
  input: ExportProviderManifestFromToolsInput,
): Promise<ProviderManifest> {
  if (!isRecord(input) || !isRecord(input.tools)) {
    throw new TypeError("exportProviderManifestFromTools: pass a tools record.");
  }

  const descriptors = await Promise.all(
    Object.entries(input.tools).map(async ([name, value], index) => {
      if (name === "") {
        throw new TypeError(
          `exportProviderManifestFromTools: tools[${index}] needs a non-empty name.`,
        );
      }
      if (!isRecord(value)) {
        throw new TypeError(
          `exportProviderManifestFromTools: tool "${name}" must be an object describing an AI SDK tool.`,
        );
      }
      const tool = value as ToolFields;
      if (tool.execute !== undefined && typeof tool.execute !== "function") {
        throw new TypeError(
          `exportProviderManifestFromTools: execute of tool "${name}" must be a function when provided.`,
        );
      }
      if (tool.execute === undefined && tool.inputSchema === undefined) {
        throw new TypeError(
          `exportProviderManifestFromTools: tool "${name}" has neither execute nor inputSchema, so it is not an AI SDK tool Toolseam can describe.`,
        );
      }
      const executionSide: ExecutionSide =
        typeof tool.execute === "function" ? "backend" : "frontend";
      const parameters =
        tool.inputSchema === undefined
          ? { type: "object", properties: {} }
          : await convertSchema(tool.inputSchema, "input", name);
      const outputSchema =
        tool.outputSchema === undefined
          ? undefined
          : await convertSchema(tool.outputSchema, "output", name);

      return toolFromJsonSchema({
        name,
        executionSide,
        ...(typeof tool.description === "string" && tool.description !== ""
          ? { description: tool.description }
          : {}),
        parameters,
        returns: {
          format: "json",
          ...(outputSchema === undefined ? {} : { schema: outputSchema }),
        },
        ...(tool.needsApproval === true ? { requiresApproval: true } : {}),
      });
    }),
  );

  return createProviderManifest({
    ...(input.$schema === undefined ? {} : { $schema: input.$schema }),
    ...(input.schemaVersion === undefined ? {} : { schemaVersion: input.schemaVersion }),
    producer: input.producer,
    protocolProfile: input.protocolProfile,
    contextProfile: input.contextProfile,
    tools: descriptors,
  });
}
