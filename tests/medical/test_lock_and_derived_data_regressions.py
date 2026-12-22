"""Regression tests for the local review of 2026-12-19 (findings FailureMigrations-1/2/3/4/5/10, GeneralBackstop-3).

- source/dataset checksum locks hold on a cache miss and with a missing manifest (no silent re-lock);
- MIT-BIH/VFDB derived annotation fields and labels-only artifacts are recomputed from the source;
- every protocol reference is rebuilt from the record, and manual annotations belong to the record;
- stale generated files of removed records are rejected;
- medical/cases/cases.json is exactly the published case set;
- one expert-review contract: only an approved, complete physician entry permits expert_reviewed.
"""
from __future__ import annotations

import importlib
import importlib.util
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from common import read_json, write_json  # noqa: E402
from conftest import make_repo_copy, mutate_json  # noqa: E402
from validation_lib import (  # noqa: E402
    approved_review_ids,
    expert_review_errors,
    validate_annotations,
    validate_cases,
    validate_curriculum,
    validate_measurements,
    validate_signals,
)


def noop(*_args, **_kwargs):
    return None


# --- FailureMigrations-2: source lock on a cache miss -------------------------------------------------

PAGE = "<html><head><title>T</title></head><body><main><p>Locked source text for the test.</p></main></body></html>"
PAGE_SAME_TEXT = PAGE.replace("<head>", "<head><script>var nonce = 1;</script>")
PAGE_DRIFTED = PAGE.replace("Locked source text", "Changed source text")


def _source_env(tmp_path, monkeypatch):
    mod = importlib.import_module("download_sources")
    med = tmp_path / "medical"
    cache = tmp_path / ".cache" / "sources"
    (med / "sources").mkdir(parents=True)
    write_json(med / "sources" / "catalog.json", {
        "access_date": "2026-12-16",
        "sources": [{"id": "s1", "retrieval_kind": "physionet_html", "retrieval_url": "https://example.test/s1",
                     "url": "https://example.test/s1", "license": "test"}],
    })
    for name, value in {"MEDICAL": med, "SOURCE_CACHE": cache, "CATALOG_PATH": med / "sources" / "catalog.json",
                        "REGISTRY_PATH": med / "sources" / "sources.json", "RAW_DIR": cache / "raw",
                        "TEXT_DIR": cache / "text", "ensure_dirs": noop}.items():
        monkeypatch.setattr(mod, name, value)
    monkeypatch.setattr(mod.time, "sleep", noop)
    served: dict[str, str] = {}

    def fake_fetch(_url):
        served["calls"] = served.get("calls", "") + "x"
        return SimpleNamespace(content=served["page"].encode("utf-8"), text=served["page"])

    monkeypatch.setattr(mod, "fetch", fake_fetch)
    monkeypatch.setattr(sys, "argv", ["download_sources.py"])
    return mod, med / "sources" / "sources.json", cache, served


def test_source_cache_miss_rejects_drift_and_writes_nothing(tmp_path, monkeypatch):
    mod, registry, cache, served = _source_env(tmp_path, monkeypatch)
    served["page"] = PAGE
    assert mod.main() == 0  # a source new in the catalog is fetched and locked
    locked = registry.read_bytes()
    text_before = (cache / "text" / "s1.txt").read_bytes()

    for missing in ("raw/s1.html", "text/s1.txt"):
        (cache / missing).unlink()
        for page in (PAGE_DRIFTED, PAGE_SAME_TEXT):  # changed text; same text but other raw bytes
            served["page"] = page
            assert mod.main() == 1, (missing, page)
            assert registry.read_bytes() == locked, "registry re-locked to drifted content without --update"
            assert not (cache / missing).exists(), "drifted content written into the cache"
        served["page"] = PAGE  # identical bytes restore the cache
        assert mod.main() == 0
        assert registry.read_bytes() == locked
        assert (cache / "text" / "s1.txt").read_bytes() == text_before


# --- FailureMigrations-3: dataset lock with a missing manifest or entry -------------------------------

