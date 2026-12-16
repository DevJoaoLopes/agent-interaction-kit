import { isStandardSchemaWithJSON, standardSchemaToJSONSchema } from "@mastra/core/schema";
import { createProviderManifest, toolFromJsonSchema } from "@toolseam/core/builders";
import type { ExecutionSide, ProviderManifest } from "@toolseam/core/contracts";

export type MastraToolLike = object;

interface ToolFields {
  description?: unknown;
  inputSchema?: unknown;
  outputSchema?: unknown;
  execute?: unknown;
  requireApproval?: unknown;
}

export interface MastraAgentLike {
  listTools(): Promise<Record<string, MastraToolLike>> | Record<string, MastraToolLike>;
}

interface ManifestMetadata {
  $schema?: string;
  schemaVersion?: string;
  producer: ProviderManifest["producer"];
  protocolProfile: string;
  contextProfile: string;
}

export type ExportProviderManifestInput = ManifestMetadata &
  (
    | { agent: MastraAgentLike; tools?: undefined }
    | { tools: Record<string, MastraToolLike>; agent?: undefined }
  );

function convert(schema: unknown, io: "input" | "output", name: string): Record<string, unknown> {
  const subject = `exportProviderManifest: ${io}Schema of tool "${name}"`;
  if (!isStandardSchemaWithJSON(schema)) {
    throw new TypeError(`${subject} is not a Standard JSON Schema.`);
  }
  let converted: unknown;
  try {
    converted = standardSchemaToJSONSchema(schema, { io });
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new TypeError(`${subject} could not be converted: ${reason}`, { cause });
  }
  if (converted === null || typeof converted !== "object" || Array.isArray(converted)) {
    throw new TypeError(`${subject} must convert to a JSON Schema object.`);
  }
  const jsonSchema = converted as Record<string, unknown>;
  if (io === "input" && jsonSchema.type !== undefined && jsonSchema.type !== "object") {
    throw new TypeError(`${subject} must describe object arguments.`);
  }
  return jsonSchema;
}

export async function exportProviderManifest(
  input: ExportProviderManifestInput,
): Promise<ProviderManifest> {
  const tools = input.agent ? await input.agent.listTools() : input.tools;
  if (!tools) {
    throw new TypeError("exportProviderManifest: pass either an agent or a tools record.");
  }
  const descriptors = Object.entries(tools).map(([name, value], index) => {
    if (name === "") {
      throw new TypeError(`exportProviderManifest: tools[${index}] needs a non-empty name.`);
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw new TypeError(
        `exportProviderManifest: tool "${name}" must be an object describing a Mastra tool.`,
      );
    }
    const tool = value as ToolFields;
    if (tool.execute === undefined && tool.inputSchema === undefined) {
      throw new TypeError(
        `exportProviderManifest: tool "${name}" has neither execute nor inputSchema, so it is not a Mastra tool Toolseam can describe.`,
      );
    }
    const executionSide: ExecutionSide =
      typeof tool.execute === "function" ? "backend" : "frontend";
    const descriptor = toolFromJsonSchema({
      name,
      executionSide,
      ...(typeof tool.description === "string" && tool.description !== ""
        ? { description: tool.description }
        : {}),
      parameters:
        tool.inputSchema === undefined
          ? { type: "object", properties: {} }
          : convert(tool.inputSchema, "input", name),
      returns: {
        format: "json",
        ...(tool.outputSchema === undefined
          ? {}
          : { schema: convert(tool.outputSchema, "output", name) }),
      },
      ...(tool.requireApproval === true ? { requiresApproval: true } : {}),
    });
    return descriptor;
  });
  return createProviderManifest({
    ...(input.$schema === undefined ? {} : { $schema: input.$schema }),
    ...(input.schemaVersion === undefined ? {} : { schemaVersion: input.schemaVersion }),
    producer: input.producer,
    protocolProfile: input.protocolProfile,
    contextProfile: input.contextProfile,
    tools: descriptors,
  });
}
