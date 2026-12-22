#!/usr/bin/env python3
"""Verify pipeline idempotency by hashing generated artifacts before/after rebuild."""
from __future__ import annotations

import hashlib
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TRACKED = ["medical", "public/data", "tests/reference", "tests/fixtures", "medical/reports"]
SKIP_SUFFIXES = {".pyc"}
# ECG E2E coverage report attaches run-specific Playwright results after gate; build_all regenerates the plan-only version.
SKIP_REL = {"medical/reports/ecg_e2e_coverage_report.json", "medical/reports/ecg_e2e_coverage_report.md"}


def snapshot() -> dict[str, str]:
    out: dict[str, str] = {}
    for rel in TRACKED:
        base = ROOT / rel
        if not base.exists():
            continue
        if base.is_file():
            out[rel] = hashlib.sha256(base.read_bytes()).hexdigest()
            continue
        for p in sorted(base.rglob("*")):
            rel = str(p.relative_to(ROOT))
            if p.is_file() and p.suffix not in SKIP_SUFFIXES and rel not in SKIP_REL:
                out[rel] = hashlib.sha256(p.read_bytes()).hexdigest()
    return out


def main() -> int:
    before = snapshot()
    proc = subprocess.run([sys.executable, str(ROOT / "scripts" / "medical" / "build_all.py")], cwd=ROOT)
    if proc.returncode != 0:
        print("build_all.py failed during reproducibility check", file=sys.stderr)
        return proc.returncode
    after = snapshot()
    added = sorted(set(after) - set(before))
    removed = sorted(set(before) - set(after))
    changed = sorted(k for k in set(before) & set(after) if before[k] != after[k])
    if added or removed or changed:
        print("Reproducibility check FAILED:", file=sys.stderr)
        if added:
            print("  added:", added[:20], file=sys.stderr)
        if removed:
            print("  removed:", removed[:20], file=sys.stderr)
        if changed:
            print("  changed:", changed[:20], file=sys.stderr)
        return 1
    print(f"Reproducibility check PASSED: {len(before)} generated files unchanged after rebuild")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
