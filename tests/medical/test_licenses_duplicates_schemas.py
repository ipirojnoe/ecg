from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from common import write_json  # noqa: E402
from conftest import make_repo_copy, mutate_json  # noqa: E402
from validation_lib import detect_duplicates, validate_cases, validate_knowledge, validate_licenses, validate_sources  # noqa: E402
from validate_schemas import validate_schemas  # noqa: E402


def test_licenses_duplicates_and_schemas_pass():
    lic = validate_licenses(ROOT)
    dup = detect_duplicates(ROOT)
    ok, sch = validate_schemas(ROOT)
    assert lic["passed"], lic["errors"]
    assert dup["passed"], dup["errors"]
    assert ok, sch["errors"]
    assert sch["counts"]["records"] == 175 and sch["counts"]["cases"] == 175
    # Full PDF/DOCX not present in tracked repo content; local book is in .cache only.
    pdfs = [p for p in ROOT.rglob("*.pdf") if not set(p.parts) & {".cache", "node_modules", ".venv", "dist"}]
    assert pdfs == []


def test_disallowed_license_and_forbidden_pdf_fail(repo):
    def bad(d):
        d["datasets"][0]["license"] = "GPL-3.0"
    mutate_json(repo, "medical/datasets/registry.json", bad)
    res = validate_licenses(repo)
    assert not res["passed"]
    assert any("not in allowlist" in e for e in res["errors"])

    r2 = make_repo_copy(repo.parent, "r_pdf")
    (r2 / "leaked_book.pdf").write_bytes(b"%PDF-1.4 fake")
    res2 = validate_licenses(r2)
    assert not res2["passed"]
    assert any("document artifact" in e for e in res2["errors"])

    r3 = make_repo_copy(repo.parent, "r_gitignore")
    (r3 / ".gitignore").write_text("node_modules/\n", encoding="utf-8")
    res3 = validate_licenses(r3)
    assert not res3["passed"]
    assert any(".cache" in e for e in res3["errors"])


def test_duplicate_signals_and_original_ids_fail(repo):
    # Make two records share the same dataset/original id and prepared signal checksum.
    rec = (repo / "medical/datasets/records/ptbxl-3.json").read_text(encoding="utf-8")
    import json
    data = json.loads(rec)
    data["ecg_id"] = "ptbxl-3-copy"
    data["original_id"] = "3"
    write_json(repo / "medical/datasets/records/ptbxl-3-copy.json", data)
    res = detect_duplicates(repo)
    assert not res["passed"]
    assert any("Duplicate" in e for e in res["errors"])


def test_schema_validation_detects_missing_required_field(repo):
    def bad(d):
        d.pop("tasks")
    mutate_json(repo, "public/data/cases/case-ludb-1.json", bad)
    # CaseSchema validation via repo root should fail even though validate_schemas root reads files.
    ok, res = validate_schemas(repo)
    assert not ok
    assert any("case:case-ludb-1.json" in e for e in res["errors"])


def test_case_validation_independent_of_coverage_script(tmp_path):
    repo = make_repo_copy(tmp_path, "r_invalid")
    def bad(d):
        d["tasks"][0]["criteria_ids"] = ["CRIT-UNKNOWN"]
    mutate_json(repo, "public/data/cases/case-ludb-1.json", bad)
    res = validate_cases(repo)
    assert not res["passed"]
    assert any("unknown criterion" in e for e in res["errors"])
