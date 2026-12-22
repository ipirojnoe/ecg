#!/usr/bin/env python3
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MEDICAL, ROOT, write_json  # noqa: E402
from validation_lib import (  # noqa: E402
    check_coverage,
    detect_duplicates,
    validate_annotations,
    validate_cases,
    validate_curriculum,
    validate_licenses,
    validate_knowledge,
    validate_measurements,
    validate_public_sync,
    validate_signals,
    validate_sources,
)
from validate_schemas import validate_schemas  # noqa: E402


def main() -> int:
    root = ROOT
    functions = [
        ("schemas", lambda: validate_schemas(root)[1]),
        ("sources", lambda: validate_sources(root)),
        ("signals", lambda: validate_signals(root)),
        ("annotations", lambda: validate_annotations(root)),
        ("knowledge", lambda: validate_knowledge(root)),
        ("curriculum", lambda: validate_curriculum(root)),
        ("measurements", lambda: validate_measurements(root)),
        ("cases", lambda: validate_cases(root)),
        ("public_sync", lambda: validate_public_sync(root)),
        ("licenses", lambda: validate_licenses(root)),
        ("duplicates", lambda: detect_duplicates(root)),
    ]
    results = {}
    for name, fn in functions:
        res = fn()
        results[name] = res
        print(f"{'PASS' if res['passed'] else 'FAIL'} {name} {res.get('counts', '')}")
        if not res["passed"]:
            for err in res.get("errors", [])[:20]:
                print(f"  - {err}", file=sys.stderr)
    write_json(MEDICAL / "coverage" / "validation_results.json", results)
    cov = check_coverage(root)
    results["coverage"] = cov
    write_json(MEDICAL / "coverage" / "validation_results.json", results)
    print(f"{'PASS' if cov['passed'] else 'FAIL'} coverage {cov.get('counts', {})}")
    if not cov["passed"]:
        for err in cov.get("errors", [])[:20]:
            print(f"  - {err}", file=sys.stderr)
    return 0 if all(r["passed"] for r in results.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
