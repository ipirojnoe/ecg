#!/usr/bin/env python3
"""Python mutation/negative-defect harness for medical validators.

Creates isolated hardlinked copies, injects one defect at a time, and requires
the corresponding fail-closed validator to reject the artifact. Reports kill ratio.
"""
from __future__ import annotations

import json
import os
import shutil
import struct
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import read_json, write_json  # noqa: E402
from validation_lib import (  # noqa: E402
    detect_duplicates,
    validate_annotations,
    validate_cases,
    validate_curriculum,
    validate_knowledge,
    validate_licenses,
    validate_measurements,
    validate_public_sync,
    validate_signals,
    validate_sources,
)


def copy_repo(base: Path, name: str) -> Path:
    dst = base / name
    dst.mkdir(parents=True)
    for rel in ["medical", "public", "tests/reference", "tests/fixtures"]:
        shutil.copytree(ROOT / rel, dst / rel)
    os.symlink(ROOT / ".cache", dst / ".cache")
    for rel in ["LICENSE", "LICENSE-CONTENT.md", "NOTICE.md", ".gitignore", "MEDICAL_REVIEW_REQUIRED.md"]:
        shutil.copy2(ROOT / rel, dst / rel)
    (dst / "medical" / "reports").mkdir(parents=True)
    return dst


def atomic_replace(path: Path, data: bytes) -> None:
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass
        raise


def edit_json(root: Path, rel: str, fn) -> None:
    p = root / rel
    data = json.loads(p.read_text(encoding="utf-8"))
    fn(data)
    write_json(p, data)


