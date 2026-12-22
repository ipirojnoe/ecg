"""Isolated end-to-end pipeline script execution tests.

These cover pipeline builders/importers on a temporary repository copy (hardlinked/copied
artifacts, read-only source cache symlink) without touching the working tree. They verify
idempotent execution and materially raise Python coverage of scripts/medical.
"""
from __future__ import annotations

import importlib
import runpy
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from conftest import make_repo_copy  # noqa: E402


def noop() -> None:
    return None


def test_download_helpers_parse_and_write_with_mocked_network(tmp_path, monkeypatch):
    mod_dl_ds = importlib.import_module("download_datasets")
    dest = tmp_path / "nested" / "sample.bin"
    calls = []

    class Resp:
        status_code = 200
        content = b"raw-bytes"

    def fake_get(url, headers=None, timeout=None):
        calls.append((url, headers, timeout))
        return Resp()

    monkeypatch.setattr(mod_dl_ds.requests, "get", fake_get)
    mod_dl_ds.fetch_to("https://example.test/file", dest, retries=1, timeout=5)
    assert dest.read_bytes() == b"raw-bytes"
    assert calls and calls[0][0] == "https://example.test/file"

    mod_dl_src = importlib.import_module("download_sources")
    phys_text, phys_meta = mod_dl_src.extract_physionet(
        "<html><head><title>PhysioNet Page</title></head><body><nav>skip</nav><main><h1>Title</h1><p>Body text</p></main></body></html>"
    )
    assert "Body text" in phys_text and "skip" not in phys_text
    assert phys_meta["title"] == "PhysioNet Page"
    litfl_text, litfl_meta = mod_dl_src.extract_litfl(
        "<html><head><title>LITFL</title></head><body><main><article><h1>ECG</h1><p>Some ECG content for extraction test.</p></article></main></body></html>"
    )
    assert isinstance(litfl_text, str) and isinstance(litfl_meta, dict)


def test_cached_source_and_dataset_updates_preserve_metadata_and_use_manifest_offline(tmp_path, monkeypatch):
    from validation_lib import validate_sources

    repo = make_repo_copy(tmp_path, "repo_cache_reuse")
    med = repo / "medical"
    cache = repo / ".cache"

    mod_dl_ds = importlib.import_module("download_datasets")
    monkeypatch.setattr(mod_dl_ds, "MEDICAL", med)
    monkeypatch.setattr(mod_dl_ds, "DATASET_CACHE", cache / "datasets")
    monkeypatch.setattr(mod_dl_ds, "SELECTION_PATH", med / "datasets" / "selection.json")
    monkeypatch.setattr(mod_dl_ds, "MANIFEST_PATH", med / "datasets" / "download_manifest.json")
    monkeypatch.setattr(mod_dl_ds, "ensure_dirs", noop)
    monkeypatch.setattr(mod_dl_ds, "fetch_to", lambda *a, **k: (_ for _ in ()).throw(AssertionError("network fetch attempted for cached dataset")))
    monkeypatch.setattr(sys, "argv", ["download_datasets.py"])
    assert mod_dl_ds.main() == 0

    mod_dl_src = importlib.import_module("download_sources")
    monkeypatch.setattr(mod_dl_src, "MEDICAL", med)
    monkeypatch.setattr(mod_dl_src, "SOURCE_CACHE", cache / "sources")
    monkeypatch.setattr(mod_dl_src, "CATALOG_PATH", med / "sources" / "catalog.json")
    monkeypatch.setattr(mod_dl_src, "REGISTRY_PATH", med / "sources" / "sources.json")
    monkeypatch.setattr(mod_dl_src, "RAW_DIR", cache / "sources" / "raw")
    monkeypatch.setattr(mod_dl_src, "TEXT_DIR", cache / "sources" / "text")
    monkeypatch.setattr(mod_dl_src, "ensure_dirs", noop)
    monkeypatch.setattr(sys, "argv", ["download_sources.py"])
    assert mod_dl_src.main() == 0
    res = validate_sources(repo)
    assert res["passed"], res["errors"]
    sources = __import__("json").loads((med / "sources" / "sources.json").read_text(encoding="utf-8"))["sources"]
    assert all(item.get("title") for item in sources)


