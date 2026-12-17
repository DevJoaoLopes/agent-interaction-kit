"""Export Python tool declarations to Toolseam's generic tools-json format.

The output feeds `toolseam manifest --from tools-json`, which fills manifest
metadata, defaults `$schema` to the published provider schema, and validates
the generated provider manifest.
"""

from __future__ import annotations

import json
import os
import stat
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable, Mapping

ExecutionSide = str
ReturnFormat = str

_EXECUTION_SIDES = frozenset({"backend", "frontend"})
_RETURN_FORMATS = frozenset({"json", "text", "raw"})


@dataclass(frozen=True)
class ToolDeclaration:
    """Minimal declaration of a Python agent tool for Toolseam export."""

    name: str
    description: str | None = None
    parameters: Mapping[str, Any] | None = None
    returns_format: ReturnFormat = "json"
    returns_schema: Mapping[str, Any] | None = None
    execution_side: ExecutionSide | None = None
    handler: Callable[..., Any] | None = None
    requires_approval: bool = False


def _normalize_schema(value: Any, name: str, field: str) -> dict[str, Any]:
    if not isinstance(value, Mapping):
        raise TypeError(f'Tool "{name}" {field} must be a JSON Schema object.')

    schema = dict(value)
    # Match the provider manifest's root schema checks and retain other keywords.
    if "properties" in schema:
        properties = schema["properties"]
        if not isinstance(properties, Mapping):
            raise TypeError(f'Tool "{name}" {field}.properties must be an object.')
        schema["properties"] = dict(properties)
    if "required" in schema:
        required = schema["required"]
        if not isinstance(required, (list, tuple)) or not all(
            isinstance(item, str) for item in required
        ):
            raise TypeError(f'Tool "{name}" {field}.required must be an array of strings.')
    return schema


def _normalize_tool(raw: ToolDeclaration | Mapping[str, Any], index: int) -> dict[str, Any]:
    if isinstance(raw, ToolDeclaration):
        name = raw.name
        description = raw.description
        parameters = raw.parameters
        returns_format = raw.returns_format
        returns_schema = raw.returns_schema
        execution_side = raw.execution_side
        handler = raw.handler
        requires_approval = raw.requires_approval
    elif isinstance(raw, Mapping):
        name = raw.get("name")
        description = raw.get("description")
        parameters = raw.get("parameters")
        returns_format = raw.get("returns_format", "json")
        returns_schema = raw.get("returns_schema")
        execution_side = raw.get("execution_side")
        handler = raw.get("handler")
        requires_approval = raw.get("requires_approval", False)
    else:
        raise TypeError(
            f"tools[{index}] must be a ToolDeclaration or mapping, got {type(raw).__name__}."
        )

    if not isinstance(name, str) or name == "":
        raise ValueError(f"tools[{index}] needs a non-empty string name.")

    if description is not None and not isinstance(description, str):
        raise TypeError(f'Tool "{name}" description must be a string when provided.')

    if handler is not None and not callable(handler):
        raise TypeError(f'Tool "{name}" handler must be callable when provided.')

    if execution_side is not None:
        if not isinstance(execution_side, str) or execution_side not in _EXECUTION_SIDES:
            raise ValueError(
                f'Tool "{name}" execution_side must be "backend" or "frontend", got {execution_side!r}.'
            )
        resolved_side = execution_side
    else:
        resolved_side = "backend" if callable(handler) else "frontend"

    if parameters is None:
        raise ValueError(
            f'Tool "{name}" requires an explicit parameters schema, even for zero arguments.'
        )

    resolved_parameters = _normalize_schema(parameters, name, "parameters")
    param_type = resolved_parameters.setdefault("type", "object")
    if param_type != "object":
        raise ValueError(f'Tool "{name}" parameters.type must be "object", got {param_type!r}.')

    if not isinstance(returns_format, str) or returns_format not in _RETURN_FORMATS:
        raise ValueError(
            f'Tool "{name}" returns_format must be one of "json", "text", or "raw" (got {returns_format!r}).'
        )

    returns_payload: dict[str, Any] = {"format": returns_format}
    if returns_schema is not None:
        returns_payload["schema"] = _normalize_schema(returns_schema, name, "returns.schema")

    if not isinstance(requires_approval, bool):
        raise TypeError(f'Tool "{name}" requires_approval must be a boolean.')

    descriptor: dict[str, Any] = {"name": name}
    if description:
        descriptor["description"] = description
    descriptor["executionSide"] = resolved_side
    descriptor["parameters"] = resolved_parameters
    descriptor["returns"] = returns_payload
    if requires_approval:
        descriptor["requiresApproval"] = True
    return descriptor


def export_tools_payload(
    tools: Iterable[ToolDeclaration | Mapping[str, Any]],
) -> dict[str, list[dict[str, Any]]]:
    """Validate and convert an iterable of tool declarations into a tools-json payload."""
    if isinstance(tools, (str, bytes, Mapping)):
        raise TypeError("tools must be an iterable of ToolDeclaration or mapping entries.")

    seen_names: set[str] = set()
    descriptors: list[dict[str, Any]] = []
    for index, raw in enumerate(tools):
        descriptor = _normalize_tool(raw, index)
        name = descriptor["name"]
        if name in seen_names:
            raise ValueError(f'Duplicate tool name "{name}".')
        seen_names.add(name)
        descriptors.append(descriptor)
    return {"tools": descriptors}


