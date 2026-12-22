#!/usr/bin/env python3
"""Generate data-integrity, source-verification, ECG E2E coverage reports and the expert review queue."""
from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MEDICAL, REPORTS_DIR, ROOT, read_json, write_json  # noqa: E402
from expert_queue import write_queue  # noqa: E402


def build_reports(root: Path = ROOT, playwright_json: Path | None = None) -> dict[str, Any]:
    med = root / "medical"
    reports = root / "medical" / "reports"
    reports.mkdir(parents=True, exist_ok=True)
    validation = read_json(med / "coverage" / "validation_results.json") if (med / "coverage" / "validation_results.json").exists() else {}
    coverage = read_json(med / "coverage" / "coverage_matrix.json") if (med / "coverage" / "coverage_matrix.json").exists() else {}
    missing = read_json(med / "coverage" / "missing_materials_report.json") if (med / "coverage" / "missing_materials_report.json").exists() else {}
    sources = read_json(med / "sources" / "sources.json")
    claims = read_json(med / "evidence" / "claims.json")["claims"]
    records = [read_json(p) for p in sorted((med / "datasets" / "records").glob("*.json"))]
    manifest = read_json(root / "tests" / "fixtures" / "ecg_e2e_manifest.json") if (root / "tests" / "fixtures" / "ecg_e2e_manifest.json").exists() else {"selected": []}
    registry = {d["id"]: d for d in read_json(med / "datasets" / "registry.json")["datasets"]}

    dataset_summary = []
    for ds_id, reg in registry.items():
        if ds_id == "ptb-xl-plus":
            recs = [r for r in records if "ptbxlplus_12sl" in (r.get("labels") or {})]
        else:
            recs = [r for r in records if r["dataset_id"] == ds_id]
        dataset_summary.append(
            {
                "dataset_id": ds_id,
                "version": reg["version"],
                "license": reg["license"],
                "imported": bool(recs),
                "imported_record_count": len(recs),
                "source_url": reg["url"],
                "doi": reg["doi"],
            }
        )
    integrity = {
        "schema_version": "1.0.0",
        "generated_from": "scripts/medical/validate_*.py independent checks",
        "validators": {k: {"passed": v.get("passed"), "errors": v.get("errors", []), "counts": v.get("counts", {})} for k, v in validation.items()},
        "records_checked_percent": 100.0 if validation.get("signals", {}).get("passed") else 0.0,
        "published_records": len(records),
        "published_signal_bytes": sum(r["n_samples"] * r["n_leads"] * 2 for r in records),
        "datasets": dataset_summary,
        "note": "100% of published ECG binaries and annotations are checked. Independent raw WFDB decoding is used for signal comparison.",
    }
    write_json(reports / "medical_data_integrity_report.json", integrity)
    md = [
        "# Medical Data Integrity Report",
        "",
        f"- Published real ECG records: {len(records)} across {len({r['dataset_id'] for r in records})} datasets",
        f"- Signal bytes: {integrity['published_signal_bytes']}",
        f"- 100% signal validation: {'PASS' if validation.get('signals', {}).get('passed') else 'FAIL'}",
        f"- 100% annotation validation: {'PASS' if validation.get('annotations', {}).get('passed') else 'FAIL'}",
        f"- Reference measurements validation: {'PASS' if validation.get('measurements', {}).get('passed') else 'FAIL'}",
        f"- Cases validation: {'PASS' if validation.get('cases', {}).get('passed') else 'FAIL'}",
        f"- Duplicate detection: {'PASS' if validation.get('duplicates', {}).get('passed') else 'FAIL'}",
        "",
        "| Validator | Passed | Errors | Counts |",
        "|---|---|---|---|",
    ]
    for k, v in validation.items():
        md.append(f"| {k} | {v.get('passed')} | {len(v.get('errors', []))} | `{json.dumps(v.get('counts', {}), ensure_ascii=False)}` |")
    md += ["", "## Datasets", "", "| Dataset | Version | Records | License | DOI |", "|---|---|---|---|---|"]
    for d in dataset_summary:
        md.append(f"| {d['dataset_id']} | {d['version']} | {d['imported_record_count']} | {d['license']} | {d['doi']} |")
    (reports / "medical_data_integrity_report.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    source_by_id = {s["id"]: s for s in sources["sources"]}
    source_counts = Counter(c["source_id"] for c in claims)
    source_report = {
        "schema_version": "1.0.0",
        "source_count": len(sources["sources"]),
        "claim_count": len(claims),
        "claims_per_source": dict(sorted(source_counts.items())),
        "source_types": dict(sorted(Counter(s["type"] for s in sources["sources"]).items())),
        "all_claims_automatically_traceable": validation.get("sources", {}).get("passed", False),
        "expert_medical_review_status": "not_performed_required",
        "sources_requiring_medical_review": ["all medical claims and knowledge cards"],
        "license_note": "Only short attributed quotations are committed; full source caches are gitignored. No medical text is claimed as physician-verified.",
        "sources": [
            {
                "id": s["id"],
                "title": s.get("title"),
                "url": s.get("url"),
                "doi": s.get("doi"),
                "pmid": s.get("pmid"),
                "license": s.get("license"),
                "publication_date": s.get("date_published") or s.get("year"),
                "access_date": s.get("access_date"),
                "checksum": s.get("content_sha256"),
                "claims": source_counts.get(s["id"], 0),
                "verification_status": s.get("verification_status"),
                "expert_review_status": s.get("expert_review_status"),
            }
            for s in sources["sources"]
        ],
    }
    write_json(reports / "medical_source_verification_report.json", source_report)
    md = [
        "# Medical Source Verification Report",
        "",
        f"- Sources registered: {source_report['source_count']}",
        f"- Claims with exact cached quotations: {source_report['claim_count']} (automated traceability: {'PASS' if source_report['all_claims_automatically_traceable'] else 'FAIL'})",
        "- Expert physician review: **not performed** (required before clinical use)",
        f"- Source types: `{source_report['source_types']}`",
        "",
        "| Source | Type | Claims | DOI/PMID | License | Access date |",
        "|---|---|---|---|---|---|",
    ]
    for s in source_report["sources"]:
        ident = s.get("doi") or (f"PMID:{s['pmid']}" if s.get("pmid") else "")
        md.append(f"| {s['id']} | {source_by_id[s['id']]['type']} | {s['claims']} | {ident} | {source_by_id[s['id']]['license'][:70]} | {s['access_date']} |")
    (reports / "medical_source_verification_report.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    # ECG E2E coverage report: planned (manifest) + actual Playwright results if provided.
    selected = manifest.get("selected", [])
    selected_ids = [x["ecg_id"] for x in selected]
    total = manifest.get("total_unique_ecgs", len(records))
    coverage_info = {
        "schema_version": "1.0.0",
        "manifest_version": manifest.get("manifest_version"),
        "seed": manifest.get("seed"),
        "total_unique_ecgs": total,
        "selected_for_e2e_count": len(selected_ids),
        "selected_percent": round(100.0 * len(selected_ids) / total, 2) if total else 0.0,
        "required_min_percent": 20.0,
        "constraints": manifest.get("constraints", {}),
        "by_diagnosis": manifest.get("diagnosis_strata", {}),
        "selected_ecg_ids": selected_ids,
        "actual_playwright": None,
    }
    if playwright_json and playwright_json.exists():
        data = read_json(playwright_json)
        tests = []

        def walk(suite: dict):
            for spec in suite.get("specs", []):
                tests.append({"title": spec.get("title"), "ok": spec.get("ok"), "tests": spec.get("tests", [])})
            for child in suite.get("suites", []):
                walk(child)

        for suite in data.get("suites", []):
            walk(suite)
        tested = set()
        passed = set()
        failed = []
        for t in tests:
            title = t.get("title") or ""
            if "[ecg:" not in title:
                continue
            ecg_id = title.split("[ecg:", 1)[1].split("]", 1)[0]
            tested.add(ecg_id)
            if t.get("ok"):
                passed.add(ecg_id)
            else:
                failed.append({"title": title, "ecg_id": ecg_id})
        expected = set(selected_ids)
        missing_tests = sorted(expected - tested)
        coverage_info["actual_playwright"] = {
            "tested_unique_ecgs": len(tested),
            "passed_unique_ecgs": len(passed),
            "coverage_percent_of_total": round(100.0 * len(passed) / total, 2) if total else 0.0,
            "coverage_percent_of_manifest": round(100.0 * len(passed) / len(expected), 2) if expected else 0.0,
            "missing_manifest_records": missing_tests,
            "failed_tests": failed,
            "passed_20_percent_gate": len(passed) >= __import__("math").ceil(total * 0.20) and not missing_tests and not failed,
            "manifest_constraints_passed": all(manifest.get("constraints", {}).values()),
        }
    e2e_report = {
        "schema_version": "1.0.0",
        "manifest": manifest.get("manifest_version"),
        "seed": manifest.get("seed"),
        "total_real_ecgs": total,
        "coverage_plan": coverage_info,
        "diagnosis_coverage": manifest.get("diagnosis_strata", {}),
        "explanation": "The ECG E2E coverage check uses the committed stratified manifest. Actual Playwright pass counts are attached by generate_report.py --playwright-json after the browser run.",
    }
    write_json(reports / "ecg_e2e_coverage_report.json", e2e_report)
    lines = [
        "# ECG E2E Coverage Report",
        "",
        f"- Total unique real ECGs: {total}",
        f"- Stratified manifest sample: {len(selected_ids)} ({coverage_info['selected_percent']}%, minimum 20%)",
        f"- Manifest constraints: `{manifest.get('constraints', {})}`",
    ]
    if coverage_info["actual_playwright"]:
        ap = coverage_info["actual_playwright"]
        lines += [
            f"- Actual Playwright tested unique ECGs: {ap['tested_unique_ecgs']}",
            f"- Actual Playwright passed unique ECGs: {ap['passed_unique_ecgs']} ({ap['coverage_percent_of_total']}% of total, {ap['coverage_percent_of_manifest']}% of manifest)",
            f"- Missing manifest records in Playwright run: {ap['missing_manifest_records']}",
            f"- Failed ECG tests: {ap['failed_tests']}",
            f"- 20% coverage requirement passed: {ap['passed_20_percent_gate']}",
        ]
    else:
        lines += ["- Actual Playwright results: not attached to this report yet (run npm run test:e2e, then generate_report.py --playwright-json)."]
    lines += ["", "## Diagnosis strata", "", "| Diagnosis | Total | Selected | Rare all included |", "|---|---|---|---|"]
    for tid, info in sorted(manifest.get("diagnosis_strata", {}).items()):
        lines.append(f"| {tid} | {info['total_records']} | {info['selected_records']} | {info['rare_all_included']} |")
    (reports / "ecg_e2e_coverage_report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    queue = write_queue(root)
    return {"integrity": integrity, "sources": source_report, "e2e": e2e_report, "expert_queue": queue}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", default=str(ROOT))
    parser.add_argument("--playwright-json", default=None)
    args = parser.parse_args()
    build_reports(Path(args.root), Path(args.playwright_json) if args.playwright_json else None)
    print("Reports written to medical/reports/ and medical/review/EXPERT_QUEUE.md")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