def _dataset_env(tmp_path, monkeypatch):
    mod = importlib.import_module("download_datasets")
    med = tmp_path / "medical"
    cache = tmp_path / ".cache" / "datasets"
    (med / "datasets").mkdir(parents=True)
    write_json(med / "datasets" / "selection.json", {
        "schema_version": "1.0.0",
        "datasets": {"fake": {"base_url": "https://example.test/", "records": [{"ecg_id": "fake-1", "files": ["1.hea"]}]}},
    })
    manifest = med / "datasets" / "download_manifest.json"
    for name, value in {"MEDICAL": med, "DATASET_CACHE": cache, "SELECTION_PATH": med / "datasets" / "selection.json",
                        "MANIFEST_PATH": manifest, "ensure_dirs": noop}.items():
        monkeypatch.setattr(mod, name, value)
    remote = {"bytes": b"REMOTE-LOCKED-HEADER", "calls": 0}

    def fake_fetch_to(_url, dest, *a, **k):
        remote["calls"] += 1
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(remote["bytes"])

    monkeypatch.setattr(mod, "fetch_to", fake_fetch_to)
    monkeypatch.setattr(sys, "argv", ["download_datasets.py"])
    return mod, manifest, cache / "fake" / "1.hea", remote


def test_dataset_download_fails_closed_without_lock_and_on_remote_drift(tmp_path, monkeypatch):
    mod, manifest, cached, remote = _dataset_env(tmp_path, monkeypatch)
    # New file, nothing cached, empty manifest: fetched and locked (adding an ECG stays possible).
    write_json(manifest, {"schema_version": "1.0.0", "files": []})
    assert mod.main() == 0
    entry = read_json(manifest)["files"][0]
    assert entry["path"] == "1.hea" and cached.read_bytes() == b"REMOTE-LOCKED-HEADER"
    locked = manifest.read_bytes()

    # Manifest missing: fail closed, nothing fetched, cache untouched, no manifest written.
    manifest.unlink()
    cached.write_bytes(b"CACHED-HEADER")
    remote["calls"] = 0
    assert mod.main() == 1
    assert remote["calls"] == 0 and cached.read_bytes() == b"CACHED-HEADER" and not manifest.exists()

    # Manifest without the entry while the file is cached: never overwritten.
    write_json(manifest, {"schema_version": "1.0.0", "files": []})
    empty = manifest.read_bytes()
    assert mod.main() == 1
    assert cached.read_bytes() == b"CACHED-HEADER" and manifest.read_bytes() == empty

    # Locked entry, cache miss, remote drift: rejected and nothing is written.
    manifest.write_bytes(locked)
    cached.unlink()
    remote["bytes"] = b"REMOTE-DRIFTED-HEADER"
    assert mod.main() == 1
    assert not cached.exists() and manifest.read_bytes() == locked
    assert not list(cached.parent.glob("*.locked-download*"))

    # Locked entry, cache miss, identical remote: restored.
    remote["bytes"] = b"REMOTE-LOCKED-HEADER"
    assert mod.main() == 0
    assert cached.read_bytes() == b"REMOTE-LOCKED-HEADER" and manifest.read_bytes() == locked


# --- FailureMigrations-1: derived annotation fields ---------------------------------------------------

def _mutate_annotation(root: Path, ecg_id: str, mutator) -> None:
    """Change the medical annotation and its public copy together, so only source checks can notice."""
    for rel in (f"medical/annotations/{ecg_id}.json", f"public/data/ecg/annotations/{ecg_id}.json"):
        mutate_json(root, rel, mutator)


def test_derived_mitbih_vfdb_and_labels_only_annotation_fields_are_checked_against_source(tmp_path):
    root = make_repo_copy(tmp_path, "repo_ann_derived")

    def shift_beat(d):
        d["beats"][0]["sample"] += 50
        d["beats"][0]["time_ms"] = round(d["beats"][0]["sample"] * 1000.0 / 360.0, 6)

    def relabel_segment(d):
        seg = next(s for s in d["rhythm_annotations"] if s["rhythm_label"] == "N")
        seg["rhythm_label"] = "VT"

    def inject_rhythm(d):
        d["rhythm_annotations"] = [{"start_sample": 0, "end_sample": 100, "start_ms": 0.0, "end_ms": 200.0, "rhythm_label": "AFIB"}]

    _mutate_annotation(root, "mitbih-108", shift_beat)
    _mutate_annotation(root, "mitbih-200", lambda d: d.__setitem__("rhythm_annotations", []))
    _mutate_annotation(root, "mitbih-201", lambda d: d["summary"]["symbol_counts"].__setitem__("N", 1))
    _mutate_annotation(root, "vfdb-426", relabel_segment)
    _mutate_annotation(root, "ptbxl-3", inject_rhythm)
    # Record-level copies feed case answers (beat_symbol_counts) and must follow the annotation document.
    mutate_json(root, "medical/datasets/records/mitbih-207.json", lambda d: d["labels"]["beat_symbol_counts"].__setitem__("N", 1))
    res = validate_annotations(root)
    assert not res["passed"]
    errors = "\n".join(res["errors"])
    for ecg_id, what in [("mitbih-108", "MIT-BIH beats"), ("mitbih-200", "MIT-BIH rhythm_annotations"),
                         ("mitbih-201", "MIT-BIH summary"), ("vfdb-426", "VFDB rhythm_annotations"),
                         ("ptbxl-3", "labels-only dataset must not synthesize annotations (rhythm_annotations"), ("mitbih-207", "record labels")]:
        assert f"{ecg_id}: {what}" in errors, (ecg_id, what, res["errors"][:20])