def mutations():
    def flip_signal(root):
        p = root / "public/data/ecg/signals/ptbxl-3.bin"
        b = bytearray(p.read_bytes())
        b[20] ^= 0xFF
        atomic_replace(p, bytes(b))

    def wrong_fs(root):
        edit_json(root, "medical/datasets/records/ptbxl-3.json", lambda d: d.__setitem__("sampling_frequency_hz", 100.0))

    def swapped_leads(root):
        def m(d):
            d["leads"][0], d["leads"][1] = d["leads"][1], d["leads"][0]
        edit_json(root, "medical/datasets/records/ptbxl-3.json", m)

    def zero_gain(root):
        edit_json(root, "medical/datasets/records/ptbxl-3.json", lambda d: d["calibration"]["gain_per_mv"].__setitem__(0, 0.0))

    def inverted_polarity(root):
        p = root / "public/data/ecg/signals/ptbxl-3.bin"
        vals = list(struct.unpack("<" + "h" * (len(p.read_bytes()) // 2), p.read_bytes()))
        vals = [-v if v != -32768 else 32767 for v in vals]
        atomic_replace(p, struct.pack("<" + "h" * len(vals), *vals))

    def shifted_annotation(root):
        def m(d):
            d["events"][0]["sample"] += 7
        edit_json(root, "medical/annotations/ludb-1.json", m)

    def annotation_oob(root):
        def m(d):
            d["events"][0]["sample"] = 999999
            d["events"][0]["time_ms"] = 1999998.0
        edit_json(root, "medical/annotations/ludb-1.json", m)

    def deleted_mit_event(root):
        def m(d):
            d["events"] = d["events"][1:]
            d["beats"] = d["beats"][1:]
        edit_json(root, "medical/annotations/mitbih-200.json", m)

    def inflated_tolerance(root):
        edit_json(root, "medical/measurements/ludb-1.json", lambda d: d["tolerance"].__setitem__("interval_ms", 50.0))

    def altered_measurement(root):
        def m(d):
            d["beats"][0]["rr_ms"] = (d["beats"][0]["rr_ms"] or 0) + 100.0
        edit_json(root, "medical/measurements/ludb-1.json", m)

    def substituted_answer(root):
        def m(d):
            for t in d["tasks"]:
                if t["type"] == "numeric":
                    t["answer"]["value"] += 150.0
                    break
        edit_json(root, "public/data/cases/case-ludb-1.json", m)

    def removed_criteria(root):
        edit_json(root, "public/data/cases/case-ludb-1.json", lambda d: d["tasks"][0].__setitem__("criteria_ids", []))

    def fabricated_history(root):
        edit_json(root, "public/data/cases/case-ludb-1.json", lambda d: d["patient_context"].__setitem__("anamnesis", "fabricated"))

    def changed_threshold(root):
        def m(d):
            for c in d["criteria"]:
                if c["criterion_id"] == "CRIT-PR-LONG":
                    c["threshold"] = 350
        edit_json(root, "medical/criteria/criteria.json", m)

    def missing_source_quote(root):
        edit_json(root, "medical/evidence/claims.json", lambda d: d["claims"][0].__setitem__("quote", "fabricated quote not in source"))

    def disallowed_license(root):
        edit_json(root, "medical/datasets/registry.json", lambda d: d["datasets"][0].__setitem__("license", "GPL-3.0"))

    def duplicate_signal(root):
        rec = read_json(root / "medical/datasets/records/ptbxl-3.json")
        rec["ecg_id"] = "ptbxl-3-copy"
        write_json(root / "medical/datasets/records/ptbxl-3-copy.json", rec)

    def deleted_ludb_annotation(root):
        edit_json(root, "medical/annotations/ludb-1.json", lambda d: d.__setitem__("beats", d["beats"][:-1]))

    def qtdb_rr_reference_tamper(root):
        def m(d):
            d["beats"][0]["rr_reference"]["rr_ms"] = 999.0
        edit_json(root, "medical/annotations/qtdb-sel100.json", m)

    def qtdb_measurement_rr_tamper(root):
        def m(d):
            d["beats"][0]["rr_ms"] = 999.0
        edit_json(root, "medical/measurements/qtdb-sel100.json", m)

    def ludb_measurement_samples_tamper(root):
        def m(d):
            d["beats"][0]["samples"]["r_peak"] = 999999
        edit_json(root, "medical/measurements/ludb-1.json", m)

    def deleted_measurement_row(root):
        edit_json(root, "medical/measurements/ludb-1.json", lambda d: d.__setitem__("beats", d["beats"][1:]))

    def fabricated_patient_note(root):
        edit_json(root, "public/data/cases/case-ludb-1.json", lambda d: d["patient_context"].__setitem__("note", "Fabricated history: chest pain for 3 days"))
        edit_json(root, "medical/cases/cases.json", lambda d: next(c for c in d["cases"] if c["case_id"] == "case-ludb-1")["patient_context"].__setitem__("note", "Fabricated history: chest pain for 3 days"))

    def tampered_ecg_summary(root):
        edit_json(root, "public/data/cases/case-ludb-1.json", lambda d: d["ecg_summary"].__setitem__("n_leads", 999))

    def cases_index_ghost(root):
        edit_json(root, "public/data/cases/index.json", lambda d: d["cases"].append({"case_id": "case-ghost"}))

    def variant_base_threshold(root):
        def m(d):
            for c in d["criteria"]:
                if c["criterion_id"] == "CRIT-QT-PROLONGED":
                    c["threshold"] = 9999
        edit_json(root, "medical/criteria/criteria.json", m)

    def variant_missing_claim_id(root):
        def m(d):
            for c in d["criteria"]:
                if c["criterion_id"] == "CRIT-QT-PROLONGED":
                    del c["variants"][0]["claim_id"]
        edit_json(root, "medical/criteria/criteria.json", m)

    def card_prose_threshold(root):
        def m(d):
            for c in d["cards"]:
                if c["taxonomy_id"] == "DX-010":
                    c["mandatory_features"][0]["text"] = "QRS <999 мс."
        edit_json(root, "medical/knowledge/cards.json", m)

    def curriculum_fabricated_claim(root):
        def m(d):
            d["modules"][0]["theory"][0]["paragraphs"][0]["claim_ids"] = ["CLM-FAKE-NOT-REAL"]
        edit_json(root, "medical/lessons/curriculum.json", m)

    def public_claims_quote_tamper(root):
        def m(d):
            d["claims"][0]["quote"] = "fabricated public quote not found in cache"
        edit_json(root, "public/data/medical/claims.json", m)

    def public_record_metadata_tamper(root):
        edit_json(root, "public/data/ecg/records/ptbxl-3.json", lambda d: d["metadata"].__setitem__("age", "999"))

    def schema_file_weakened(root):
        def m(d):
            d["additionalProperties"] = True
            d["required"] = []
        edit_json(root, "medical/schemas/taxonomy.schema.json", m)

    def selection_missing_dataset_file(root):
        edit_json(root, "medical/datasets/selection.json", lambda d: d["datasets"]["ptb-xl-plus"]["dataset_files"].append("labels/missing.csv"))

    def validate_schema_wrapper(root):
        from validate_schemas import validate_schemas

        return validate_schemas(root)[1]

    return [
        ("flip_signal_byte", flip_signal, validate_signals),
        ("wrong_sampling_frequency", wrong_fs, validate_signals),
        ("swapped_leads", swapped_leads, validate_signals),
        ("zero_gain", zero_gain, validate_signals),
        ("inverted_polarity", inverted_polarity, validate_signals),
        ("shifted_annotation", shifted_annotation, validate_annotations),
        ("out_of_bounds_annotation", annotation_oob, validate_annotations),
        ("deleted_mitbih_event", deleted_mit_event, validate_annotations),
        ("inflated_measurement_tolerance", inflated_tolerance, validate_measurements),
        ("altered_measurement_value", altered_measurement, validate_measurements),
        ("substituted_case_answer", substituted_answer, validate_cases),
        ("removed_task_criteria", removed_criteria, validate_cases),
        ("fabricated_patient_history", fabricated_history, validate_cases),
        ("changed_diagnostic_threshold", changed_threshold, validate_knowledge),
        ("missing_source_quote", missing_source_quote, validate_sources),
        ("disallowed_license", disallowed_license, validate_licenses),
        ("duplicate_signal_record", duplicate_signal, detect_duplicates),
        ("deleted_ludb_annotation", deleted_ludb_annotation, validate_annotations),
        ("qtdb_rr_reference_tamper", qtdb_rr_reference_tamper, validate_annotations),
        ("qtdb_measurement_rr_tamper", qtdb_measurement_rr_tamper, validate_measurements),
        ("ludb_measurement_samples_tamper", ludb_measurement_samples_tamper, validate_measurements),
        ("deleted_measurement_row", deleted_measurement_row, validate_measurements),
        ("fabricated_patient_note", fabricated_patient_note, validate_cases),
        ("tampered_ecg_summary", tampered_ecg_summary, validate_cases),
        ("cases_index_ghost", cases_index_ghost, validate_cases),
        ("variant_base_threshold", variant_base_threshold, validate_knowledge),
        ("variant_missing_claim_id", variant_missing_claim_id, validate_knowledge),
        ("card_prose_threshold", card_prose_threshold, validate_knowledge),
        ("curriculum_fabricated_claim", curriculum_fabricated_claim, validate_curriculum),
        ("public_claims_quote_tamper", public_claims_quote_tamper, validate_public_sync),
        ("public_record_metadata_tamper", public_record_metadata_tamper, validate_public_sync),
        ("schema_file_weakened", schema_file_weakened, validate_schema_wrapper),
        ("selection_missing_dataset_file", selection_missing_dataset_file, validate_signals),
    ]


# Pinned inventory of deliberate defects: dropping or renaming one fails the
# harness and tests/medical/test_negative_mutations.py instead of silently lowering the kill-ratio base.
EXPECTED_MUTATIONS = (
    "flip_signal_byte",
    "wrong_sampling_frequency",
    "swapped_leads",
    "zero_gain",
    "inverted_polarity",
    "shifted_annotation",
    "out_of_bounds_annotation",
    "deleted_mitbih_event",
    "inflated_measurement_tolerance",
    "altered_measurement_value",
    "substituted_case_answer",
    "removed_task_criteria",
    "fabricated_patient_history",
    "changed_diagnostic_threshold",
    "missing_source_quote",
    "disallowed_license",
    "duplicate_signal_record",
    "deleted_ludb_annotation",
    "qtdb_rr_reference_tamper",
    "qtdb_measurement_rr_tamper",
    "ludb_measurement_samples_tamper",
    "deleted_measurement_row",
    "fabricated_patient_note",
    "tampered_ecg_summary",
    "cases_index_ghost",
    "variant_base_threshold",
    "variant_missing_claim_id",
    "card_prose_threshold",
    "curriculum_fabricated_claim",
    "public_claims_quote_tamper",
    "public_record_metadata_tamper",
    "schema_file_weakened",
    "selection_missing_dataset_file",
)


def inventory_errors(muts) -> list[str]:
    names = [m[0] for m in muts]
    errors = []
    if len(names) != len(set(names)):
        errors.append(f"duplicate mutation names: {sorted({n for n in names if names.count(n) > 1})}")
    missing = [n for n in EXPECTED_MUTATIONS if n not in names]
    extra = [n for n in names if n not in EXPECTED_MUTATIONS]
    if missing:
        errors.append(f"pinned mutations missing: {missing}")
    if extra:
        errors.append(f"mutations not in EXPECTED_MUTATIONS (pin them): {extra}")
    return errors


def main() -> int:
    muts = mutations()
    inventory = inventory_errors(muts)
    if inventory:
        print("Python mutation inventory differs from EXPECTED_MUTATIONS:", *inventory, sep="\n  ", file=sys.stderr)
        return 1
    report = {"schema_version": "1.0.0", "mutations": [], "total": 0, "killed": 0, "survived": []}
    with tempfile.TemporaryDirectory(prefix="ecg-mutation-") as td:
        base = Path(td)
        for name, mutate, validator in muts:
            root = copy_repo(base, name)
            mutate(root)
            res = validator(root)
            killed = not res.get("passed", True)
            report["mutations"].append({"name": name, "validator": res.get("validator"), "killed": killed, "error_sample": (res.get("errors") or [""])[0][:160]})
            report["total"] += 1
            if killed:
                report["killed"] += 1
            else:
                report["survived"].append(name)
            print(f"{'KILLED' if killed else 'SURVIVED'} {name} ({res.get('validator')})")
    report["kill_ratio"] = round(report["killed"] / report["total"], 4) if report["total"] else 0.0
    out = ROOT / "reports" / "python_mutation_report.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    write_json(out, report)
    print(f"Python mutation kill ratio: {report['killed']}/{report['total']} = {report['kill_ratio'] * 100:.1f}%")
    return 0 if not report["survived"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
