#!/usr/bin/env python3
"""Build a reproducible stratified Playwright medical-ECG test manifest.

Constraints enforced (fail-closed):
- at least ceil(total_unique_ecgs * 0.20) unique records
- at least one record for every represented diagnosis
- at least one record for every represented dataset
- at least one record for every source WFDB format and lead layout
- at least one record for every medical section
- all records for diagnoses with <= 2 published examples (rare-pathology uplift)
- minimum/maximum duration, lead-count and sampling-frequency boundary records
- seeded, deterministic selection (never simply the first 20%)
"""
from __future__ import annotations

import argparse
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    FIXTURES_DIR,
    MEDICAL,
    PUBLIC_DATA,
    ensure_dirs,
    read_json,
    seeded_rank,
    write_json,
)

SEED = "ecg-e2e-manifest-v1"
MANIFEST_VERSION = "1.0.0"
ALGORITHM_VERSION = "stratified-rarity-boundary-v1"
CRITICAL_TOPICS = [
    "DX-032", "DX-030", "DX-033", "DX-047", "DX-043", "DX-044",
    "DX-020", "DX-019", "DX-081", "DX-083", "DX-091", "DX-109",
    "DX-049", "DX-037", "DX-039", "DX-040", "DX-041",
]


def _catalog() -> list[dict[str, Any]]:
    cases_index = read_json(PUBLIC_DATA / "cases" / "index.json")["cases"]
    records_dir = MEDICAL / "datasets" / "records"
    out = []
    for c in cases_index:
        rec = read_json(records_dir / f"{c['ecg_id']}.json")
        case = read_json(PUBLIC_DATA / "cases" / f"{c['case_id']}.json")
        diag_ids = [nd["taxonomy_id"] for nd in case["normalized_diagnoses"]]
        formats = [rec["source_format"]]
        out.append(
            {
                "case_id": c["case_id"],
                "ecg_id": c["ecg_id"],
                "dataset_id": c["dataset_id"],
                "dataset_version": rec["dataset_version"],
                "source_format": rec["source_format"],
                "n_leads": rec["n_leads"],
                "lead_layout": "12-lead" if rec["n_leads"] == 12 else f"{rec['n_leads']}-lead",
                "sampling_frequency_hz": rec["sampling_frequency_hz"],
                "duration_seconds": rec["duration_seconds"],
                "n_samples": rec["n_samples"],
                "diagnosis_ids": diag_ids,
                "all_taxonomy_ids": diag_ids if diag_ids else ["EXT-19"],
                "non_annotation_diagnosis_ids": diag_ids if rec["dataset_id"] != "mit-bih-arrhythmia" else [],
                "sections": c["sections"] if c["sections"] else ["measurement"],
                "task_types": c["task_types"],
                "has_annotations": c["has_annotations"],
                "has_measurements": c["has_measurements"],
                "annotation_types": sorted(
                    {
                        "beat" if rec["dataset_id"] == "mit-bih-arrhythmia" else "",
                        "delineation" if rec["dataset_id"] in {"ludb", "qtdb"} else "",
                        "rhythm" if rec["dataset_id"] == "vfdb" else "",
                    }
                    - {""}
                )
                or ["labels_only"],
                "critical_topics": sorted(set(diag_ids) & set(CRITICAL_TOPICS)),
                "difficulty": c["difficulty"],
                "focus": c["focus"],
            }
        )
    return sorted(out, key=lambda x: x["ecg_id"])


def _choose(cat: list[dict[str, Any]], seed: str) -> dict[str, Any]:
    return sorted(cat, key=lambda x: seeded_rank(seed, x["ecg_id"]))[0]


