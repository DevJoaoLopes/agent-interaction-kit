using System.Text;
using System.Text.Json;
using Microsoft.Extensions.AI;

namespace ToolseamToolsExport;

/// <summary>
/// Serializes the tools of a Microsoft Agent Framework agent (any <see cref="AITool"/> list, such as
/// <c>ChatClientAgent</c> tools or <c>ChatOptions.Tools</c>) to the generic tools-json format read by
/// <c>toolseam manifest --from tools-json</c>.
/// </summary>
public static class ToolsJsonExporter
{
    private static readonly JsonWriterOptions WriterOptions = new()
    {
        Indented = true,
        NewLine = "\n",
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    /// <summary>
    /// An invocable <see cref="AIFunction"/> runs on the backend. A declaration-only
    /// <see cref="AIFunctionDeclaration"/> (for example from <c>AsDeclarationOnly()</c>) is a tool the client runs.
    /// </summary>
    public static string Export(IEnumerable<AITool> tools)
    {
        ArgumentNullException.ThrowIfNull(tools);

        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream, WriterOptions))
        {
            writer.WriteStartObject();
            writer.WriteStartArray("tools");
            var names = new HashSet<string>(StringComparer.Ordinal);
            var index = 0;
            foreach (var tool in tools)
            {
                WriteTool(writer, tool, names, index++);
            }
            writer.WriteEndArray();
            writer.WriteEndObject();
        }
        return Encoding.UTF8.GetString(stream.ToArray()) + "\n";
    }

    private static void WriteTool(Utf8JsonWriter writer, AITool tool, HashSet<string> names, int index)
    {
        if (tool is null)
        {
            throw new ArgumentException($"tools[{index}] must not be null.", nameof(tool));
        }

        if (tool is not AIFunctionDeclaration declaration)
        {
            throw new ArgumentException(
                $"Tool \"{tool.Name}\" is a {tool.GetType().Name}, which has no JSON Schema. Only AIFunction and AIFunctionDeclaration tools can be exported.",
                nameof(tool));
        }

        var name = declaration.Name;
        if (string.IsNullOrEmpty(name))
        {
            throw new ArgumentException($"tools[{index}] needs a non-empty name.", nameof(tool));
        }
        if (!names.Add(name))
        {
            throw new ArgumentException($"Duplicate tool name \"{name}\".", nameof(tool));
        }

        var parameters = declaration.JsonSchema;
        if (parameters.ValueKind != JsonValueKind.Object ||
            (parameters.TryGetProperty("type", out var type) &&
                (type.ValueKind != JsonValueKind.String || type.GetString() != "object")))
        {
            throw new ArgumentException($"Tool \"{name}\" parameters must describe object arguments.", nameof(tool));
        }
        var result = declaration.ReturnJsonSchema;
        if (result is { ValueKind: not JsonValueKind.Object })
        {
            throw new ArgumentException($"Tool \"{name}\" result schema must be a JSON object.", nameof(tool));
        }

        writer.WriteStartObject();
        writer.WriteString("name", name);
        if (!string.IsNullOrEmpty(declaration.Description))
        {
            writer.WriteString("description", declaration.Description);
        }
        writer.WriteString("executionSide", tool is AIFunction ? "backend" : "frontend");
        writer.WritePropertyName("parameters");
        parameters.WriteTo(writer);
        writer.WriteStartObject("returns");
        writer.WriteString("format", "json");
        if (result is { } returnSchema)
        {
            writer.WritePropertyName("schema");
            returnSchema.WriteTo(writer);
        }
        writer.WriteEndObject();
        writer.WriteEndObject();
    }
}
