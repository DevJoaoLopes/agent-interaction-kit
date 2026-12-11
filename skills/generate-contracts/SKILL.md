---
name: generate-contracts
description: Generates or updates Toolseam contract manifests (toolseam.provider.json and toolseam.consumer.json) for .NET MAF or Mastra backends and React / CopilotKit frontends, preferring the Toolseam generators over hand-written JSON.
---

# Generate Toolseam Contracts

This skill tells an AI coding agent how to produce accurate Toolseam manifests for an application. Generate the manifests from code whenever a generator exists; write JSON by hand only as a last resort.

## 1. When to Use
- When introducing a new tool in the backend agent.
- When changing parameters or return types of an existing tool.
- When building frontend UI components that register frontend tools or render tool results.
- Before committing or opening a PR, to keep the contracts in sync with the code.

## 2. Provider manifest (backend)

### Mastra (TypeScript)
Use `exportProviderManifest` from `@toolseam/mastra`. It reads the agent's tools: a tool with `execute` becomes a `backend` tool, a tool without `execute` becomes a `frontend` tool, and `requireApproval` becomes `requiresApproval`.

```typescript
import { exportProviderManifest } from "@toolseam/mastra";

const manifest = await exportProviderManifest({
  agent,
  producer: { name: "backend", version: "1.0.0", buildId: process.env.GIT_SHA || "local" },
  protocolProfile: "ag-ui@0.1",
  contextProfile: "default",
});
```

Write `manifest` to `toolseam.provider.json` from a script that CI runs.

### Microsoft Agent Framework (.NET)
Tools are `AIFunction`s created with `AIFunctionFactory.Create` (or other `AIFunctionDeclaration`s). Do not hand-copy their schemas. Follow [`examples/maf-dotnet`](../../examples/maf-dotnet): the exporter writes each tool's name, description, argument JSON Schema and return JSON Schema to a tools-json file, and the CLI turns it into a manifest:

```bash
toolseam manifest --from tools-json tools.json \
  --producer-name booking-agent --producer-version 1.0.0 --build-id "$GIT_SHA" \
  -o toolseam.provider.json
```

### Any other stack
Export the tool list as tools-json (an array of `{ name, description?, executionSide, parameters, returns?, requiresApproval? }`) and run `toolseam manifest --from tools-json`. To check what the frontend really sends, capture an AG-UI `RunAgentInput` and run `toolseam manifest --from ag-ui`.

## 3. Consumer expectations (frontend)

### React / CopilotKit
Declare each tool once with `defineToolContract` from `@toolseam/core/builders`. Spread `tool` into CopilotKit v2 `useFrontendTool` (or `useRenderTool` for a backend tool the UI renders, with `executionSide: "backend"`), and collect `requirement` with `createConsumerExpectations`:

```typescript
import { createConsumerExpectations, defineToolContract } from "@toolseam/core/builders";
import { z } from "zod";

export const getWeather = defineToolContract({
  name: "getWeather",
  parameters: z.object({ city: z.string() }),
  returns: z.object({ temperature: z.number() }),
});

export const consumer = createConsumerExpectations({
  consumer: { name: "web", version: "1.0.0", buildId: process.env.GIT_SHA || "local" },
  protocolProfile: "ag-ui@0.1",
  contextProfile: "default",
  requires: [getWeather.requirement],
});
```

Write `consumer` to `toolseam.consumer.json` from a script that CI runs.

### When a tool has no schema in code
Only then write the requirement by hand. Read the component that renders the result to find the fields it reads (CopilotKit passes `result` to `render` as a string; follow the `JSON.parse`), and list only those fields under `expectedReturns.schema.required`.

## 4. Validation
After generating the manifests, run:

```bash
npx --no-install toolseam check --provider ./path/to/toolseam.provider.json --consumer ./path/to/toolseam.consumer.json --strict
```

Exit code `0` means compatible. `1` is a breaking change; fix the code or the contract. `2` is invalid input or, with `--strict`, a schema Toolseam cannot compare (`SEAM-SCHEMA-001`). Do not drop `--strict` to make the check pass.
