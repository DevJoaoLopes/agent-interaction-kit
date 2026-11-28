import type { ToolDescriptor, ToolParameterSchema } from "../../contracts/types.js";
import type { Diagnostic } from "../diagnostics.js";
import { schemaHasType } from "../schema-types.js";
import { findUnsupportedConstruct } from "./schema-safety.js";

const SCALAR_TYPES = new Set(["string", "number", "integer", "boolean", "null"]);

function pointerSegment(name: string): string {
  return name.replace(/~/g, "~0").replace(/\//g, "~1");
}

function isScalarType(type: unknown): type is string {
  return typeof type === "string" && SCALAR_TYPES.has(type);
}

function scalarsIncompatible(readerType: unknown, producerType: unknown): boolean {
  if (!isScalarType(readerType) || !isScalarType(producerType)) {
    return false;
  }
  return readerType !== producerType && !(readerType === "number" && producerType === "integer");
}

export function checkArguments(
  consumerExpectedParams: ToolParameterSchema | undefined,
  providerTool: ToolDescriptor,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const toolName = providerTool.name;
  const isServerExecution = providerTool.executionSide === "backend";

  const providerUnsupportedPath = findUnsupportedConstruct(providerTool.parameters);
  const consumerUnsupportedPath = findUnsupportedConstruct(consumerExpectedParams);
  const unsupportedPath = providerUnsupportedPath ?? consumerUnsupportedPath;

  if (unsupportedPath) {
    diagnostics.push({
      code: "AIK-SCHEMA-001",
      severity: "unknown",
      toolName,
      path: `/parameters${unsupportedPath}`,
      message: `Tool "${toolName}" parameters schema contains unsupported construct at "${unsupportedPath}".`,
    });
    return diagnostics;
  }

  if (!consumerExpectedParams) {
    return diagnostics;
  }

  // Nested object and array arguments are not compared yet. Report them as
  // unknown and keep comparing the other arguments.
  const consumerArgProps = (consumerExpectedParams.properties || {}) as Record<
    string,
    { type?: unknown }
  >;
  const providerArgProps = (providerTool.parameters.properties || {}) as Record<
    string,
    { type?: unknown }
  >;
  for (const [propName, consumerProp] of Object.entries(consumerArgProps)) {
    const providerProp = providerArgProps[propName];
    if (!providerProp) {
      continue;
    }
    const nested = [consumerProp, providerProp].some(
      (prop) => prop && (schemaHasType(prop.type, "object") || schemaHasType(prop.type, "array")),
    );
    if (nested) {
      diagnostics.push({
        code: "AIK-SCHEMA-001",
        severity: "unknown",
        toolName,
        path: `/parameters/properties/${pointerSegment(propName)}`,
        message: `Tool "${toolName}": argument "${propName}" is a nested object or array, which the checker does not compare yet.`,
      });
    }
  }

  // Directional evaluation:
  // When executionSide === "backend", the caller/emitter is the consumer (frontend),
  // and the callee/receptor is the provider (backend).
  // When executionSide === "frontend", the caller/emitter is the provider (backend),
  // and the callee/receptor is the consumer (frontend).
  const emitterParams = isServerExecution ? consumerExpectedParams : providerTool.parameters;
  const receptorParams = isServerExecution ? providerTool.parameters : consumerExpectedParams;
  const emitterSide = isServerExecution ? "consumer" : "provider";
  const receptorSide = isServerExecution ? "provider" : "consumer";

  // 1. Mandatory Arguments (AIK-INPUT-001)
  // Backend tools: the frontend is a reader of the tool arguments. Every
  // argument the UI reads must be required on the provider (covariance).
  // Frontend tools keep contravariance: the backend caller must declare
  // every argument the frontend handler requires.
  if (isServerExecution) {
    const readerRequired = consumerExpectedParams.required || [];
    const producerRequired = new Set(providerTool.parameters.required || []);
    const producerProperties = providerTool.parameters.properties || {};
    for (const reqField of readerRequired) {
      const declared = reqField in producerProperties;
      const guaranteed = producerRequired.has(reqField);
      if (!guaranteed) {
        const detail = declared
          ? "but the provider declares it as optional"
          : "which the provider does not declare";
        diagnostics.push({
          code: "AIK-INPUT-001",
          severity: "error",
          toolName,
          path: `/parameters/required/${reqField}`,
          message: `Tool "${toolName}": consumer reads mandatory argument "${reqField}", ${detail}.`,
        });
      }
    }
  } else {
    const receptorRequired = receptorParams.required || [];
    const emitterProperties = Object.keys(emitterParams.properties || {});
    const emitterRequired = emitterParams.required || [];

    for (const reqField of receptorRequired) {
      if (emitterRequired.includes(reqField)) {
        continue;
      }
      if (emitterProperties.includes(reqField)) {
        // The caller declares the argument but may omit it: a warning, not a failure.
        diagnostics.push({
          code: "AIK-INPUT-001",
          severity: "warning",
          toolName,
          path: `/parameters/required/${reqField}`,
          message: `Tool "${toolName}": ${receptorSide} requires argument "${reqField}", but ${emitterSide} declares it as optional.`,
        });
        continue;
      }
      diagnostics.push({
        code: "AIK-INPUT-001",
        severity: "error",
        toolName,
        path: `/parameters/required/${reqField}`,
        message: `Tool "${toolName}": ${receptorSide} requires mandatory argument "${reqField}", which ${emitterSide} does not declare.`,
      });
    }
  }

  // 2. Enums (AIK-INPUT-002)
  // The value flows from the provider schema to the consumer schema on both
  // execution sides (as for AIK-INPUT-003), so every value the provider allows
  // must be accepted by the consumer. A consumer without an enum accepts any
  // value; a provider without an enum or const can send any value.
  const consumerEnumProps = (consumerExpectedParams.properties || {}) as Record<
    string,
    { enum?: unknown[] }
  >;
  const providerEnumProps = (providerTool.parameters.properties || {}) as Record<
    string,
    { enum?: unknown[]; const?: unknown }
  >;

  for (const [propName, consumerProp] of Object.entries(consumerEnumProps)) {
    if (!Array.isArray(consumerProp.enum)) {
      continue;
    }
    const providerProp = providerEnumProps[propName];
    if (!providerProp) {
      continue;
    }
    const providerValues = Array.isArray(providerProp.enum)
      ? providerProp.enum
      : Object.hasOwn(providerProp, "const")
        ? [providerProp.const]
        : undefined;
    const path = `/parameters/properties/${pointerSegment(propName)}/enum`;
    if (!providerValues) {
      diagnostics.push({
        code: "AIK-INPUT-002",
        severity: "error",
        toolName,
        path,
        message: `Tool "${toolName}": argument "${propName}" enum mismatch. Consumer restricts to enum [${consumerProp.enum.map((v) => JSON.stringify(v)).join(", ")}], but provider does not restrict allowed values.`,
        expected: consumerProp.enum,
      });
      continue;
    }
    const unaccepted = providerValues.filter((value) => !consumerProp.enum?.includes(value));
    if (unaccepted.length > 0) {
      diagnostics.push({
        code: "AIK-INPUT-002",
        severity: "error",
        toolName,
        path,
        message: `Tool "${toolName}": argument "${propName}" enum mismatch. Provider allows value(s) the consumer does not accept: ${unaccepted.map((v) => JSON.stringify(v)).join(", ")}.`,
        expected: consumerProp.enum,
        actual: providerValues,
      });
    }
  }

  // 3. Scalar types (AIK-INPUT-003)
  // Backend tools: the UI reads arguments (covariance). Frontend tools: the
  // backend emits and the frontend receives (contravariance). In both cases
  // the value flows from the provider schema to the consumer schema, so
  // integer is assignable to number and the reverse is not.
  const readerProps = (consumerExpectedParams.properties || {}) as Record<
    string,
    { type?: unknown }
  >;
  const producerProps = (providerTool.parameters.properties || {}) as Record<
    string,
    { type?: unknown }
  >;
  for (const [propName, readerProp] of Object.entries(readerProps)) {
    const producerProp = producerProps[propName];
    if (!producerProp) {
      continue;
    }
    if (scalarsIncompatible(readerProp.type, producerProp.type)) {
      diagnostics.push({
        code: "AIK-INPUT-003",
        severity: "error",
        toolName,
        path: `/parameters/properties/${pointerSegment(propName)}/type`,
        message: `Tool "${toolName}": argument "${propName}" type is incompatible.`,
        expected: readerProp.type,
        actual: producerProp.type,
      });
    }
  }

  return diagnostics;
}
