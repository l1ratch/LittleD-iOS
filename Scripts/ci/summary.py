#!/usr/bin/env python3
"""Writes a compact screenshot gallery to the GitHub Actions job summary."""

import base64
import os
import subprocess
import sys
import tempfile
from pathlib import Path

WIDTH = 420
QUALITY = "60"
MAX_TOTAL_BYTES = 700_000


def preview_data_uri(source, workdir, index):
    jpeg = workdir / f"preview-{index}.jpg"
    try:
        subprocess.run(
            [
                "sips",
                "-s",
                "format",
                "jpeg",
                "-s",
                "formatOptions",
                QUALITY,
                "-Z",
                str(WIDTH),
                str(source),
                "--out",
                str(jpeg),
            ],
            check=True,
            capture_output=True,
        )
        payload = jpeg.read_bytes()
    except Exception:  # noqa: BLE001 - fall back to the original file
        payload = source.read_bytes()

    encoded = base64.b64encode(payload).decode("ascii")
    mime = "image/jpeg" if payload[:2] == b"\xff\xd8" else "image/png"
    return f"data:{mime};base64,{encoded}", len(payload)


def main():
    directory = Path(sys.argv[1] if len(sys.argv) > 1 else "Screenshots")
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if not summary_path:
        print("GITHUB_STEP_SUMMARY is not set; skipping summary.")
        return 0

    images = sorted(
        file
        for file in directory.glob("*")
        if file.suffix.lower() in {".png", ".jpg", ".jpeg"}
    )

    lines = ["## LittleD screenshot gallery", ""]
    if not images:
        lines += ["No screenshots were exported from this run.", ""]
    else:
        lines += [
            "Full-resolution files are attached as the **LittleD-screenshots** artifact.",
            "",
        ]

    total = 0
    with tempfile.TemporaryDirectory() as temp:
        workdir = Path(temp)
        for index, image in enumerate(images):
            data_uri, size = preview_data_uri(image, workdir, index)
            if total + size > MAX_TOTAL_BYTES:
                lines += [
                    f"- `{image.name}` — see the artifact (summary size limit reached)",
                ]
                continue
            total += size
            lines += [f"### {image.stem}", ""]
            lines += [f"![{image.stem}]({data_uri})", ""]

    with open(summary_path, "a", encoding="utf-8") as summary:
        summary.write("\n".join(lines) + "\n")
    print(f"Wrote {len(images)} screenshot(s) to the job summary.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