def test_full_medical_pipeline_scripts_run_in_isolated_repository(tmp_path, monkeypatch):
    repo = make_repo_copy(tmp_path, "repo_pipeline")
    med = repo / "medical"
    pub = repo / "public" / "data"
    cache = repo / ".cache"
    # Generated files of a record/module that is no longer selected must not survive the rebuild.
    ghosts = [
        med / "datasets" / "records" / "ghost-999.json", pub / "ecg" / "signals" / "ghost-999.bin",
        med / "annotations" / "ghost-999.json", pub / "ecg" / "annotations" / "ghost-999.json",
        pub / "ecg" / "records" / "ghost-999.json", med / "measurements" / "ghost-999.json",
        pub / "cases" / "case-ghost-999.json", med / "lessons" / "markdown" / "L9-M9.md",
    ]
    for ghost in ghosts:
        ghost.write_bytes(b"{}")

    # Evidence + criteria builders.
    mod_ev = importlib.import_module("build_evidence")
    monkeypatch.setattr(mod_ev, "MEDICAL", med)
    monkeypatch.setattr(mod_ev, "SOURCE_CACHE", cache / "sources")
    monkeypatch.setattr(mod_ev, "ensure_dirs", noop)
    assert mod_ev.main() == 0
    assert (med / "evidence" / "claims.json").exists()

    mod_crit = importlib.import_module("build_criteria")
    monkeypatch.setattr(mod_crit, "MEDICAL", med)
    assert mod_crit.main() == 0
    assert (med / "criteria" / "criteria.json").exists()

    # Dataset import (raw int16 ADC preserved) + annotations + mapping + normalization.
    mod_imp = importlib.import_module("import_datasets")
    monkeypatch.setattr(mod_imp, "MEDICAL", med)
    monkeypatch.setattr(mod_imp, "PUBLIC_DATA", pub)
    monkeypatch.setattr(mod_imp, "DATASET_CACHE", cache / "datasets")
    monkeypatch.setattr(mod_imp, "SELECTION_PATH", med / "datasets" / "selection.json")
    monkeypatch.setattr(mod_imp, "MANIFEST_PATH", med / "datasets" / "download_manifest.json")
    monkeypatch.setattr(mod_imp, "REGISTRY_PATH", med / "datasets" / "registry.json")
    monkeypatch.setattr(mod_imp, "RECORDS_DIR", med / "datasets" / "records")
    monkeypatch.setattr(mod_imp, "SIGNAL_DIR", pub / "ecg" / "signals")
    monkeypatch.setattr(mod_imp, "ensure_dirs", noop)
    assert mod_imp.main() == 0

    mod_ann = importlib.import_module("import_annotations")
    monkeypatch.setattr(mod_ann, "MEDICAL", med)
    monkeypatch.setattr(mod_ann, "PUBLIC_DATA", pub)
    monkeypatch.setattr(mod_ann, "DATASET_CACHE", cache / "datasets")
    monkeypatch.setattr(mod_ann, "SELECTION_PATH", med / "datasets" / "selection.json")
    monkeypatch.setattr(mod_ann, "RECORDS_DIR", med / "datasets" / "records")
    monkeypatch.setattr(mod_ann, "ANN_DIR", med / "annotations")
    monkeypatch.setattr(mod_ann, "PUB_ANN_DIR", pub / "ecg" / "annotations")
    monkeypatch.setattr(mod_ann, "ensure_dirs", noop)
    assert mod_ann.main() == 0
    assert len(list((pub / "ecg" / "annotations").glob("*.json"))) == 175

    mod_map = importlib.import_module("map_diagnoses")
    monkeypatch.setattr(mod_map, "MEDICAL", med)
    monkeypatch.setattr(mod_map, "RECORDS_DIR", med / "datasets" / "records")
    monkeypatch.setattr(mod_map, "TAXONOMY_PATH", med / "taxonomy" / "taxonomy.json")
    monkeypatch.setattr(mod_map, "RULES_PATH", med / "mappings" / "diagnosis_mapping_rules.json")
    monkeypatch.setattr(mod_map, "OUT_SUMMARY", med / "mappings" / "mapped_diagnoses.json")
    monkeypatch.setattr(mod_map, "ensure_dirs", noop)
    assert mod_map.main() == 0
    assert (med / "mappings" / "mapped_diagnoses.json").exists()

    mod_norm = importlib.import_module("normalize_signals")
    monkeypatch.setattr(mod_norm, "MEDICAL", med)
    monkeypatch.setattr(mod_norm, "PUBLIC_DATA", pub)
    monkeypatch.setattr(mod_norm, "RECORDS_DIR", med / "datasets" / "records")
    monkeypatch.setattr(mod_norm, "PUB_ECG", pub / "ecg")
    monkeypatch.setattr(mod_norm, "PUB_RECORDS", pub / "ecg" / "records")
    monkeypatch.setattr(mod_norm, "ensure_dirs", noop)
    assert mod_norm.main() == 0
    assert (pub / "ecg" / "index.json").exists()

    # Independent reference measurement generation.
    mod_meas = importlib.import_module("calculate_measurements")
    monkeypatch.setattr(mod_meas, "MEDICAL", med)
    monkeypatch.setattr(mod_meas, "PUBLIC_DATA", pub)
    monkeypatch.setattr(mod_meas, "REFERENCE_DIR", repo / "tests" / "reference")
    monkeypatch.setattr(mod_meas, "RECORDS_DIR", med / "datasets" / "records")
    monkeypatch.setattr(mod_meas, "ANN_DIR", med / "annotations")
    monkeypatch.setattr(mod_meas, "MEAS_DIR", med / "measurements")
    monkeypatch.setattr(mod_meas, "ensure_dirs", noop)
    assert mod_meas.main() == 0
    assert (repo / "tests" / "reference" / "reference_measurements.json").exists()

    mod_cards = importlib.import_module("build_knowledge_cards")
    monkeypatch.setattr(mod_cards, "MEDICAL", med)
    monkeypatch.setattr(mod_cards, "TAXONOMY", med / "taxonomy" / "taxonomy.json")
    monkeypatch.setattr(mod_cards, "CLAIMS", med / "evidence" / "claims.json")
    monkeypatch.setattr(mod_cards, "CRITERIA", med / "criteria" / "criteria.json")
    monkeypatch.setattr(mod_cards, "RECORDS_DIR", med / "datasets" / "records")
    monkeypatch.setattr(mod_cards, "OUT", med / "knowledge" / "cards.json")
    assert mod_cards.main() == 0

    mod_cases = importlib.import_module("build_clinical_cases")
    monkeypatch.setattr(mod_cases, "MEDICAL", med)
    monkeypatch.setattr(mod_cases, "PUBLIC_DATA", pub)
    monkeypatch.setattr(mod_cases, "RECORDS_DIR", med / "datasets" / "records")
    monkeypatch.setattr(mod_cases, "ANN_DIR", med / "annotations")
    monkeypatch.setattr(mod_cases, "MEAS_DIR", med / "measurements")
    monkeypatch.setattr(mod_cases, "TAXONOMY", med / "taxonomy" / "taxonomy.json")
    monkeypatch.setattr(mod_cases, "CARDS", med / "knowledge" / "cards.json")
    monkeypatch.setattr(mod_cases, "CRITERIA", med / "criteria" / "criteria.json")
    monkeypatch.setattr(mod_cases, "CLAIMS", med / "evidence" / "claims.json")
    monkeypatch.setattr(mod_cases, "CASES_SRC", med / "cases" / "cases.json")
    monkeypatch.setattr(mod_cases, "PUB_CASES", pub / "cases")
    monkeypatch.setattr(mod_cases, "ensure_dirs", noop)
    assert mod_cases.main() == 0
    assert len(list((pub / "cases").glob("case-*.json"))) == 175

    mod_pub = importlib.import_module("publish_knowledge")
    monkeypatch.setattr(mod_pub, "MEDICAL", med)
    monkeypatch.setattr(mod_pub, "PUBLIC_DATA", pub)
    assert mod_pub.main() == 0
    assert (pub / "medical" / "cards.json").exists()

    mod_cur = importlib.import_module("build_curriculum")
    monkeypatch.setattr(mod_cur, "MEDICAL", med)
    monkeypatch.setattr(mod_cur, "PUBLIC_DATA", pub)
    monkeypatch.setattr(mod_cur, "CLAIMS", med / "evidence" / "claims.json")
    monkeypatch.setattr(mod_cur, "CRITERIA", med / "criteria" / "criteria.json")
    monkeypatch.setattr(mod_cur, "MODULES_DIR", med / "lessons" / "modules")
    monkeypatch.setattr(mod_cur, "CASES_INDEX", pub / "cases" / "index.json")
    monkeypatch.setattr(mod_cur, "OUT", med / "lessons" / "curriculum.json")
    monkeypatch.setattr(mod_cur, "MD_DIR", med / "lessons" / "markdown")
    assert mod_cur.build() == 0
    assert len(list((med / "lessons" / "markdown").glob("*.md"))) == 10
    assert [g for g in ghosts if g.exists()] == []

    # Reports builder (planning-only ECG report; actual Playwright counts attach with --playwright-json).
    mod_rep = importlib.import_module("generate_report")
    result = mod_rep.build_reports(repo)
    assert result["integrity"]["published_records"] == 175
    assert (repo / "medical" / "reports" / "medical_data_integrity_report.md").exists()
    assert (repo / "medical" / "reports" / "ecg_e2e_coverage_report.md").exists()