# --- FailureMigrations-4: protocol references ---------------------------------------------------------

def _mutate_case(root: Path, case_id: str, mutator) -> None:
    """Change the public case and its canonical copy together, so only the reference checks can notice."""
    mutate_json(root, f"public/data/cases/{case_id}.json", mutator)

    def in_source(doc):
        mutator(next(c for c in doc["cases"] if c["case_id"] == case_id))
    mutate_json(root, "medical/cases/cases.json", in_source)


def _field(case: dict, field_id: str) -> dict:
    return next(f for s in case["protocol"]["steps"] for f in s["fields"] if f["field_id"] == field_id)


@pytest.mark.parametrize(("case_id", "field_id", "change"), [
    ("case-chapman-JS00072", "axis_category", {"correct_ids": ["AXIS_NORMAL"]}),
    ("case-ptbxl-1222", "st_t", {"correct_ids": ["ST_T_NORMAL"]}),
    ("case-mitbih-114", "rhythm", {"correct_ids": ["DX-002"]}),
    ("case-mitbih-114", "rhythm", {"annotation_file": "medical/annotations/mitbih-200.json"}),
    ("case-mitbih-114", "hr_bpm", {"annotation_file": "medical/annotations/mitbih-200.json"}),
])
def test_changed_protocol_reference_is_rejected(tmp_path, case_id, field_id, change):
    root = make_repo_copy(tmp_path, "repo_protocol")
    _mutate_case(root, case_id, lambda c: _field(c, field_id)["reference"].update(change))
    res = validate_cases(root)
    assert not res["passed"]
    assert any(e.startswith(f"{case_id}: protocol references differ") for e in res["errors"]), res["errors"][:10]
    if "annotation_file" in change:
        assert any("is not the annotation of record" in e for e in res["errors"]), res["errors"][:10]
        check = _load_acceptance_check("check_case_design").check_protocol(root)
        assert any("не относится к записи" in str(f) for f in check.findings), check.findings[:5]


# --- FailureMigrations-5: stale generated files -------------------------------------------------------

def test_stale_generated_files_of_removed_records_are_rejected(tmp_path):
    root = make_repo_copy(tmp_path, "repo_orphans")
    ann = read_json(root / "medical" / "annotations" / "ptbxl-3.json")
    for rel in ("medical/annotations/ghost-999.json", "public/data/ecg/annotations/ghost-999.json"):
        write_json(root / rel, {**ann, "ecg_id": "ghost-999"})
    write_json(root / "medical" / "measurements" / "ghost-999.json", read_json(root / "medical" / "measurements" / "ptbxl-3.json"))
    (root / "public" / "data" / "ecg" / "signals" / "ghost-999.bin").write_bytes(b"\x00\x00" * 12)
    (root / "medical" / "lessons" / "markdown" / "L9-M9.md").write_text("# stale lesson\n", encoding="utf-8")
    for validator, where in [(validate_annotations, "medical/annotations"), (validate_annotations, "public/data/ecg/annotations"),
                             (validate_measurements, "medical/measurements"), (validate_signals, "public/data/ecg/signals"),
                             (validate_curriculum, "medical/lessons/markdown")]:
        res = validator(root)
        assert not res["passed"], where
        assert any(e.startswith(f"{where}: stale generated files") for e in res["errors"]), (where, res["errors"][:5])


def test_prune_stale_removes_only_files_outside_the_current_set(tmp_path):
    from common import prune_stale

    for name in ("a.json", "b.json", "c.bin", ".hidden.json.tmp"):
        (tmp_path / name).write_text("{}", encoding="utf-8")
    removed = prune_stale(tmp_path, "*.json", {"a"})
    assert [p.name for p in removed] == ["b.json"]
    assert sorted(p.name for p in tmp_path.iterdir()) == [".hidden.json.tmp", "a.json", "c.bin"]


# --- FailureMigrations-10: canonical cases.json -------------------------------------------------------