def build_selection(catalog: list[dict[str, Any]], seed: str) -> tuple[list[str], dict[str, Any]]:
    by_id = {x["ecg_id"]: x for x in catalog}
    diagnoses: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in catalog:
        for tid in item["all_taxonomy_ids"]:
            diagnoses[tid].append(item)
    total = len(catalog)
    target = math.ceil(total * 0.20)
    selected: dict[str, list[str]] = {}

    def add(item: dict[str, Any], reason: str):
        reasons = selected.setdefault(item["ecg_id"], [])
        if reason not in reasons:
            reasons.append(reason)

    # Diagnosis coverage: all records for rare (<=2) diagnoses, one seeded record otherwise.
    rare_topics = []
    for tid, items in sorted(diagnoses.items()):
        if len(items) <= 2:
            rare_topics.append({"taxonomy_id": tid, "count": len(items)})
            for item in items:
                add(item, f"all_rare_diagnosis_records:{tid}")
        else:
            add(_choose(items, f"{seed}:diagnosis:{tid}"), f"diagnosis_coverage:{tid}")

    # Dataset / format / lead layout / section / annotation type / task type coverage.
    for field, label in [
        ("dataset_id", "dataset"),
        ("source_format", "format"),
        ("lead_layout", "lead_layout"),
        ("difficulty", "difficulty"),
    ]:
        groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for item in catalog:
            groups[str(item[field])].append(item)
        for value, items in sorted(groups.items()):
            add(_choose(items, f"{seed}:{field}:{value}"), f"{label}_coverage:{value}")
    for field, label in [("sections", "section"), ("annotation_types", "annotation_type"), ("task_types", "task_type")]:
        groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for item in catalog:
            for value in item[field]:
                groups[str(value)].append(item)
        for value, items in sorted(groups.items()):
            add(_choose(items, f"{seed}:{field}:{value}"), f"{label}_coverage:{value}")

    # Critical topics: ensure at least one record each (rare topics already all included).
    for tid in CRITICAL_TOPICS:
        items = diagnoses.get(tid, [])
        if items:
            add(_choose(items, f"{seed}:critical:{tid}"), f"critical_topic:{tid}")

    # Boundary scenarios: min/max duration, leads, sampling frequency, sample count.
    for field in ["duration_seconds", "n_leads", "sampling_frequency_hz", "n_samples"]:
        vals = sorted({float(x[field]) for x in catalog})
        if len(vals) >= 2:
            for idx, bound, name in [(0, vals[0], "min"), (-1, vals[-1], "max")]:
                items = [x for x in catalog if float(x[field]) == float(bound)]
                add(_choose(items, f"{seed}:boundary:{field}:{name}"), f"boundary_{field}_{name}:{bound}")

    # Fill to target if still below minimum (round-robin by diagnosis/dataset strata).
    if len(selected) < target:
        remaining = [x for x in catalog if x["ecg_id"] not in selected]
        remaining.sort(
            key=lambda x: seeded_rank(
                f"{seed}:fill:{x['dataset_id']}:{x['difficulty']}:{(x['diagnosis_ids'] or ['annotation'])[0]}",
                x["ecg_id"],
            )
        )
        for item in remaining:
            if len(selected) >= target:
                break
            add(item, "fill_to_minimum_20_percent")

    selected_ids = sorted(selected)
    info = {
        "diagnoses": diagnoses,
        "selected_reasons": selected,
        "target": target,
        "rare_topics": rare_topics,
    }
    return selected_ids, info


