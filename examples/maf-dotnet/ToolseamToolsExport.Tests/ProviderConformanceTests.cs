using System.Diagnostics;
using System.Text.Json;
using Microsoft.Extensions.AI;
using Xunit;

namespace ToolseamToolsExport.Tests;

public class ProviderConformanceTests
{
    [Theory]
    [InlineData("round-trip", 0)]
    [InlineData("missing-result-schema", null)]
    [InlineData("consumer-pass", 0)]
    [InlineData("consumer-incompatible", 1, "SEAM-RESULT-003")]
    [InlineData("consumer-inconclusive", 2, "SEAM-SCHEMA-001")]
    public async Task Exported_tools_reach_the_shared_manifest(
        string scenario, int? checkExit, string? diagnosticCode = null)
    {
        var core = FindCoreDirectory();
        var fixture = Path.Combine(core, "fixtures", "conformance", scenario);
        var cli = Path.Combine(core, "dist", "bin", "toolseam.js");
        Assert.True(File.Exists(cli), "Build the Toolseam CLI from the repo root with pnpm build:core.");

        var sample = SampleTools.Create().ToDictionary(tool => tool.Name);
        var booking = (AIFunctionDeclaration)sample["confirmBooking"];
        AITool[] tools = scenario switch
        {
            "round-trip" => [sample["getWeather"], booking],
            "missing-result-schema" => [sample["trackEvent"]],
            "consumer-pass" or "consumer-incompatible" => [booking],
            "consumer-inconclusive" =>
            [
                AIFunctionFactory.CreateDeclaration(booking.Name, booking.Description, booking.JsonSchema,
                    ParseSchema("""
                    {
                      "type": "object",
                      "properties": {
                        "confirmed": { "$ref": "#/definitions/confirmation" },
                        "reason": { "type": ["string", "null"] }
                      },
                      "required": ["confirmed", "reason"],
                      "definitions": { "confirmation": { "type": "boolean" } }
                    }
                    """))
            ],
            _ => throw new ArgumentException($"Unknown conformance case: {scenario}")
        };

        var dir = Directory.CreateTempSubdirectory("toolseam-conformance-");
        try
        {
            var transport = Path.Combine(dir.FullName, "tools.json");
            var provider = Path.Combine(dir.FullName, "provider.json");
            File.WriteAllText(transport, ToolsJsonExporter.Export(tools));

            await RunCli(cli, 0, "manifest", "--from", "tools-json", transport,
                "--producer-name", "corpus", "--producer-version", "1.0.0", "--build-id", "corpus",
                "--protocol-profile", "ag-ui@0.1", "--context-profile", "default", "-o", provider);
            var expected = File.ReadAllText(Path.Combine(fixture, "expected.provider.json"));
            var actual = File.ReadAllText(provider);
            Assert.True(JsonElement.DeepEquals(ParseSchema(expected), ParseSchema(actual)),
                $"Expected:\n{expected}\nActual:\n{actual}");

            if (checkExit is int exit)
            {
                var stdout = await RunCli(cli, exit, "check", "--provider", provider,
                    "--consumer", Path.Combine(fixture, "consumer.json"), "--strict", "--format", "json");
                var diagnostics = ParseSchema(stdout).GetProperty("diagnostics").EnumerateArray();
                if (diagnosticCode is null)
                {
                    Assert.Empty(diagnostics);
                }
                else
                {
                    Assert.Equal(diagnosticCode, Assert.Single(diagnostics).GetProperty("code").GetString());
                }
            }
        }
        finally
        {
            dir.Delete(recursive: true);
        }
    }

    [Theory]
    [InlineData("duplicate", "confirmBooking", "duplicate")]
    [InlineData("invalid-parameters", "badArguments", "parameters")]
    [InlineData("missing-name", "tools[1]", "name")]
    [InlineData("unsupported-tool", "HostedWebSearchTool", "JSON Schema")]
    [InlineData("invalid-result", "badResult", "result")]
    public void Invalid_declaration_prevents_the_entire_export(string variant, string name, string field)
    {
        var booking = SampleTools.Create().Single(tool => tool.Name == "confirmBooking");
        var arguments = ParseSchema("""{ "type": "object" }""");
        AITool invalid = variant switch
        {
            "duplicate" => booking,
            "invalid-parameters" => AIFunctionFactory.CreateDeclaration("badArguments", "", ParseSchema("""
                { "type": "array", "items": { "type": "string" } }
                """)),
            "missing-name" => new BlankNameDeclaration(arguments),
            "unsupported-tool" => new HostedWebSearchTool(),
            "invalid-result" => AIFunctionFactory.CreateDeclaration("badResult", "", arguments, ParseSchema("false")),
            _ => throw new ArgumentException($"Unknown invalid declaration: {variant}")
        };

        var dir = Directory.CreateTempSubdirectory("toolseam-conformance-");
        try
        {
            var output = Path.Combine(dir.FullName, "tools.json");
            var error = Assert.Throws<ArgumentException>(() =>
                File.WriteAllText(output, ToolsJsonExporter.Export([booking, invalid])));
            Assert.Contains(name, error.Message, StringComparison.Ordinal);
            Assert.Contains(field, error.Message, StringComparison.OrdinalIgnoreCase);
            Assert.False(File.Exists(output));
        }
        finally
        {
            dir.Delete(recursive: true);
        }
    }

    private sealed class BlankNameDeclaration(JsonElement parameters) : AIFunctionDeclaration
    {
        public override string Name => "";
        public override JsonElement JsonSchema => parameters;
    }

    private static JsonElement ParseSchema(string json)
    {
        using var document = JsonDocument.Parse(json);
        return document.RootElement.Clone();
    }

    private static string FindCoreDirectory()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var core = Path.Combine(dir.FullName, "packages", "core");
            if (Directory.Exists(Path.Combine(core, "fixtures", "conformance"))) return core;
        }
        throw new DirectoryNotFoundException("Could not find packages/core/fixtures/conformance.");
    }

    private static async Task<string> RunCli(string cli, int expectedExit, params string[] args)
    {
        var startInfo = new ProcessStartInfo("node")
        {
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        startInfo.ArgumentList.Add(cli);
        foreach (var arg in args) startInfo.ArgumentList.Add(arg);
        using var process = Process.Start(startInfo)!;
        var stdout = process.StandardOutput.ReadToEndAsync();
        var stderr = process.StandardError.ReadToEndAsync();
        await process.WaitForExitAsync();
        var output = await stdout;
        var errors = await stderr;
        Assert.True(process.ExitCode == expectedExit,
            $"toolseam {args[0]} exited {process.ExitCode}, expected {expectedExit}.\n{errors}{output}");
        return output;
    }
}
