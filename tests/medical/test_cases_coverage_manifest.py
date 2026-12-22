from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from common import read_json  # noqa: E402
from conftest import make_repo_copy, mutate_json  # noqa: E402
from validation_lib import check_coverage, validate_cases, validate_knowledge  # noqa: E402
from build_test_manifest import validate_selection  # noqa: E402


def test_all_88_cases_114_tasks_pass_validation():
    res = validate_cases(ROOT)
    assert res["passed"], res["errors"]
    assert res["counts"]["cases_checked"] == 175
    assert res["counts"]["tasks"] == 230
    cases = [read_json(p) for p in sorted((ROOT / "public/data/cases").glob("case-*.json"))]
    # Every case has a disclaimer, criteria/claims, no fabricated history.
    for c in cases:
        # No expert sign-off exists yet: a case is unreviewed, or disputed with a Russian note for the expert.
        assert c["expert_review_status"] in {"not_expert_reviewed", "disputed"}
        if c["expert_review_status"] == "disputed":
            assert c["review_note"].startswith("Требует проверки экспертом. ")
        else:
            assert "review_note" not in c
        assert c["clinical_context"]["note"] == "Данные из метаданных записи; анамнез отсутствует."
        assert "образовательн" in c["disclaimer"].lower()
        assert set(c["patient_context"]).issubset({"age", "sex", "note", "patient_id"})
        assert sum(t["weight"] for t in c["tasks"]) == 100
        assert c["claim_ids"] and c["criteria_ids"]
    # At least one case per dataset, including measurement-only QTDB and annotation MIT-BIH.
    datasets = {c["dataset_id"] for c in cases}
    assert datasets == {"ludb", "ptb-xl", "chapman", "mit-bih-arrhythmia", "vfdb", "qtdb", "ecg-fragment-dangerous-arrhythmia"}
    mit = next(c for c in cases if c["dataset_id"] == "mit-bih-arrhythmia")
    assert any(t["task_id"].endswith("-annotations") for t in mit["tasks"])
    qtdb = next(c for c in cases if c["dataset_id"] == "qtdb")
    assert qtdb["normalized_diagnoses"] == [] and qtdb["tasks"][0]["type"] == "numeric"


@pytest.fixture
def repo(tmp_path):
    return make_repo_copy(tmp_path)


def test_case_negative_mutations_detected(repo):
    # 1. weights no longer sum to 100
    r1 = make_repo_copy(repo.parent, "r_weight")
    def weight(d):
        for t in d["tasks"]:
            t["weight"] = int(t["weight"]) + 1
            break
    mutate_json(r1, "public/data/cases/case-ludb-1.json", weight)
    res = validate_cases(r1)
    assert not res["passed"]
    assert any("weights" in e or "sum" in e for e in res["errors"])

    # 2. fabricated clinical history field
    r2 = make_repo_copy(repo.parent, "r_history")
    def history(d):
        d["patient_context"]["anamnesis"] = "Выдуманный анамнез"
    mutate_json(r2, "public/data/cases/case-ludb-1.json", history)
    res = validate_cases(r2)
    assert not res["passed"]
    assert any("fabricated anamnesis" in e or "patient context" in e for e in res["errors"])

    # 3. numeric answer changed to wrong value
    r3 = make_repo_copy(repo.parent, "r_answer")
    def answer(d):
        for t in d["tasks"]:
            if t["type"] == "numeric":
                t["answer"]["value"] += 200
                break
    mutate_json(r3, "public/data/cases/case-ludb-1.json", answer)
    res = validate_cases(r3)
    assert not res["passed"]
    assert any("numeric answer" in e for e in res["errors"])

    # 4. removed criteria from task
    r4 = make_repo_copy(repo.parent, "r_criteria")
    def criteria(d):
        d["tasks"][0]["criteria_ids"] = []
    mutate_json(r4, "public/data/cases/case-ludb-1.json", criteria)
    res = validate_cases(r4)
    assert not res["passed"]
    assert any("no linked criteria" in e for e in res["errors"])

    # 5. wrong diagnosis correct_ids
    r5 = make_repo_copy(repo.parent, "r_ids")
    def ids(d):
        d["tasks"][0]["correct_ids"] = ["DX-999"] if d["tasks"][0]["type"] == "multi_select" else d["tasks"][0].get("correct_ids")
        if d["tasks"][0]["type"] == "grouped_select":
            d["tasks"][0]["groups"][0]["correct_ids"] = ["DX-999"]
    mutate_json(r5, "public/data/cases/case-ludb-1.json", ids)
    res = validate_cases(r5)
    assert not res["passed"]

    # 6. removed disclaimer
    r6 = make_repo_copy(repo.parent, "r_disc")
    def disc(d):
        d["disclaimer"] = "Медицинская рекомендация"
    mutate_json(r6, "public/data/cases/case-ludb-1.json", disc)
    res = validate_cases(r6)
    assert not res["passed"]
    assert any("disclaimer" in e for e in res["errors"])


