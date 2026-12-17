"""Export Python tool declarations to Toolseam's generic tools-json format.

The output feeds `toolseam manifest --from tools-json`, which fills manifest
metadata, defaults `$schema` to the published provider schema, and validates
the generated provider manifest.
"""

from __future__ import annotations

import json
import sys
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


def _is_schema_mapping(value: Any) -> bool:
    return isinstance(value, Mapping)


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

    if parameters is None and handler is None:
        raise ValueError(
            f'Tool "{name}" has neither handler nor parameters, so Toolseam cannot describe it.'
        )

    if parameters is None:
        resolved_parameters: dict[str, Any] = {"type": "object", "properties": {}}
    else:
        if not _is_schema_mapping(parameters):
            raise TypeError(f'Tool "{name}" parameters must be a JSON Schema object.')
        param_type = parameters.get("type")
        if param_type is not None and param_type != "object":
            raise ValueError(
                f'Tool "{name}" parameters must describe object arguments (got type={param_type!r}).'
            )
        resolved_parameters = dict(parameters)

    if not isinstance(returns_format, str) or returns_format not in _RETURN_FORMATS:
        raise ValueError(
            f'Tool "{name}" returns_format must be one of "json", "text", or "raw" (got {returns_format!r}).'
        )

    returns_payload: dict[str, Any] = {"format": returns_format}
    if returns_schema is not None:
        if not _is_schema_mapping(returns_schema):
            raise TypeError(f'Tool "{name}" returns_schema must be a JSON Schema object.')
        returns_payload["schema"] = dict(returns_schema)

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


def export_tools_json(tools: Iterable[ToolDeclaration | Mapping[str, Any]]) -> str:
    """Serialize validated tool declarations to deterministic UTF-8 tools-json."""
    payload = export_tools_payload(tools)
    return json.dumps(payload, indent=2, ensure_ascii=False) + "\n"


def export_tools_json_file(
    tools: Iterable[ToolDeclaration | Mapping[str, Any]],
    output_path: str | Path,
) -> Path:
    """Validate and write tools-json to disk only after every declaration succeeds."""
    serialized = export_tools_json(tools)
    destination = Path(output_path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(serialized, encoding="utf-8")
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
