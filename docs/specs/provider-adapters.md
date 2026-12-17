# Provider adapter contract

A Toolseam adapter maps a framework's tool declarations to a version 1 provider manifest. The caller supplies the tool registry or a snapshot of its declarations and identifies the producer build, protocol profile, and context profile. Export the tools available in that context, including declarations for tools the frontend executes. The adapter reads declarations and converts their schemas. Tool execution, live payload validation, and protocol conformance are outside this contract.

## Output paths

| Path | How to produce the manifest | Existing implementation |
| --- | --- | --- |
| Direct | Assemble `ToolDescriptor` values with `toolFromJsonSchema` and pass them to `createProviderManifest` from `@toolseam/core/builders`. Validate the serialized manifest with `parseProviderManifest` from `@toolseam/core/contracts`. | [Mastra](../../packages/mastra/README.md), [AI SDK](../../packages/ai/README.md) |
| Through the CLI | Write UTF-8 `tools-json` and run `toolseam manifest --from tools-json`. The command fills the manifest metadata and validates the generated JSON before writing it. | [Microsoft Agent Framework (.NET)](../../examples/maf-dotnet/README.md), [Python](../../examples/python/README.md) |

The provider manifest is the shared interface. Serialize it as UTF-8 JSON. Both paths feed the same `toolseam check` command, with consumer expectations authored separately. `schemaVersion` belongs to the manifest format.

## Provider manifest

| Field | Adapter output |
| --- | --- |
| `schemaVersion` | Use `"1.0.0"` by default. The current parser accepts strings matching `^1(?:\.\d+)*$`. |
| `producer` | Object with the string fields `name`, `version`, and `buildId`. Use the supplied identity and preserve the build identifier across repeated exports of the same build. |
| `protocolProfile`, `contextProfile` | Strings identifying the protocol and the tool availability context. `toolseam check` compares each with its counterpart in the consumer expectations. |
| `tools` | Array of tool descriptors with unique, case-sensitive names. Use an empty array for an empty registry or snapshot. |
| `$schema` | Optional string for schema-aware tooling. The provider builder and CLI default to the [published provider schema](../../packages/core/schemas/provider.schema.json). The parser treats it as an annotation. |

Manifest, producer, tool, and `returns` objects have closed field sets. JSON Schema objects inside the tools retain their schema keywords, and legacy documents with an omitted `parameters.type` still validate. New adapter output should include the explicit root type. The published schema validates the document shape; the [parser](../../packages/core/src/contracts/parser.ts) additionally checks that tool names are unique.

The consumer builder defaults to the [published consumer schema](../../packages/core/schemas/consumer.schema.json). Both files are draft-07 and are generated from the [schemas used by the parser](../../packages/core/src/contracts/schemas.ts). After changing those definitions, run `pnpm --filter @toolseam/core generate:schemas`.

### Tool descriptors

| Field | Adapter output |
| --- | --- |
| `name` | Required non-empty string. Preserve the name exposed to callers, including its case. Some registries expose tools under keys that differ from their internal IDs. |
| `executionSide` | Required `"backend"` or `"frontend"`, based on where the application executes the tool. Use the source's documented mapping or an explicit caller setting. A tool executed by the agent and rendered by the UI is `"backend"`. |
| `description` | Optional source description as a string. |
| `parameters` | Required JSON Schema object with root `"type": "object"`. A builder can supply that type when the source declares an object argument mapping without an explicit `type`. |
| `returns` | Required object with `format` set to `"json"`, `"text"`, or `"raw"` for the documented result encoding. Include `schema` when the source or caller supplies a schema for the result at the consumer boundary. |
| `requiresApproval` | Optional boolean. Preserve an explicit approval requirement and document how the source exposes it. The checker treats omission as `false` when the consumer sets `expectedRequiresApproval`. If approval varies by context, a fixed flag requires a policy for the exported context. |

Preserve schema constraints and annotations, including `required`, `enum`, nullability, defaults, and `additionalProperties`. For plain JSON Schema, keep the source dialect and its `$schema` annotation when present. For Standard JSON Schema, use the **input** conversion for `parameters` and the **output** conversion for `returns.schema`. The core `toJsonSchema` helper requests draft-07 and returns a `Result` with conversion errors. A framework can use its own converter, as Mastra does. Standard Schema validation alone supplies no JSON Schema conversion. [Standard JSON Schema helper](../../packages/core/src/standard-schema/to-json-schema.ts) · [Mastra exporter](../../packages/mastra/src/export-provider-manifest.ts)

An adapter may use `{ "type": "object", "properties": {} }` when its source mapping documents missing input schema as a tool with no declared arguments. The schema declares zero properties and permits additional properties. Use `{ "format": "json" }` for a JSON result whose schema is unavailable. A present `returns.schema` must itself be a JSON object and can describe scalar, array, or object results. Boolean root schemas and non-object argument types are outside the descriptor shape. A failed conversion of a supplied schema is an error.

