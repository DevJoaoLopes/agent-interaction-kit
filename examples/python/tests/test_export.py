from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

PYTHON_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = PYTHON_DIR.parent.parent
CONFORMANCE_DIR = REPO_ROOT / "packages" / "core" / "fixtures" / "conformance"
CLI_PATH = REPO_ROOT / "packages" / "core" / "dist" / "bin" / "toolseam.js"
FIXTURES_DIR = PYTHON_DIR / "fixtures"

sys.path.insert(0, str(PYTHON_DIR))

from toolseam_export import (  # noqa: E402
    ToolDeclaration,
    export_tools_json,
    export_tools_json_file,
    export_tools_payload,
    sample_tools,
)


def corpus_weather_tool() -> ToolDeclaration:
    return ToolDeclaration(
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
    )


def corpus_booking_tool(use_reference: bool = False) -> ToolDeclaration:
    result_schema: dict[str, object] = {
        "type": "object",
        "properties": {
            "confirmed": (
                {"$ref": "#/definitions/confirmation"} if use_reference else {"type": "boolean"}
            ),
            "reason": {"type": ["string", "null"]},
        },
        "required": ["confirmed", "reason"],
    }
    if use_reference:
        result_schema["definitions"] = {"confirmation": {"type": "boolean"}}
    return ToolDeclaration(
        name="confirmBooking",
        description="Ask the user to confirm a booking.",
        execution_side="frontend",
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
        returns_schema=result_schema,
    )


def corpus_track_event_tool() -> ToolDeclaration:
    return ToolDeclaration(
        name="trackEvent",
        description="Record an analytics event.",
        execution_side="backend",
        parameters={
            "type": "object",
            "properties": {"name": {"type": "string", "description": "Event name."}},
            "required": ["name"],
        },
        returns_schema=None,
    )


