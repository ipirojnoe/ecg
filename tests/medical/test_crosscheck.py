"""Automated answer-key cross-check (scripts/medical/crosscheck_answer_keys.py): not expert review."""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

import crosscheck_answer_keys as cc  # noqa: E402
from common import read_json  # noqa: E402

CRIT = {c["criterion_id"]: c for c in read_json(ROOT / "medical/criteria/criteria.json")["criteria"]}


def test_thresholds_come_from_criteria_and_guard_band_is_respected():
    brady = CRIT["CRIT-SINUS-BRADY"]  # heart_rate < 60
    assert cc._violates("heart_rate", brady, 64.9, 5) is False
    assert cc._violates("heart_rate", brady, 65.0, 5) is True
    pr = CRIT["CRIT-PR-LONG"]  # pr_interval > 200
    assert cc._violates("pr_interval", pr, 181, 20) is False
    assert cc._violates("pr_interval", pr, 180, 20) is True


def test_amplitude_criteria_in_mm_are_converted_to_mv():
    limb = CRIT["CRIT-LOW-VOLTAGE-LIMB"]  # < 5 mm = 0.5 mV
    assert cc._violates("qrs_amplitude_limb", limb, 0.69, 0.2) is False
    assert cc._violates("qrs_amplitude_limb", limb, 0.7, 0.2) is True


def test_north_west_axis_is_not_judged():
    assert cc._violates("qrs_axis", CRIT["CRIT-RAD"], -120, 15) is None
    assert cc._violates("qrs_axis", CRIT["CRIT-LAD"], -120, 15) is None
    assert cc._violates("qrs_axis", CRIT["CRIT-LAD"], 0, 15) is True


def test_classify_requires_two_measurers_for_a_contradiction():
    assert cc.classify({"a": True, "b": True}) == "contradicted"
    assert cc.classify({"a": True}) == "single_source"
    assert cc.classify({"a": True, "b": False}) == "inconclusive"
    assert cc.classify({"a": False, "b": False}) == "consistent"
    assert cc.classify({"a": None}) == "not_measured"
    assert cc.classify({"a": True, "b": True}, enabled=False) == "parameter_disabled"


def test_guard_validation_disables_parameters_whose_measurers_disagree():
    params = {"heart_rate": {"guard": 5, "unit": "bpm"}, "qrs_axis": {"guard": 15, "unit": "degrees"}}
    agree = [{"x": 60.0 + i, "y": 61.0 + i} for i in range(12)]
    disagree = [{"x": 170.0, "y": -170.0} for _ in range(12)]  # 340 degrees apart = 20 degrees around the circle
    out = cc.guard_validation({"heart_rate": agree, "qrs_axis": disagree}, params)
    assert out["heart_rate"]["enabled"] and out["heart_rate"]["median_pairwise_difference"] == 1.0
    assert not out["qrs_axis"]["enabled"] and out["qrs_axis"]["median_pairwise_difference"] == 20.0
    assert not cc.guard_validation({"heart_rate": agree[:3]}, params)["heart_rate"]["enabled"]  # too few pairs


def test_review_note_is_russian_and_names_the_contradicted_answer():
    doc = {"results": [{
        "case_id": "case-x", "status": "contradicted", "taxonomy_id": "DX-109", "parameter": "qtc",
        "threshold": {"operator": ">", "value": 440, "unit": "ms"}, "values": {"12sl": 411.0, "unig": 417.0},
    }]}
    (sentence,) = cc.review_note_sentences(doc, "case-x", {"DX-109": "Удлинение интервала QT"})
    assert "«Удлинение интервала QT»" in sentence and "411, 417 мс" in sentence and "больше 440 мс" in sentence
    assert "не экспертная проверка" in sentence
    assert cc.review_note_sentences(doc, "case-y", {}) == []


def test_published_crosscheck_matches_cases_and_never_claims_expert_review():
    doc = read_json(ROOT / "medical/review/answer_key_crosscheck.json")
    assert "не является экспертной проверкой" in doc["disclaimer"].lower()
    assert "ecgdeli" not in doc["measurers"]  # lead-maximum features measure a different quantity
    cases = {c["case_id"]: c for c in read_json(ROOT / "medical/cases/cases.json")["cases"]}
    for r in doc["results"]:
        if r["status"] == "contradicted":
            assert len(r["values"]) >= 2
            case = cases[r["case_id"]]
            assert case["expert_review_status"] == "disputed"
            assert "Автоматическая сверка (не экспертная проверка)" in case["review_note"]
    assert all(c["expert_review_status"] != "expert_reviewed" for c in cases.values())
