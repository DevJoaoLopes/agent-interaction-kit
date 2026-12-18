# @toolseam/core

> **Consumer-driven contract tests for the tools between an AI agent and the UI that executes or renders them.**
> Runs in CI and works for agents written in any language or framework.

[![CI](https://github.com/DevJoaoLopes/toolseam/actions/workflows/ci.yml/badge.svg)](https://github.com/DevJoaoLopes/toolseam/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/DevJoaoLopes/toolseam/blob/main/LICENSE)

The backend agent (Mastra, Microsoft Agent Framework, …) and the frontend (AG-UI, CopilotKit) evolve independently. When a tool's arguments or result change, the stream still answers HTTP 200 and the UI breaks silently. Toolseam applies consumer-driven contracts to agent tools: the backend publishes `toolseam.provider.json`, the frontend publishes `toolseam.consumer.json`, and `toolseam check` compares them in CI.

This package contains the `toolseam` CLI and the library (parsers, compatibility engine, reporters, manifest builders, `defineToolContract`, Standard JSON Schema and AG-UI helpers). The full documentation is in the **[project README](https://github.com/DevJoaoLopes/toolseam#readme)**.

## Install

Requires Node.js 22.12 or later. Install the published `1.0.0-beta.1` prerelease as an exact development dependency:

```bash
npm install --save-dev --save-exact @toolseam/core@1.0.0-beta.1
npx --no-install toolseam --version
```

The CLI should report `1.0.0-beta.1`. Use this exact pin for reproducible installs, or explicitly select `@toolseam/core@next` to try the current beta. Avoid relying on `latest`: npm can assign it to the first published version even when that version is a prerelease.

## Check

```json
{
  "scripts": {
    "test:contracts": "toolseam check --provider toolseam.provider.json --consumer toolseam.consumer.json --strict"
  }
}
```

```bash
npx --no-install toolseam check --provider toolseam.provider.json --consumer toolseam.consumer.json --strict
```

Keep `--no-install`: without it, if this package is not installed, `npx` fetches the unscoped `toolseam` package from npm, which this project does not publish.

```text
✔ Toolseam Check Passed: all tools compatible (context: "default")
```

| Exit | Meaning |
| :---: | :--- |
| `0` | Compatible within the supported checks |
| `1` | Breaking contract change |
| `2` | Invalid input, or (with `--strict`) a schema Toolseam cannot compare |

## Generate the manifests

- **Frontend:** `defineToolContract` (from `@toolseam/core/builders`) declares a tool once from a Zod 4 or other Standard JSON Schema; spread `tool` into CopilotKit and put `requirement` in `toolseam.consumer.json`.
- **Mastra backend:** `exportProviderManifest` from [`@toolseam/mastra`](https://www.npmjs.com/package/@toolseam/mastra).
- **.NET or any other backend:** export the tools as JSON and run `toolseam manifest --from tools-json`; for what the frontend really sends, `toolseam manifest --from ag-ui`.

For a complete walkthrough (Mastra or .NET backend, CopilotKit frontend, `toolseam check` in CI), see the [end-to-end guide](https://github.com/DevJoaoLopes/toolseam/blob/main/docs/guides/end-to-end.md).

## Reference

- [Who it is for, when not to use it, and limits](https://github.com/DevJoaoLopes/toolseam#-who-it-is-for)
- [CLI reference and exit codes](https://github.com/DevJoaoLopes/toolseam#%EF%B8%8F-cli-reference)
- [Diagnostic codes](https://github.com/DevJoaoLopes/toolseam#-diagnostic-codes)
- [Programmatic API](https://github.com/DevJoaoLopes/toolseam#-programmatic-api)
- [Microsoft Agent Framework (.NET) example](https://github.com/DevJoaoLopes/toolseam/tree/main/examples/maf-dotnet)
- [Security policy](https://github.com/DevJoaoLopes/toolseam/blob/main/SECURITY.md)

## License

[MIT](https://github.com/DevJoaoLopes/toolseam/blob/main/LICENSE)
