import _Ajv, { type ErrorObject } from "ajv";
import { consumerExpectationsSchema, providerManifestSchema } from "./schemas.js";
import type { ConsumerExpectations, ProviderManifest, Result } from "./types.js";

// Handle CJS/ESM interop in NodeNext for Ajv
// biome-ignore lint/suspicious/noExplicitAny: Ajv CJS/ESM interop
const AjvConstructor = ((_Ajv as any).default ?? _Ajv) as { new (opts?: any): any };
const ajv = new AjvConstructor({ allErrors: true });
const validateProvider = ajv.compile(providerManifestSchema);
const validateConsumer = ajv.compile(consumerExpectationsSchema);

function formatValidationError(subject: string, error: ErrorObject): string {
  const location = error.instancePath || "(root)";
  const message =
    error.keyword === "const"
      ? `must be equal to ${JSON.stringify(error.params.allowedValue)}`
      : error.message;
  const extra =
    error.keyword === "additionalProperties"
      ? `: "${(error.params as { additionalProperty: string }).additionalProperty}"`
      : "";
  return `${subject}: Validation error at ${location}: ${message}${extra}`;
}

function collectDuplicateToolErrors(parsed: object): string[] {
  const tools = (parsed as { tools?: unknown }).tools;
  if (!Array.isArray(tools)) {
    return [];
  }
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const tool of tools) {
    if (!tool || typeof tool !== "object") {
      continue;
    }
    const { name } = tool as { name?: unknown };
    if (typeof name !== "string") {
      continue;
    }
    if (seen.has(name)) {
      errors.push(`Provider manifest: Duplicate tool name "${name}".`);
    }
    seen.add(name);
  }
  return errors;
}

export function parseProviderManifest(input: string | object): Result<ProviderManifest> {
  let parsed: unknown;
  try {
    parsed = typeof input === "string" ? JSON.parse(input) : input;
  } catch (err) {
    return { ok: false, errors: [`Invalid JSON in provider manifest: ${(err as Error).message}`] };
  }

  const valid = validateProvider(parsed);
  const errors: string[] = [];
  if (!valid) {
    errors.push(
      ...(validateProvider.errors || []).map((error: ErrorObject) =>
        formatValidationError("Provider manifest", error),
      ),
    );
  }
  if (parsed && typeof parsed === "object") {
    errors.push(...collectDuplicateToolErrors(parsed));
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, data: parsed as ProviderManifest };
}

export function parseConsumerExpectations(input: string | object): Result<ConsumerExpectations> {
  let parsed: unknown;
  try {
    parsed = typeof input === "string" ? JSON.parse(input) : input;
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON in consumer expectations: ${(err as Error).message}`],
    };
  }

  const valid = validateConsumer(parsed);
  const errors: string[] = [];
  if (!valid) {
    errors.push(
      ...(validateConsumer.errors || []).map((error: ErrorObject) =>
        formatValidationError("Consumer expectations", error),
      ),
    );
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, data: parsed as ConsumerExpectations };
}