def test_coverage_matrix_and_missing_report():
    res = check_coverage(ROOT)
    assert res["passed"], res["errors"]
    matrix = read_json(ROOT / "medical/coverage/coverage_matrix.json")
    assert matrix["counts"]["mandatory_topics"] == 113
    assert matrix["counts"]["total_topics"] == 132
    assert matrix["counts"]["expert_reviewed_topics"] == 0
    allowed_statuses = {"missing", "draft", "source_linked", "source_verified", "automatically_validated", "expert_reviewed", "quarantined", "publishable"}
    topics = {t["taxonomy_id"]: t for t in matrix["topics"]}
    assert len(topics) == 132
    for t in topics.values():
        assert t["status"] in allowed_statuses
        assert t["expert_reviewed"] is False
        assert t["medical_review_status"] == "not_expert_reviewed"
        assert t["auto_annotated_ecg_count"] == 0
        assert t["e2e_covered_ecg_count"] <= t["real_ecg_count"]  # stratified manifest may omit a few non-rare records
        assert t["script_validated_ecg_count"] == t["real_ecg_count"]
    missing = read_json(ROOT / "medical/coverage/missing_materials_report.json")
    assert len(missing["mandatory_topics_without_real_ecg"]) > 0
    assert len(missing["draft_topics"]) == 0
    assert missing["expert_reviewed_topics"] == []
    report = (ROOT / "medical/reports/medical_coverage_report.md").read_text(encoding="utf-8")
    assert "Strategic" not in report
    assert "Expert-reviewed topics: 0" in report
    assert "| DX-001 |" in report and "| EXT-19 |" in report


def test_stratified_manifest_meets_all_constraints_and_rare_topics():
    manifest = read_json(ROOT / "tests/fixtures/ecg_e2e_manifest.json")
    assert manifest["total_unique_ecgs"] == 175
    assert manifest["sample_count"] == 105
    assert manifest["coverage_percent"] == 60.0
    assert manifest["required_min_count"] == 35
    assert len(manifest["selected"]) == 105
    assert all(manifest["constraints"].values())
    assert manifest["constraints"]["rare_diagnoses_all_records_included"] is True
    assert manifest["constraints"]["one_per_represented_diagnosis"] is True
    assert manifest["constraints"]["one_per_dataset"] is True
    assert manifest["constraints"]["one_per_source_format"] is True
    assert manifest["constraints"]["one_per_lead_layout"] is True
    assert manifest["constraints"]["all_medical_sections_represented"] is True
    assert manifest["constraints"]["boundary_duration_both_ends"] is True
    # Every selected record has selection reasons and seed is fixed/versioned.
    assert manifest["seed"] == "ecg-e2e-manifest-v1"
    assert manifest["manifest_version"] == "1.0.0"
    assert all(item["selection_reasons"] for item in manifest["selected"])
    # Rotation manifest capability exists and records how many ECGs are outside the base sample.
    rot = read_json(ROOT / "tests/fixtures/ecg_e2e_rotation_1.json")
    assert rot["rotation_index"] == 1 and rot["base_seed"] == manifest["seed"]
    assert rot["remaining_count"] == manifest["total_unique_ecgs"] - manifest["sample_count"] == 70


def test_manifest_selection_constraints_fail_if_rare_record_removed():
    manifest = read_json(ROOT / "tests/fixtures/ecg_e2e_manifest.json")
    catalog = manifest["selected"]
    reduced = [item["ecg_id"] for item in manifest["selected"][:10]]
    # Use catalog recreated from all selected entries (full 175) vs reduced selection.
    from build_test_manifest import _catalog  # noqa: E402

    full_catalog = _catalog()
    validation = validate_selection(full_catalog, reduced)
    assert validation["constraints"]["one_per_represented_diagnosis"] is False or validation["constraints"]["rare_diagnoses_all_records_included"] is False
    assert validation["constraints"]["min_20_percent"] is False
    assert len(reduced) == 10 < len(catalog)
    # Selection is seeded/stratified by algorithm version and records explicit reasons, not first-N.
    assert manifest["algorithm_version"] == "stratified-rarity-boundary-v1"
    assert all(not r.startswith("first") for item in manifest["selected"] for r in item["selection_reasons"])
    assert any("rare_diagnosis_records" in r or "diagnosis_coverage" in r for item in manifest["selected"] for r in item["selection_reasons"])
