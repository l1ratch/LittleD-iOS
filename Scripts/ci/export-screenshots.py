#!/usr/bin/env python3
"""Exports XCTest screenshot attachments from an .xcresult bundle.

Usage: export-screenshots.py TestResults.xcresult Screenshots

Xcode stores attachments under opaque file names plus a manifest. The files are
renamed by their suggested names so CI artifacts and the job summary are
readable. Missing results are not fatal: a failed test run should still publish
whatever was captured.
"""

import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


def human_name(entry):
    name = (
        entry.get("suggestedHumanReadableName")
        or entry.get("configuredName")
        or entry.get("name")
        or ""
    )
    # XCTest appends "_<index>_<UUID>" before the extension.
    name = re.sub(
        r"_[0-9]+_[0-9A-Fa-f-]{6,}(?=\.(?:png|jpe?g)$|$)", "", str(name)
    )
    name = re.sub(r"[^A-Za-z0-9._ -]+", "-", name).strip(" .-")
    if not name:
        name = "screenshot"
    if not name.lower().endswith((".png", ".jpg", ".jpeg")):
        name += ".png"
    return name


def walk(value):
    if isinstance(value, dict):
        if "exportedFileName" in value:
            yield value
        for child in value.values():
            yield from walk(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk(child)


def main():
    if len(sys.argv) != 3:
        sys.exit("usage: export-screenshots.py <TestResults.xcresult> <output dir>")

    result = Path(sys.argv[1])
    destination = Path(sys.argv[2])
    destination.mkdir(parents=True, exist_ok=True)

    if not result.exists():
        print(f"::warning::No result bundle at {result}; skipping screenshots.")
        return 0

    temporary = tempfile.TemporaryDirectory()
    raw = Path(temporary.name)

    try:
        subprocess.run(
            [
                "xcrun",
                "xcresulttool",
                "export",
                "attachments",
                "--path",
                str(result),
                "--output-path",
                str(raw),
            ],
            check=True,
        )
    except Exception as error:  # noqa: BLE001 - CI should keep the original logs
        print(f"::warning::xcresulttool export failed: {error}")
        temporary.cleanup()
        return 0

    manifest = raw / "manifest.json"
    entries = []
    if manifest.exists():
        entries = list(walk(json.loads(manifest.read_text(encoding="utf-8"))))
    else:
        print("::warning::manifest.json is missing; exporting every image.")
        for file in sorted(raw.iterdir()):
            if file.suffix.lower() in {".png", ".jpg", ".jpeg"}:
                entries.append({"exportedFileName": file.name})

    exported = 0
    used = set()
    for entry in entries:
        source = raw / entry["exportedFileName"]
        if not source.exists():
            continue

        name = human_name(entry)
        if not re.match(r"^\d{2}-", name):
            # XCTest diagnostics and UI snapshots are not reader screenshots.
            continue
        candidate = name
        counter = 2
        while candidate in used or (destination / candidate).exists():
            stem = Path(name).stem
            suffix = Path(name).suffix
            candidate = f"{stem}-{counter}{suffix}"
            counter += 1
        used.add(candidate)
        shutil.copy2(source, destination / candidate)
        exported += 1

    print(f"Exported {exported} screenshot attachment(s) to {destination}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