def test_validator_cli_wrappers_execute_with_success(tmp_path, monkeypatch):
    repo = make_repo_copy(tmp_path, "repo_wrappers")
    scripts = [
        "validate_signals.py",
        "validate_annotations.py",
        "validate_measurements.py",
        "validate_cases.py",
        "validate_duplicates.py",
        "validate_knowledge.py",
        "validate_licenses.py",
        "validate_sources.py",
        "check_coverage.py",
    ]
    for name in scripts:
        monkeypatch.setattr(sys, "argv", [name, "--root", str(repo)])
        with pytest.raises(SystemExit) as exc:
            runpy.run_path(str(ROOT / "scripts" / "medical" / name), run_name="__main__")
        assert exc.value.code == 0, f"{name} failed"


def test_build_all_orchestrator_success_and_failure(monkeypatch):
    mod = importlib.import_module("build_all")
    calls = []
    monkeypatch.setattr(mod, "STEPS", [("validate_all.py", []), ("generate_report.py", ["--x"])])
    monkeypatch.setattr(mod.subprocess, "run", lambda cmd, cwd=None: calls.append(cmd) or SimpleNamespace(returncode=0))
    assert mod.main() == 0
    assert len(calls) == 2
    monkeypatch.setattr(mod.subprocess, "run", lambda cmd, cwd=None: SimpleNamespace(returncode=3))
    assert mod.main() == 3


def test_reproducibility_checker_success_and_failure_paths(tmp_path, monkeypatch, capsys):
    mod = importlib.import_module("verify_reproducibility")
    # Real snapshot function runs against current repository artifacts.
    snap = mod.snapshot()
    assert isinstance(snap, dict) and len(snap) > 50
    monkeypatch.setattr(mod, "subprocess", SimpleNamespace(run=lambda *a, **k: SimpleNamespace(returncode=0)))
    monkeypatch.setattr(mod, "snapshot", lambda: {"a": "1"})
    assert mod.main() == 0
    seq = iter([{"a": "1", "b": "2"}, {"a": "x", "c": "3"}])
    monkeypatch.setattr(mod, "snapshot", lambda: next(seq))
    assert mod.main() == 1
    captured = capsys.readouterr()
    assert "FAILED" in captured.err
    monkeypatch.setattr(mod, "snapshot", lambda: {"a": "1"})
    monkeypatch.setattr(mod, "subprocess", SimpleNamespace(run=lambda *a, **k: SimpleNamespace(returncode=7)))
    assert mod.main() == 7