def validate_selection(catalog: list[dict[str, Any]], selected_ids: list[str]) -> dict[str, Any]:
    by_id = {x["ecg_id"]: x for x in catalog}
    selected = [by_id[i] for i in selected_ids]
    total = len(catalog)
    minimum = math.ceil(total * 0.20)
    diag_counts = Counter(tid for item in catalog for tid in item["all_taxonomy_ids"])
    sel_diag = Counter(tid for item in selected for tid in item["all_taxonomy_ids"])
    missing_diagnoses = sorted(set(diag_counts) - set(sel_diag))
    rare = [tid for tid, n in diag_counts.items() if n <= 2]
    rare_all_selected = all(sel_diag[tid] == diag_counts[tid] for tid in rare)
    datasets = sorted({x["dataset_id"] for x in catalog})
    formats = sorted({x["source_format"] for x in catalog})
    layouts = sorted({x["lead_layout"] for x in catalog})
    sections = sorted({s for x in catalog for s in x["sections"]})
    annotation_types = sorted({a for x in catalog for a in x["annotation_types"]})
    constraints = {
        "min_20_percent": len(selected) >= minimum,
        "one_per_represented_diagnosis": len(missing_diagnoses) == 0,
        "one_per_dataset": sorted({x["dataset_id"] for x in selected}) == datasets,
        "one_per_source_format": sorted({x["source_format"] for x in selected}) == formats,
        "one_per_lead_layout": sorted({x["lead_layout"] for x in selected}) == layouts,
        "all_medical_sections_represented": sorted({s for x in selected for s in x["sections"]}) == sections,
        "all_annotation_types_represented": sorted({a for x in selected for a in x["annotation_types"]}) == annotation_types,
        "rare_diagnoses_all_records_included": rare_all_selected,
        "boundary_duration_both_ends": any(x["duration_seconds"] == min(c["duration_seconds"] for c in catalog) for x in selected) and any(x["duration_seconds"] == max(c["duration_seconds"] for c in catalog) for x in selected),
        "boundary_leads_both_ends": any(x["n_leads"] == min(c["n_leads"] for c in catalog) for x in selected) and any(x["n_leads"] == max(c["n_leads"] for c in catalog) for x in selected),
        "boundary_fs_both_ends": any(x["sampling_frequency_hz"] == min(c["sampling_frequency_hz"] for c in catalog) for x in selected) and any(x["sampling_frequency_hz"] == max(c["sampling_frequency_hz"] for c in catalog) for x in selected),
    }
    return {
        "total_unique_ecgs": total,
        "sample_count": len(selected),
        "required_min_count": minimum,
        "coverage_percent": round(100.0 * len(selected) / total, 2) if total else 0.0,
        "constraints": constraints,
        "missing_diagnoses": missing_diagnoses,
        "wide_checks": {
            "datasets_total": datasets,
            "formats_total": formats,
            "lead_layouts_total": layouts,
            "sections_total": sections,
            "annotation_types_total": annotation_types,
        },
        "diagnosis_strata": {
            tid: {"total_records": diag_counts[tid], "selected_records": sel_diag.get(tid, 0), "rare_all_included": (sel_diag.get(tid, 0) == diag_counts[tid]) if diag_counts[tid] <= 2 else None}
            for tid in sorted(diag_counts)
        },
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--rotation-index", type=int, default=0, help="write additional rotation manifest using remaining records")
    args = parser.parse_args()
    ensure_dirs()
    catalog = _catalog()
    if not catalog:
        raise SystemExit("No cases found; run build_clinical_cases.py first")
    selected_ids, info = build_selection(catalog, SEED)
    validation = validate_selection(catalog, selected_ids)
    failed = [k for k, v in validation["constraints"].items() if not v]
    if failed:
        print(f"STRATIFICATION VALIDATION FAILED: {failed}", file=sys.stderr)
        return 1
    by_id = {x["ecg_id"]: x for x in catalog}
    selected_entries = []
    for ecg_id in selected_ids:
        item = dict(by_id[ecg_id])
        item["selection_reasons"] = info["selected_reasons"][ecg_id]
        item["focus"] = item.get("focus")
        selected_entries.append(item)
    manifest = {
        "schema_version": MANIFEST_VERSION,
        "manifest_version": MANIFEST_VERSION,
        "algorithm_version": ALGORITHM_VERSION,
        "seed": SEED,
        "sampling_policy": "Stratified seeded selection: all rare-diagnosis records, >=1 per diagnosis/dataset/format/lead layout/section/annotation type, critical topics, min/max boundaries, then deterministic fill to at least 20%.",
        "constraints_required": [
            "min_20_percent",
            "one_per_represented_diagnosis",
            "one_per_dataset",
            "one_per_source_format",
            "one_per_lead_layout",
            "all_medical_sections_represented",
            "all_annotation_types_represented",
            "rare_diagnoses_all_records_included",
            "boundary_duration_both_ends",
            "boundary_leads_both_ends",
            "boundary_fs_both_ends",
        ],
        **validation,
        "rare_topics": info["rare_topics"],
        "selected": selected_entries,
    }
    write_json(FIXTURES_DIR / "ecg_e2e_manifest.json", manifest)
    print(
        f"Wrote manifest: {validation['sample_count']}/{validation['total_unique_ecgs']} "
        f"({validation['coverage_percent']}%, required >= {validation['required_min_count']}), "
        f"diagnoses={len(validation['diagnosis_strata'])}, all constraints passed"
    )
    if args.rotation_index > 0:
        remaining = [x for x in catalog if x["ecg_id"] not in set(selected_ids)]
        rseed = f"{SEED}:rotation:{args.rotation_index}"
        remaining.sort(key=lambda x: seeded_rank(rseed, x["ecg_id"]))
        rotation = {
            "schema_version": MANIFEST_VERSION,
            "rotation_index": args.rotation_index,
            "rotation_seed": rseed,
            "base_manifest_version": MANIFEST_VERSION,
            "base_seed": SEED,
            "note": "Optional rotation sample from records not in the base manifest, for expanding coverage across runs. It does not replace the release-gated base manifest.",
            "remaining_count": len(remaining),
            "selected": [
                {
                    "ecg_id": x["ecg_id"],
                    "case_id": x["case_id"],
                    "dataset_id": x["dataset_id"],
                    "rotation_reason": f"rotation_{args.rotation_index}",
                }
                for x in remaining[: max(1, math.ceil(len(catalog) * 0.20))]
            ],
        }
        write_json(FIXTURES_DIR / f"ecg_e2e_rotation_{args.rotation_index}.json", rotation)
        print(f"Wrote rotation manifest with {len(rotation['selected'])} additional records (remaining={len(remaining)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
