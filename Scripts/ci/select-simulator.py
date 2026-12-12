#!/usr/bin/env python3
"""Prints the UDID of an available iPhone simulator (iOS 26 when present)."""

import json
import subprocess
import sys

data = json.loads(
    subprocess.check_output(["xcrun", "simctl", "list", "devices", "available", "-j"])
)


def pick(runtime_marker):
    for runtime, devices in data.get("devices", {}).items():
        if runtime_marker not in runtime:
            continue
        for device in devices:
            if device.get("isAvailable") and device.get("name", "").startswith("iPhone"):
                return device["udid"], device["name"], runtime
    return None


choice = pick("iOS-26") or pick("iOS-")
if not choice:
    sys.exit("No available iPhone simulator was found")

print(choice[0])
print(f"Using {choice[1]} ({choice[2]})", file=sys.stderr)
