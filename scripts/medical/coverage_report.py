#!/usr/bin/env python3
"""Build the Medical Coverage Matrix and missing-materials reports."""
from __future__ import annotations

from collections import defaultdict
from pathlib import Path
from typing import Any

from common import ROOT, read_json, write_json

VALIDATION_KEYS = ["sources", "schemas", "knowledge", "curriculum", "signals", "annotations", "measurements", "cases", "public_sync", "licenses", "duplicates"]
EXPERT_ANNOTATION_DATASETS = {"ludb", "qtdb", "mit-bih-arrhythmia", "vfdb"}
MANUAL_DELINEATION_DATASETS = {"ludb", "qtdb"}


def build_coverage(root: Path = ROOT) -> dict[str, Any]:
    med = root / "medical"
    errors: list[str] = []
    taxonomy = read_json(med / "taxonomy" / "taxonomy.json")
    cards = {c["taxonomy_id"]: c for c in read_json(med / "knowledge" / "cards.json")["cards"]}
    criteria = read_json(med / "criteria" / "criteria.json")["criteria"]
    records = [read_json(p) for p in sorted((med / "datasets" / "records").glob("*.json"))]
    annotations = {p.stem: read_json(p) for p in sorted((med / "annotations").glob("*.json"))}
    measurements = {p.stem: read_json(p) for p in sorted((med / "measurements").glob("*.json"))}
    cases = [read_json(p) for p in sorted((root / "public" / "data" / "cases").glob("case-*.json"))]
    manifest_path = root / "tests" / "fixtures" / "ecg_e2e_manifest.json"
    manifest = read_json(manifest_path) if manifest_path.exists() else {"selected": []}
    validation_path = med / "coverage" / "validation_results.json"
    validation = read_json(validation_path) if validation_path.exists() else {}
    val_flags = {k: bool(validation.get(k, {}).get("passed", False)) for k in VALIDATION_KEYS}
    source_validated = val_flags["sources"] and val_flags["schemas"]
    all_validated = all(val_flags.values())

    items = taxonomy["items"]
    if taxonomy.get("mandatory_count") != 113:
        errors.append("taxonomy mandatory_count must be 113")
    mandatory_items = [x for x in items if x["kind"] == "mandatory"]
    if len(mandatory_items) != 113:
        errors.append(f"Expected 113 mandatory topics, got {len(mandatory_items)}")
    if sorted(x["taxonomy_number"] for x in mandatory_items) != list(range(1, 114)):
        errors.append("Mandatory taxonomy numbering must be exactly 1..113 without gaps")
    if len({x["id"] for x in items}) != len(items):
        errors.append("Duplicate taxonomy ids")

    criteria_by_topic: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for c in criteria:
        for tid in c["taxonomy_ids"]:
            criteria_by_topic[tid].append(c)

    records_by_topic: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for rec in records:
        for nd in rec.get("normalized_diagnoses", []):
            records_by_topic[nd["taxonomy_id"]].append(rec)
    manifest_selected = {x["ecg_id"] for x in manifest.get("selected", [])}
    e2e_by_topic: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for rec in records:
        if rec["ecg_id"] in manifest_selected:
            for nd in rec.get("normalized_diagnoses", []):
                e2e_by_topic[nd["taxonomy_id"]].append(rec)

    tasks_by_topic: dict[str, int] = defaultdict(int)
    for case in cases:
        for t in case["tasks"]:
            if t["type"] == "multi_select":
                for cid in t.get("correct_ids", []):
                    if cid.startswith(("DX-", "EXT-")):
                        tasks_by_topic[cid] += 1
            elif t["type"] == "grouped_select":
                for g in t["groups"]:
                    for cid in g.get("correct_ids", []):
                        tasks_by_topic[cid] += 1
            elif t["type"] == "numeric":
                for cid in ["EXT-04", "EXT-06", "EXT-08"]:
                    tasks_by_topic[cid] += 1
        # Annotation task contributes to EXT-19 data literacy topic.
        if any(t["task_id"].endswith("-annotations") for t in case["tasks"]):
            tasks_by_topic["EXT-19"] += 1

    matrix: list[dict[str, Any]] = []
    for item in items:
        tid = item["id"]
        card = cards.get(tid)
        if not card:
            errors.append(f"Missing knowledge card for {tid}")
            continue
        crits = criteria_by_topic.get(tid, [])
        structured = [c for c in crits if c.get("threshold") is not None or c.get("variants") or c.get("automatable") == "mathematical"]
        recs = records_by_topic.get(tid, [])
        topic_sources = sorted(set(card.get("source_ids", [])) | {s for c in crits for s in c.get("source_ids", [])})
        licenses_ok = all(r.get("publish_permission") == "allowed_by_dataset_license" for r in recs) if recs else True
        expert_annotated = [
            r for r in recs
            if r["dataset_id"] in EXPERT_ANNOTATION_DATASETS and annotations.get(r["ecg_id"], {}).get("available")
        ]
        manual_delineated = [
            r for r in recs
            if r["dataset_id"] in MANUAL_DELINEATION_DATASETS and annotations.get(r["ecg_id"], {}).get("available")
        ]
        patients = {r.get("metadata", {}).get("patient_id") for r in recs if r.get("metadata", {}).get("patient_id")}
        script_validated = len(recs) if (all_validated and recs) else (len(recs) if val_flags["signals"] and val_flags["annotations"] and recs else 0)
        e2e_recs = e2e_by_topic.get(tid, [])
        has_theory = bool(card.get("definition") and card.get("definition", {}).get("text")) and card.get("verification_status") != "draft"
        if card.get("verification_status") == "draft":
            status = "draft"
        elif not card.get("claim_ids"):
            status = "source_linked"
        elif not source_validated:
            status = "source_linked"
        elif not all_validated:
            status = "source_verified"
        elif not licenses_ok:
            status = "source_verified"
        else:
            status = "publishable"
        practice_status = "no_real_ecg" if not recs else ("has_tasks" if tasks_by_topic.get(tid, 0) > 0 else "real_ecg_no_tasks")
        matrix.append(
            {
                "taxonomy_id": tid,
                "taxonomy_number": item["taxonomy_number"],
                "kind": item["kind"],
                "section": item["section"],
                "section_title": item["section_title"],
                "name_ru": item["name_ru"],
                "name_en": item["name_en"],
                "theory": has_theory,
                "source_count": len(topic_sources),
                "source_ids": topic_sources,
                "has_verified_sources": bool(card.get("claim_ids")) and source_validated,
                "criteria_count": len(crits),
                "structured_criteria_count": len(structured),
                "criteria_ids": [c["criterion_id"] for c in crits],
                "real_ecg_count": len(recs),
                "expert_annotated_ecg_count": len(expert_annotated),
                "manual_delineation_ecg_count": len(manual_delineated),
                "auto_annotated_ecg_count": 0,
                "task_count": tasks_by_topic.get(tid, 0),
                "unique_patient_count": len(patients),
                "script_validated_ecg_count": script_validated,
                "e2e_covered_ecg_count": len(e2e_recs),
                "publish_permission": "allowed_by_dataset_license" if licenses_ok and recs else ("no_ecg_data" if not recs else "review_required"),
                "medical_review_status": "not_expert_reviewed",
                "expert_reviewed": False,
                "status": status,
                "practice_status": practice_status,
                "status_note": "Automated source/checksum validation only; not physician reviewed. publishable means source/license/automated checks cleared, not expert medical validation.",
            }
        )

    mandatory_ids = {x["id"] for x in mandatory_items}
    missing = {
        "mandatory_topics_without_real_ecg": sorted(
            [m["taxonomy_id"] for m in matrix if m["kind"] == "mandatory" and m["real_ecg_count"] == 0]
        ),
        "additional_topics_without_real_ecg": sorted(
            [m["taxonomy_id"] for m in matrix if m["kind"] == "additional" and m["real_ecg_count"] == 0]
        ),
        "topics_without_tasks": sorted([m["taxonomy_id"] for m in matrix if m["task_count"] == 0]),
        "draft_topics": sorted([m["taxonomy_id"] for m in matrix if m["status"] == "draft"]),
        "topics_without_criteria": sorted([m["taxonomy_id"] for m in matrix if m["criteria_count"] == 0]),
        "topics_without_structured_criteria": sorted([m["taxonomy_id"] for m in matrix if m["structured_criteria_count"] == 0]),
        "topics_without_expert_annotation": sorted([m["taxonomy_id"] for m in matrix if m["expert_annotated_ecg_count"] == 0]),
        "expert_review_required_topics": sorted([m["taxonomy_id"] for m in matrix]),
        "expert_reviewed_topics": [],
        "notes": [
            "Rare/combined topics without verified source material remain draft; they were not removed from the classifier.",
            "No topic is marked expert_reviewed; physician review is required for all medical content and cases.",
            "auto_annotated_ecg_count is zero: the project does not generate automatic diagnostic annotations.",
        ],
    }
    counts = {
        "total_topics": len(matrix),
        "mandatory_topics": len(mandatory_items),
        "additional_topics": len(items) - len(mandatory_items),
        "mandatory_with_real_ecg": len(mandatory_items) - len(missing["mandatory_topics_without_real_ecg"]),
        "mandatory_with_tasks": sum(1 for m in matrix if m["kind"] == "mandatory" and m["task_count"] > 0),
        "draft_topics": len(missing["draft_topics"]),
        "publishable_topics": sum(1 for m in matrix if m["status"] == "publishable"),
        "source_verified_topics": sum(1 for m in matrix if m["status"] == "source_verified"),
        "source_linked_topics": sum(1 for m in matrix if m["status"] == "source_linked"),
        "expert_reviewed_topics": 0,
        "validation_flags": val_flags,
    }
    matrix_doc = {
        "schema_version": "1.0.0",
        "note": "Coverage statuses are separated from expert medical review. source_verified/automatically_validated/publishable are automated provenance/license/validation states only.",
        "validation_flags_used": val_flags,
        "counts": counts,
        "topics": matrix,
    }
    write_json(med / "coverage" / "coverage_matrix.json", matrix_doc)
    write_json(med / "coverage" / "missing_materials_report.json", {"schema_version": "1.0.0", **missing, "counts": counts})
    reports_dir = root / "medical" / "reports"
    reports_dir.mkdir(parents=True, exist_ok=True)
    write_json(reports_dir / "medical_coverage_report.json", {"schema_version": "1.0.0", "counts": counts, "topics": matrix, "missing": missing})
    lines = [
        "# Medical Coverage Report",
        "",
        "> Automated coverage report. It does **not** claim physician validation. `publishable` = source/license/automated checks cleared; expert review remains required.",
        "",
        "## Summary",
        "",
        f"- Total topics: {counts['total_topics']} (mandatory {counts['mandatory_topics']}, additional {counts['additional_topics']})",
        f"- Mandatory topics with real ECG: {counts['mandatory_with_real_ecg']} / {counts['mandatory_topics']}",
        f"- Mandatory topics with practice tasks: {counts['mandatory_with_tasks']} / {counts['mandatory_topics']}",
        f"- Draft topics: {counts['draft_topics']}",
        f"- Publishable topics (automated checks only): {counts['publishable_topics']}",
        f"- Expert-reviewed topics: 0 (requires physician review)",
        f"- Validation flags used: `{val_flags}`",
        "",
        "## Missing materials summary",
        "",
        f"- Mandatory topics without real ECG ({len(missing['mandatory_topics_without_real_ecg'])}): {', '.join(missing['mandatory_topics_without_real_ecg'])}",
        f"- Topics without tasks ({len(missing['topics_without_tasks'])}): {', '.join(missing['topics_without_tasks'])}",
        f"- Draft topics ({len(missing['draft_topics'])}): {', '.join(missing['draft_topics'])}",
        f"- Topics without criteria ({len(missing['topics_without_criteria'])}): {', '.join(missing['topics_without_criteria'])}",
        "",
        "## Matrix",
        "",
        "| ID | Topic | Status | Practice | Theory | Sources | Criteria (structured) | Real ECG | Expert-annotated | Tasks | E2E ECG | Expert review |",
        "|---|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for m in matrix:
        lines.append(
            f"| {m['taxonomy_id']} | {m['name_ru']} | {m['status']} | {m['practice_status']} | {m['theory']} | {m['source_count']} | {m['criteria_count']} ({m['structured_criteria_count']}) | {m['real_ecg_count']} | {m['expert_annotated_ecg_count']} | {m['task_count']} | {m['e2e_covered_ecg_count']} | {m['medical_review_status']} |"
        )
    (reports_dir / "medical_coverage_report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return {
        "validator": "coverage",
        "passed": not errors,
        "errors": errors,
        "counts": counts,
        "missing_summary": {k: len(v) if isinstance(v, list) else v for k, v in missing.items() if k != "notes"},
    }
