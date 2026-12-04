#!/usr/bin/env python3
"""Fail closed if a Batik upgrade makes the installed modules invisible to Trivy."""
import json
from pathlib import Path
import sys

lock = Path(__file__).with_name("batik-modules.lock")
expected = {
    "org.apache.xmlgraphics:batik-" + module
    for module in lock.read_text(encoding="utf-8").splitlines()
    if module
}
if not expected:
    raise SystemExit("Empty Batik module inventory")

report = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
packages = [
    package
    for result in report.get("Results", [])
    for package in result.get("Packages", [])
    if package.get("Name") in expected
]
for name in sorted(expected):
    matches = [p for p in packages if p["Name"] == name]
    if len(matches) != 1 or matches[0].get("Version") != "1.17":
        versions = [p.get("Version") for p in matches]
        raise SystemExit(f"[FAIL] {name}: expected exactly one package at 1.17, got {versions}")
print(f"[OK] All {len(expected)} Batik modules identified by Trivy at 1.17.")