def _encode_json(value: Any) -> bytes:
    text = json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False) + "\n"
    return text.encode("utf-8")


def _encode_tools_json(tools: Iterable[ToolDeclaration | Mapping[str, Any]]) -> bytes:
    payload = export_tools_payload(tools)
    try:
        return _encode_json(payload)
    except (TypeError, ValueError):
        # Retry by field only on failure so the encoder can identify the declaration.
        for tool in payload["tools"]:
            fields = {
                "name": tool["name"],
                "description": tool.get("description"),
                "parameters": tool["parameters"],
                "returns.schema": tool["returns"].get("schema"),
            }
            for field, value in fields.items():
                try:
                    _encode_json(value)
                except (TypeError, ValueError) as error:
                    name = json.dumps(tool["name"])
                    raise ValueError(
                        f"Tool {name} {field} cannot be encoded as UTF-8 JSON: {error}"
                    ) from error
        raise


def export_tools_json(tools: Iterable[ToolDeclaration | Mapping[str, Any]]) -> str:
    """Serialize validated tool declarations to deterministic UTF-8 tools-json."""
    return _encode_tools_json(tools).decode("utf-8")


def export_tools_json_file(
    tools: Iterable[ToolDeclaration | Mapping[str, Any]],
    output_path: str | Path,
) -> Path:
    """Validate and encode every declaration before atomically replacing the export."""
    encoded = _encode_tools_json(tools)
    destination = Path(output_path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    target = destination.resolve()
    try:
        target_stat = target.stat()
    except FileNotFoundError:
        target_stat = None
    if target_stat is not None and not stat.S_ISREG(target_stat.st_mode):
        raise OSError(f"Export destination must be a regular file: {destination}")

    temp_file = tempfile.NamedTemporaryFile(
        mode="wb", dir=target.parent, prefix=".toolseam-", delete=False
    )
    temp_path = Path(temp_file.name)
    try:
        with temp_file:
            temp_file.write(encoded)
            if target_stat is not None and os.name == "posix":
                descriptor = temp_file.fileno()
                staged_stat = os.fstat(descriptor)
                owner = target_stat.st_uid if staged_stat.st_uid != target_stat.st_uid else -1
                group = target_stat.st_gid if staged_stat.st_gid != target_stat.st_gid else -1
                if owner != -1 or group != -1:
                    temp_file.flush()
                    os.fchown(descriptor, owner, group)
        if target_stat is not None:
            temp_path.chmod(target_stat.st_mode & 0o777)
        temp_path.replace(target)
    except BaseException:
        temp_path.unlink(missing_ok=True)
        raise
    return destination


def sample_tools() -> list[ToolDeclaration]:
    """Representative Python tools covering backend, missing result schema, and frontend approval."""
    return [
        ToolDeclaration(
            name="getWeather",
            description="Get the current weather for a city.",
            execution_side="backend",
            parameters={
                "type": "object",
                "properties": {
                    "city": {"type": "string", "description": "City name."},
                    "unit": {
                        "type": "string",
                        "enum": ["Celsius", "Fahrenheit"],
                        "default": "Celsius",
                    },
                    "days": {
                        "type": ["integer", "null"],
                        "default": None,
                        "description": "Forecast horizon in days.",
                    },
                },
                "required": ["city"],
            },
            returns_schema={
                "type": "object",
                "properties": {
                    "city": {"type": "string"},
                    "temperature": {"type": "number"},
                    "unit": {"type": "string", "enum": ["Celsius", "Fahrenheit"]},
                    "note": {"type": ["string", "null"]},
                },
                "required": ["city", "temperature", "unit", "note"],
            },
        ),
        ToolDeclaration(
            name="trackEvent",
            description="Record an analytics event.",
            execution_side="backend",
            parameters={
                "type": "object",
                "properties": {"name": {"type": "string", "description": "Event name."}},
                "required": ["name"],
            },
            returns_schema=None,
        ),
        ToolDeclaration(
            name="confirmBooking",
            description="Ask the user to confirm a booking.",
            execution_side="frontend",
            requires_approval=True,
            parameters={
                "type": "object",
                "properties": {
                    "bookingId": {"type": "string", "description": "Booking id."},
                    "note": {
                        "type": ["string", "null"],
                        "default": None,
                        "description": "Optional note shown to the user.",
                    },
                },
                "required": ["bookingId"],
            },
            returns_schema={
                "type": "object",
                "properties": {
                    "confirmed": {"type": "boolean"},
                    "reason": {"type": ["string", "null"]},
                },
                "required": ["confirmed", "reason"],
            },
        ),
    ]


def main(argv: list[str]) -> int:
    if len(argv) > 2:
        print("Usage: python3 toolseam_export.py [output-path]", file=sys.stderr)
        return 2
    if len(argv) == 2:
        export_tools_json_file(sample_tools(), argv[1])
    else:
        sys.stdout.write(export_tools_json(sample_tools()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