def test_cases_json_must_be_exactly_the_public_case_set(tmp_path):
    root = make_repo_copy(tmp_path, "repo_cases_src")

    def ghost(doc):
        doc["cases"].append({**doc["cases"][0], "case_id": "case-ghost"})
        doc["case_count"] += 1
    mutate_json(root, "medical/cases/cases.json", ghost)
    res = validate_cases(root)
    assert not res["passed"]
    assert any("cases.json case set differs from public cases" in e and "case-ghost" in e for e in res["errors"]), res["errors"][:5]

    root2 = make_repo_copy(tmp_path, "repo_cases_src_dup")
    mutate_json(root2, "medical/cases/cases.json", lambda d: d["cases"].append(d["cases"][0]))
    res2 = validate_cases(root2)
    assert any("duplicate case_id" in e for e in res2["errors"]), res2["errors"][:5]
    assert any("case_count" in e for e in res2["errors"]), res2["errors"][:5]


# --- GeneralBackstop-3: one expert-review contract ----------------------------------------------------

REVIEW = {"case_id": "case-ludb-1", "reviewer": "Dr. Test", "date": "2026-12-21", "verdict": "approved", "notes": "Checked."}


def _load_acceptance_check(name: str):
    path = ROOT / "acceptance" / "checks" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(f"_acc_{name}", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)  # type: ignore[union-attr]
    return module


@pytest.mark.parametrize(("entry", "valid", "approved"), [
    (REVIEW, True, True),
    ({**REVIEW, "verdict": "rejected"}, True, False),
    ({**REVIEW, "verdict": "changes_requested"}, True, False),
    ({k: v for k, v in REVIEW.items() if k != "notes"}, False, False),
    ({**REVIEW, "notes": "  "}, False, False),
    ({k: v for k, v in REVIEW.items() if k != "reviewer"}, False, False),
    ({**REVIEW, "date": "21.12.2026"}, False, False),
    ({**REVIEW, "date": "2026-02-30"}, False, False),
    ({**REVIEW, "verdict": "ok"}, False, False),
    ({**REVIEW, "object_id": "case-ludb-1"}, False, False),
    ({k: v for k, v in REVIEW.items() if k != "case_id"}, False, False),
])
def test_expert_review_entry_contract(tmp_path, entry, valid, approved):
    assert (expert_review_errors([entry]) == []) is valid
    assert ("case-ludb-1" in approved_review_ids([entry])["case_id"]) is approved
    path = tmp_path / "expert_reviews.json"
    path.write_text(json.dumps({"policy": "p", "reviews": [entry], "schema_version": "1.0.0"}), encoding="utf-8")
    for name in ("check_inventory", "check_case_design"):
        assert ("case-ludb-1" in _load_acceptance_check(name).approved_reviews(path, "case_id")) is approved, name


def _mark_expert_reviewed(root: Path, case_id: str) -> None:
    _mutate_case(root, case_id, lambda c: c.__setitem__("expert_review_status", "expert_reviewed"))
    mutate_json(root, "public/data/cases/index.json",
                lambda d: next(c for c in d["cases"] if c["case_id"] == case_id).__setitem__("expert_review_status", "expert_reviewed"))


def test_expert_reviewed_case_needs_an_approved_case_id_entry_everywhere(tmp_path):
    case_id = next(c["case_id"] for c in read_json(ROOT / "medical" / "cases" / "cases.json")["cases"]
                   if c["expert_review_status"] == "not_expert_reviewed")
    inventory, design = _load_acceptance_check("check_inventory"), _load_acceptance_check("check_case_design")
    for verdict, accepted in [("rejected", False), ("changes_requested", False), ("approved", True)]:
        root = make_repo_copy(tmp_path, f"repo_review_{verdict}")
        _mark_expert_reviewed(root, case_id)
        mutate_json(root, "medical/review/expert_reviews.json",
                    lambda d, v=verdict: d["reviews"].append({**REVIEW, "case_id": case_id, "verdict": v}))
        res = validate_cases(root)
        overclaim = [e for e in res["errors"] if e.startswith(f"{case_id}: expert_reviewed without")]
        assert (not overclaim) is accepted, (verdict, res["errors"][:5])
        if accepted:
            assert res["passed"], res["errors"][:5]
        inv = inventory.check_invariants(root)
        assert (not [f for f in inv.findings if case_id in str(f)]) is accepted, (verdict, inv.findings[:5])
        marker = design.check_expert_marker(root)
        assert (not [f for f in marker.findings if case_id in str(f)]) is accepted, (verdict, marker.findings[:5])
