# @toolseam/ai

Export a [Toolseam](https://github.com/DevJoaoLopes/toolseam) provider manifest (`toolseam.provider.json`) from AI SDK `tool()` definitions (including Cloudflare Agents and other runtimes using the `ai` package), so `toolseam check` can compare it with what the UI expects.

Requires `ai` (`^6.0.0 || ^7.0.0`) and Node.js 22.12 or later.

```typescript
import { writeFile } from "node:fs/promises";
import { tool } from "ai";
import { z } from "zod";
import { exportProviderManifestFromTools } from "@toolseam/ai";

const tools = {
  getWeather: tool({
    description: "Get the weather for a city",
    inputSchema: z.object({ city: z.string() }),
    outputSchema: z.object({ temperature: z.number() }),
    execute: async ({ city }) => ({ temperature: city ? 21 : 0 }),
  }),
  confirmBooking: tool({
    description: "Ask the user to confirm a booking",
    inputSchema: z.object({ bookingId: z.string() }),
  }),
};

const manifest = await exportProviderManifestFromTools({
  tools,
  producer: { name: "weather-agent", version: "1.0.0", buildId: process.env.GITHUB_SHA ?? "local" },
  protocolProfile: "ag-ui@0.1",
  contextProfile: "default",
});

await writeFile("toolseam.provider.json", `${JSON.stringify(manifest, null, 2)}\n`);
```

Then run `toolseam check --provider toolseam.provider.json --consumer toolseam.consumer.json --strict` in CI.

## How tools are mapped

- The tool name is the key in the `tools` record (what the model sees).
- `inputSchema` becomes `parameters`. Standard JSON Schemas (such as Zod v4) are converted with `io: "input"` targeting draft-07; `jsonSchema()` and `zodSchema()` wrappers from `ai` are resolved through `asSchema()`. Omitting `inputSchema` on a backend tool produces `{ type: "object", properties: {} }`.
- `outputSchema` becomes `returns.schema` (converted with `io: "output"` for Standard JSON Schemas). Without `outputSchema`, `returns` is `{ format: "json" }` with no schema.
- A tool with `execute` is a `backend` tool. A tool without `execute` (executed by the client or frontend) is a `frontend` tool.
- `needsApproval: true` becomes `requiresApproval: true`. Conditional `needsApproval` functions depend on runtime inputs and are omitted from static export.
- Unsupported schemas, failed conversions, non-object argument roots, or tools with neither `execute` nor `inputSchema` reject with a `TypeError` naming the tool.

## License

MIT