class ToolseamPythonExporterTests(unittest.TestCase):
    def _target_with_distinct_group(self, directory: Path) -> Path:
        target = directory / "tools.json"
        target.write_bytes(b'{"tools":[]}')
        target.chmod(0o640)
        default_group = target.stat().st_gid
        groups = {os.getegid(), *os.getgroups()} - {default_group}
        for group in sorted(groups):
            try:
                os.chown(target, -1, group)
            except PermissionError:
                continue
            if target.stat().st_gid == group:
                return target
        self.skipTest("no usable group different from the default file group")

    def test_sample_tools_payload_and_fixture_match(self) -> None:
        payload = export_tools_payload(sample_tools())
        self.assertIn("tools", payload)
        names = [tool["name"] for tool in payload["tools"]]
        self.assertEqual(names, ["getWeather", "trackEvent", "confirmBooking"])
        self.assertEqual(payload["tools"][0]["executionSide"], "backend")
        self.assertEqual(payload["tools"][1]["returns"], {"format": "json"})
        self.assertNotIn("schema", payload["tools"][1]["returns"])
        self.assertEqual(payload["tools"][2]["executionSide"], "frontend")
        self.assertTrue(payload["tools"][2]["requiresApproval"])

        expected_tools_json = (FIXTURES_DIR / "tools.json").read_text(encoding="utf-8")
        self.assertEqual(export_tools_json(sample_tools()), expected_tools_json)

    def test_accepts_callable_handler_and_dict_declarations(self) -> None:
        def search_docs(query: str) -> dict[str, object]:
            return {"query": query}

        payload = export_tools_payload(
            [
                ToolDeclaration(
                    name="searchDocs",
                    description="Search documentation.",
                    handler=search_docs,
                    parameters={
                        "type": "object",
                        "properties": {"query": {"type": "string"}},
                        "required": ["query"],
                    },
                ),
                {
                    "name": "askUser",
                    "description": "Prompt the user in the UI.",
                    "parameters": {
                        "type": "object",
                        "properties": {"prompt": {"type": "string"}},
                        "required": ["prompt"],
                    },
                },
            ]
        )
        self.assertEqual(payload["tools"][0]["executionSide"], "backend")
        self.assertEqual(payload["tools"][1]["executionSide"], "frontend")

    def test_callable_requires_an_explicit_parameters_schema(self) -> None:
        def search_docs(query: str) -> str:
            return query

        with self.assertRaisesRegex(ValueError, r'"searchDocs".*parameters'):
            export_tools_payload([ToolDeclaration(name="searchDocs", handler=search_docs)])

        empty_schema = {"type": "object", "properties": {}}
        payload = export_tools_payload(
            [ToolDeclaration(name="ping", handler=lambda: "pong", parameters=empty_schema)]
        )
        self.assertEqual(payload["tools"][0]["parameters"], empty_schema)
        self.assertEqual(payload["tools"][0]["executionSide"], "backend")

    def test_defaults_missing_parameters_type_and_preserves_schema_keywords(self) -> None:
        parameters = {
            "$ref": "#/definitions/args",
            "definitions": {"args": {"type": "object", "additionalProperties": False}},
        }
        result = {"type": ["array", "null"], "items": {"type": "string"}}
        payload = export_tools_payload(
            [ToolDeclaration(name="listDocs", parameters=parameters, returns_schema=result)]
        )
        self.assertEqual(payload["tools"][0]["parameters"], {"type": "object", **parameters})
        self.assertNotIn("type", parameters)
        self.assertEqual(payload["tools"][0]["returns"]["schema"], result)

    def test_rejects_invalid_schema_boundaries_without_replacing_file(self) -> None:
        invalid_cases = [
            ("parameters.type", {"parameters": {"type": None}}),
            ("parameters.properties", {"parameters": {"properties": []}}),
            ("parameters.required", {"parameters": {"required": "city"}}),
            ("parameters.required", {"parameters": {"required": [1]}}),
            ("returns.schema.properties", {"returns_schema": {"properties": []}}),
            ("returns.schema.required", {"returns_schema": {"required": None}}),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "tools.json"
            previous = export_tools_json(sample_tools()).encode("utf-8")
            for field, invalid_fields in invalid_cases:
                with self.subTest(field=field, invalid_fields=invalid_fields):
                    target.write_bytes(previous)
                    invalid = {"name": "broken", "parameters": {"type": "object"}, **invalid_fields}
                    with self.assertRaises((ValueError, TypeError)) as caught:
                        export_tools_json_file([corpus_weather_tool(), invalid], target)
                    self.assertIn('"broken"', str(caught.exception))
                    self.assertIn(field, str(caught.exception))
                    self.assertEqual(target.read_bytes(), previous)

    def test_rejects_non_finite_numbers_without_replacing_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "tools.json"
            previous = export_tools_json(sample_tools()).encode("utf-8")
            for value in (float("nan"), float("inf"), float("-inf")):
                with self.subTest(value=value):
                    target.write_bytes(previous)
                    invalid = ToolDeclaration(
                        name="badDefault",
                        parameters={"properties": {"city": {"default": value}}},
                    )
                    with self.assertRaisesRegex(ValueError, r'"badDefault".*parameters'):
                        export_tools_json_file([corpus_weather_tool(), invalid], target)
                    self.assertEqual(target.read_bytes(), previous)

    def test_unencodable_description_leaves_previous_file_intact(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "tools.json"
            previous = export_tools_json(sample_tools()).encode("utf-8")
            target.write_bytes(previous)
            invalid = ToolDeclaration(
                name="badDescription",
                description="lone surrogate: \ud800",
                parameters={"type": "object"},
            )
            with self.assertRaises(ValueError) as caught:
                export_tools_json_file([corpus_weather_tool(), invalid], target)
            self.assertEqual(target.read_bytes(), previous)
            self.assertIn('"badDescription"', str(caught.exception))
            self.assertIn("description", str(caught.exception))
            self.assertEqual(list(target.parent.iterdir()), [target])

    def test_replaces_export_without_changing_open_readers(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "tools.json"
            previous = export_tools_json(sample_tools()).encode("utf-8")
            target.write_bytes(previous)
            tools = [corpus_weather_tool()]

            with target.open("rb") as reader:
                self.assertEqual(export_tools_json_file(tools, target), target)
                self.assertEqual(reader.read(), previous)
            self.assertEqual(target.read_bytes(), export_tools_json(tools).encode("utf-8"))
            self.assertEqual(list(target.parent.iterdir()), [target])

    @unittest.skipUnless(os.name == "posix", "requires POSIX permission bits")
    def test_replacement_preserves_existing_access_mode(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "tools.json"
            target.write_bytes(b'{"tools":[]}')
            target.chmod(0o640)

            export_tools_json_file(sample_tools(), target)

            self.assertEqual(oct(target.stat().st_mode & 0o777), "0o640")

    @unittest.skipUnless(os.name == "posix", "requires POSIX ownership")
    def test_replacement_preserves_distinct_owning_group(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = self._target_with_distinct_group(Path(tmp))
            previous = target.stat()

            export_tools_json_file(sample_tools(), target)

            updated = target.stat()
            self.assertEqual(updated.st_gid, previous.st_gid)
            self.assertEqual(updated.st_uid, previous.st_uid)
            self.assertEqual(updated.st_mode & 0o777, 0o640)
            self.assertEqual(target.read_bytes(), (FIXTURES_DIR / "tools.json").read_bytes())

    @unittest.skipUnless(os.name == "posix", "requires POSIX ownership")
    def test_failed_group_change_keeps_previous_export_and_removes_temp_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = self._target_with_distinct_group(Path(tmp))
            previous = target.read_bytes()
            previous_group = target.stat().st_gid

            with patch.object(os, "fchown", side_effect=PermissionError("group change denied")):
                with self.assertRaisesRegex(PermissionError, "group change denied"):
                    export_tools_json_file(sample_tools(), target)

            self.assertEqual(target.read_bytes(), previous)
            self.assertEqual(target.stat().st_gid, previous_group)
            self.assertEqual(list(target.parent.iterdir()), [target])

    @unittest.skipUnless(os.name == "posix", "requires POSIX ownership")
    def test_failed_ownership_check_keeps_previous_export_and_removes_temp_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "tools.json"
            previous = b'{"tools":[]}'
            target.write_bytes(previous)

            with patch.object(os, "fstat", side_effect=PermissionError("ownership check denied")):
                with self.assertRaisesRegex(PermissionError, "ownership check denied"):
                    export_tools_json_file(sample_tools(), target)

            self.assertEqual(target.read_bytes(), previous)
            self.assertEqual(list(target.parent.iterdir()), [target])

    @unittest.skipUnless(os.name == "posix", "requires POSIX permission bits")
    def test_new_export_is_owner_only(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "tools.json"

            export_tools_json_file(sample_tools(), target)

            self.assertEqual(target.stat().st_mode & 0o077, 0)

    @unittest.skipUnless(os.name == "posix", "requires POSIX symlinks")
    def test_export_follows_symlink_and_returns_requested_path(self) -> None:
        expected = (FIXTURES_DIR / "tools.json").read_bytes()
        for existing_target in (True, False):
            with self.subTest(existing_target=existing_target), tempfile.TemporaryDirectory() as tmp:
                directory = Path(tmp)
                target = directory / "exports" / "tools.json"
                target.parent.mkdir()
                if existing_target:
                    target.write_bytes(b'{"tools":[]}')
                    target.chmod(0o640)
                link = directory / "tools.json"
                link.symlink_to(target.relative_to(directory))

                self.assertEqual(export_tools_json_file(sample_tools(), link), link)

                self.assertTrue(link.is_symlink())
                self.assertEqual(target.read_bytes(), expected)
                if existing_target:
                    self.assertEqual(oct(target.stat().st_mode & 0o777), "0o640")

    def test_rejects_directory_destination_without_changing_contents(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "tools.json"
            target.mkdir()
            existing = target / "existing"
            existing.write_text("keep", encoding="utf-8")

            with self.assertRaises(OSError):
                export_tools_json_file(sample_tools(), target)

            self.assertEqual(list(target.parent.iterdir()), [target])
            self.assertEqual(existing.read_text(encoding="utf-8"), "keep")

    def test_removes_temporary_file_when_replace_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "tools.json"
            previous = b'{"tools":[]}'
            target.write_bytes(previous)

            with patch.object(Path, "replace", side_effect=PermissionError("replace failed")):
                with self.assertRaisesRegex(PermissionError, "replace failed"):
                    export_tools_json_file(sample_tools(), target)

            self.assertEqual(target.read_bytes(), previous)
            self.assertEqual(list(target.parent.iterdir()), [target])

    def test_rejects_invalid_declarations_without_writing_file(self) -> None:
        valid = corpus_weather_tool()
        invalid_cases = [
            ("duplicate names", [valid, valid]),
            (
                "empty name",
                [valid, ToolDeclaration(name="", parameters={"type": "object"})],
            ),
            (
                "non-object parameters type",
                [valid, ToolDeclaration(name="badArgs", parameters={"type": "array"})],
            ),
            (
                "boolean result schema",
                [
                    valid,
                    ToolDeclaration(
                        name="badResult",
                        parameters={"type": "object"},
                        returns_schema=True,  # type: ignore[arg-type]
                    ),
                ],
            ),
            (
                "invalid execution side",
                [
                    valid,
                    ToolDeclaration(
                        name="badSide",
                        execution_side="edge",  # type: ignore[arg-type]
                        parameters={"type": "object"},
                    ),
                ],
            ),
            (
                "invalid returns format",
                [
                    valid,
                    ToolDeclaration(
                        name="badFormat",
                        parameters={"type": "object"},
                        returns_format="xml",  # type: ignore[arg-type]
                    ),
                ],
            ),
            (
                "non-callable handler",
                [
                    valid,
                    ToolDeclaration(
                        name="badHandler",
                        handler="not-callable",  # type: ignore[arg-type]
                        parameters={"type": "object"},
                    ),
                ],
            ),
            (
                "missing parameters",
                [valid, ToolDeclaration(name="emptyTool")],
            ),
        ]

        with tempfile.TemporaryDirectory(prefix="toolseam-py-invalid-") as tmp:
            for label, tools in invalid_cases:
                with self.subTest(case=label):
                    target = Path(tmp) / f"{label.replace(' ', '_')}.json"
                    with self.assertRaises((ValueError, TypeError)):
                        export_tools_json_file(tools, target)
                    self.assertFalse(target.exists(), f"{label} must not write an output file")

    def test_shared_conformance_corpus_via_cli(self) -> None:
        self.assertTrue(
            CLI_PATH.exists(),
            "Build the Toolseam CLI from the repo root with pnpm build:core.",
        )

        scenarios: list[tuple[str, list[ToolDeclaration], int | None, str | None]] = [
            ("round-trip", [corpus_weather_tool(), corpus_booking_tool()], 0, None),
            ("missing-result-schema", [corpus_track_event_tool()], None, None),
            ("consumer-pass", [corpus_booking_tool()], 0, None),
            ("consumer-incompatible", [corpus_booking_tool()], 1, "SEAM-RESULT-003"),
            ("consumer-inconclusive", [corpus_booking_tool(True)], 2, "SEAM-SCHEMA-001"),
        ]

        with tempfile.TemporaryDirectory(prefix="toolseam-py-conformance-") as tmp:
            tmp_dir = Path(tmp)
            for scenario, tools, expected_exit, expected_code in scenarios:
                with self.subTest(scenario=scenario):
                    tools_file = tmp_dir / f"{scenario}.tools.json"
                    provider_file = tmp_dir / f"{scenario}.provider.json"
                    export_tools_json_file(tools, tools_file)

                    manifest_proc = subprocess.run(
                        [
                            "node",
                            str(CLI_PATH),
                            "manifest",
                            "--from",
                            "tools-json",
                            str(tools_file),
                            "--producer-name",
                            "corpus",
                            "--producer-version",
                            "1.0.0",
                            "--build-id",
                            "corpus",
                            "--protocol-profile",
                            "ag-ui@0.1",
                            "--context-profile",
                            "default",
                            "-o",
                            str(provider_file),
                        ],
                        capture_output=True,
                        text=True,
                        check=False,
                    )
                    self.assertEqual(
                        manifest_proc.returncode,
                        0,
                        f"manifest failed for {scenario}: {manifest_proc.stderr}",
                    )

                    actual = json.loads(provider_file.read_text(encoding="utf-8"))
                    expected = json.loads(
                        (CONFORMANCE_DIR / scenario / "expected.provider.json").read_text(
                            encoding="utf-8"
                        )
                    )
                    self.assertEqual(actual, expected)

                    if expected_exit is not None:
                        check_proc = subprocess.run(
                            [
                                "node",
                                str(CLI_PATH),
                                "check",
                                "--provider",
                                str(provider_file),
                                "--consumer",
                                str(CONFORMANCE_DIR / scenario / "consumer.json"),
                                "--strict",
                                "--format",
                                "json",
                            ],
                            capture_output=True,
                            text=True,
                            check=False,
                        )
                        self.assertEqual(check_proc.returncode, expected_exit)
                        if expected_code is not None:
                            report = json.loads(check_proc.stdout)
                            codes = [diag["code"] for diag in report["diagnostics"]]
                            self.assertIn(expected_code, codes)


if __name__ == "__main__":
    unittest.main()
