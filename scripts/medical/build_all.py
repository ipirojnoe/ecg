#!/usr/bin/env python3
"""Rebuild all medical data artifacts idempotently in dependency order."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PY = sys.executable
SCRIPTS = ROOT / "scripts" / "medical"

STEPS = [
    ("download_sources.py", []),
    ("download_datasets.py", []),
    ("build_evidence.py", []),
    ("import_datasets.py", []),
    ("import_annotations.py", []),
    ("map_diagnoses.py", []),
    ("build_criteria.py", []),
    ("normalize_signals.py", []),
    ("calculate_measurements.py", []),
    ("build_knowledge_cards.py", []),
    ("build_clinical_cases.py", []),
    ("publish_knowledge.py", []),
    ("build_curriculum.py", []),
    ("build_test_manifest.py", ["--rotation-index", "1"]),
    ("validate_all.py", []),
    ("generate_report.py", []),
]


def main() -> int:
    for i, (script, args) in enumerate(STEPS, 1):
        print(f"\n=== [{i}/{len(STEPS)}] {script} {' '.join(args)} ===", flush=True)
        proc = subprocess.run([PY, str(SCRIPTS / script), *args], cwd=ROOT)
        if proc.returncode != 0:
            print(f"Build failed at {script}", file=sys.stderr)
            return proc.returncode
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
