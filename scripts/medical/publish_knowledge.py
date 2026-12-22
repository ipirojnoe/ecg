#!/usr/bin/env python3
"""Publish browser-safe knowledge/evidence artifacts to public/data/medical/."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_protocol import browser_options  # noqa: E402
from common import LOCAL_ONLY_KEYS as LOCAL_KEYS, MEDICAL, PUBLIC_DATA, read_json, sanitize_browser_value, write_json  # noqa: E402


def main() -> int:
    # Browser copies are written without indentation: the production build has a size budget
    # and these files are parsed, never read by people (canonical, indented copies stay in medical/).
    out = PUBLIC_DATA / "medical"
    out.mkdir(parents=True, exist_ok=True)
    write_json(out / "taxonomy.json", sanitize_browser_value(read_json(MEDICAL / "taxonomy" / "taxonomy.json")), compact=True)
    write_json(out / "cards.json", sanitize_browser_value(read_json(MEDICAL / "knowledge" / "cards.json")), compact=True)
    write_json(out / "criteria.json", sanitize_browser_value(read_json(MEDICAL / "criteria" / "criteria.json")), compact=True)
    write_json(out / "claims.json", sanitize_browser_value(read_json(MEDICAL / "evidence" / "claims.json")), compact=True)
    write_json(out / "protocol_options.json", browser_options(read_json(MEDICAL / "cases" / "protocol_options.json")), compact=True)
    sources = read_json(MEDICAL / "sources" / "sources.json")
    safe_sources = {
        "schema_version": sources.get("schema_version", "1.0.0"),
        "access_date": sources.get("access_date"),
        "registry_note": sources.get("registry_note"),
        "sources": [
            {k: v for k, v in s.items() if k not in LOCAL_KEYS}
            for s in sources["sources"]
        ],
    }
    write_json(out / "sources.json", sanitize_browser_value(safe_sources), compact=True)
    # curriculum already published under lessons/; keep canonical source there too (sanitized)
    write_json(out / "curriculum.json", sanitize_browser_value(read_json(MEDICAL / "lessons" / "curriculum.json")), compact=True)
    # Also ensure the lessons copy published by build_curriculum is sanitized by callers; check content below.
    lessons = PUBLIC_DATA / "lessons" / "curriculum.json"
    if lessons.exists() and lessons.resolve() != (out / "curriculum.json").resolve():
        write_json(lessons, sanitize_browser_value(read_json(lessons)), compact=True)
    print("Published browser-safe medical knowledge artifacts")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