### `tools-json` transport

Write an object with a `tools` array or a bare array. Reuse the descriptor fields above. The CLI also accepts omitted or `null` `parameters` (an open object schema), omitted `returns.format` or `returns` (`"json"`), and `--execution-side` as a fallback for an omitted `executionSide`. An explicit tool execution side takes precedence. For stable exports, include known schema and execution fields in the file.

A `tools-json` wrapper may supply `producer`, `protocolProfile`, `contextProfile`, and `schemaVersion`. CLI flags override the matching producer and profile fields. The final manifest requires all three producer fields, and the CLI defaults the profiles to `ag-ui@0.1` and `default`. Supply explicit profile values when those defaults do not describe the integration. [CLI implementation](../../packages/core/src/cli/commands/manifest.ts)

For example, convert the checked-in .NET export and compare it with its consumer expectations from the repository root using the Toolseam CLI.

```bash
toolseam manifest --from tools-json examples/maf-dotnet/fixtures/tools.json \
  --producer-name maf-agent --producer-version 1.0.0 --build-id local \
  -o toolseam.provider.json
toolseam check --provider toolseam.provider.json \
  --consumer examples/maf-dotnet/fixtures/consumer.json --strict
```

## Failures and limits

- Fail the export on malformed or unsupported declarations, failed schema conversion, duplicate tool names, or missing metadata needed to construct the manifest. Identify the affected tool and field where possible, or the input index if a tool has no usable name. A failed conversion produces no new artifact, including when the error affects one entry in a list.
- A library can reject with an exception or return structured failure, following the host API. `parseProviderManifest` returns `{ ok: false, errors }` for invalid manifest input. The CLI reports invalid input on stderr with exit code `2`. Successful `manifest` invocations exit `0` and emit the generated JSON to stdout or to the requested output file. [CLI manifest implementation](../../packages/core/src/cli/commands/manifest.ts)
- Shape validation and compatibility are distinct operations. Preserve valid schema keywords such as `$ref` even where the checker cannot compare them. The checker compares supported declarations and reports `SEAM-SCHEMA-001` when it encounters an unsupported construct in a comparison. `toolseam check --strict` exits `0` on a pass, `1` on a proved incompatibility, or `2` on inconclusive comparison or invalid input. A proved incompatibility takes precedence when a report also contains inconclusive comparisons. [Compatibility rules](../../packages/core/src/core/compatibility.ts) · [CLI check](../../packages/core/src/cli/commands/check.ts)

## Adapter conformance

For each supported source, document the input shape and supported framework versions, how tool names and execution sides are resolved, what is used for result encoding, and how missing schemas and approval metadata are handled. Conformance applies to the adapter's declared mapping and uses JSON equality, where object key order and formatting are immaterial. Keep array order deterministic for repeated exports of the same input and metadata.

| Case | Expected evidence |
| --- | --- |
| Round trip | Export a representative registry through the public entry point, compare the resulting JSON with the expected manifest, and parse it successfully. Include metadata, a tool selected by its caller-visible name, input and result constraints, and each execution side and approval value the adapter claims to support. |
| Missing result schema | The result retains its declared format and omits `returns.schema`. A supplied schema that fails to convert causes an export failure, with a diagnostic that identifies the tool and affected schema. |
| Invalid or ambiguous declaration | Duplicate names, invalid argument schema shapes, and missing required source fields fail before a new manifest is emitted. Include a valid tool alongside the invalid one to check that the adapter reports failure for the whole export. |
| Consumer compatibility | A matching consumer passes `toolseam check --strict`. Changing a required result field yields exit `1`. A compared schema with an unsupported construct such as `$ref` survives export, then yields `SEAM-SCHEMA-001` and exit `2` for an otherwise matching consumer. |

The [shared conformance corpus](../../packages/core/fixtures/conformance/) contains the expected provider manifests and consumer expectations. [Mastra tests](../../packages/mastra/tests/conformance-corpus.test.ts) and [AI SDK tests](../../packages/ai/tests/conformance-corpus.test.ts) exercise the direct path. [.NET tests](../../examples/maf-dotnet/ToolseamToolsExport.Tests/ProviderConformanceTests.cs) and [Python tests](../../examples/python/tests/test_export.py) generate fresh `tools-json` and run the built CLI against the same expected manifests. Mastra and AI SDK registry keys are unique by construction, so the .NET, Python, and CLI paths cover duplicates. Approval stays in the adapter-specific tests ([Mastra](../../packages/mastra/tests/export-provider-manifest.test.ts), [AI SDK](../../packages/ai/tests/export-provider-manifest.test.ts), [Python](../../examples/python/tests/test_export.py)) because the .NET example has no approval mapping.
