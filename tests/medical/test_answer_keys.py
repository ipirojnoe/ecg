"""Answer-key rules R1-R5 (task T1.2): one positive and one negative test per rule on synthetic mini-cases.

The mini-cases are hand-built dictionaries, not ECG data: they exercise only the rule logic of
scripts/medical/answer_key_rules.py, which the build (build_clinical_cases.py) and the validator
(validation_lib.validate_cases) both use. Real cases are covered by CHK-CASE-01 and test_cases_coverage_manifest.py.
"""
from __future__ import annotations

import copy
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from answer_key_rules import answer_key_findings, expected_review_state, unwaived  # noqa: E402

POLICY = {
    "ptbxl_confident_likelihood": 100,
    "ptbxl_unknown_likelihood": 0,
    "normal_report_patterns": [r"(?<!otherwise )(normal ecg|normales ekg)"],
    "rhythm_basic_topics": ["DX-001"],
    "machine_source_fields": ["labels.12sl_statements"],
    "report_source_fields": ["labels.report"],
}
RULES = {
    "policy_parameters": POLICY,
    "rules": [
        {"id": "ptb-scp-LAFB", "dataset_id": "ptb-xl", "source_field": "labels.scp_codes[100]", "source_value": "LAFB", "taxonomy_ids": ["DX-052"]},
        {"id": "ptb-mi-IMI-acute", "dataset_id": "ptb-xl", "source_field": "labels.scp_codes[100]", "source_value": "IMI", "taxonomy_ids": ["DX-091"]},
        {"id": "ptb-mi-IMI-scar", "dataset_id": "ptb-xl", "source_field": "labels.scp_codes[100]", "source_value": "IMI", "taxonomy_ids": ["DX-092"]},
    ],
}
NON_ANSWER = {"EXT-01"}


def option(topic: str) -> dict:
    return {"id": topic, "label": topic, "taxonomy_id": topic}


def case(correct: list[str], wrong: list[str]) -> dict:
    return {
        "case_id": "case-test-1",
        "tasks": [
            {
                "task_id": "case-test-1-diagnosis",
                "type": "multi_select",
                "options": [option(t) for t in correct + wrong],
                "correct_ids": list(correct),
            }
        ],
    }


def record(**over) -> dict:
    base = {
        "dataset_id": "ptb-xl",
        "labels": {"scp_codes": {"LAFB": 100.0, "SR": 0.0}, "report": "sinus rhythm. left anterior hemiblock."},
        "normalized_diagnoses": [
            {"taxonomy_id": "DX-052", "source_field": "labels.scp_codes"},
            {"taxonomy_id": "DX-001", "source_field": "labels.scp_codes"},
        ],
        "unmapped_raw_labels": [],
        "label_suggested_taxonomy_ids": [],
    }
    for key, value in over.items():
        base[key] = value
    return base


def rules_of(findings: list[tuple[str, str]]) -> set[str]:
    return {r for r, _ in findings}


GOOD_CASE = case(["DX-052", "DX-001"], ["DX-053", "DX-054", "DX-055"])


def check(c: dict, r: dict, exclusions: list | None = None, not_wrong: set | None = None) -> list[tuple[str, str]]:
    return answer_key_findings(c, r, RULES, exclusions or [], NON_ANSWER, not_wrong)


def test_consistent_case_has_no_findings():
    assert check(GOOD_CASE, record()) == []


# R1: a confident unmapped label must be excluded with a reason.
def test_r1_excluded_label_with_reason_passes():
    r = record(unmapped_raw_labels=[{"field": "labels.scp_codes", "label": "HVOLT"}])
    excl = [{"dataset_id": "ptb-xl", "field": "labels.scp_codes", "label": "HVOLT", "reason": "Код описывает вольтаж без диагноза."}]
    assert "R1" not in rules_of(check(GOOD_CASE, r, excl))


def test_r1_unexplained_unmapped_label_fails():
    r = record(unmapped_raw_labels=[{"field": "labels.scp_codes", "label": "HVOLT"}])
    excl_without_reason = [{"dataset_id": "ptb-xl", "field": "labels.scp_codes", "label": "HVOLT", "reason": "  "}]
    assert "R1" in rules_of(check(GOOD_CASE, r))
    assert "R1" in rules_of(check(GOOD_CASE, r, excl_without_reason))


def test_r1_label_below_threshold_is_not_confident():
    r = record(unmapped_raw_labels=[{"field": "labels.scp_codes", "label": "HVOLT (below 100)"}])
    assert "R1" not in rules_of(check(GOOD_CASE, r))


# R2: no wrong option suggested by a label, compatible with an answer, or methodological.
def test_r2_unsuggested_distractors_pass():
    r = record(label_suggested_taxonomy_ids=[{"taxonomy_id": "DX-099", "source": "labels.12sl_statements"}])
    assert "R2" not in rules_of(check(GOOD_CASE, r, not_wrong={"DX-098"}))


def test_r2_suggested_compatible_or_methodological_wrong_option_fails():
    r = record(label_suggested_taxonomy_ids=[{"taxonomy_id": "DX-053", "source": "labels.12sl_statements"}])
    assert "R2" in rules_of(check(GOOD_CASE, r))
    assert "R2" in rules_of(check(GOOD_CASE, record(), not_wrong={"DX-054"}))
    assert "R2" in rules_of(check(case(["DX-052", "DX-001"], ["EXT-01", "DX-054", "DX-055"]), record()))


# R3: every confident SCP code with a rule is represented; every answer has a supporting label.
def test_r3_confident_code_represented_passes_including_mi_stage_variants():
    r = record(
        labels={"scp_codes": {"IMI": 100.0}, "report": "inferior infarct, old", "infarction_stadium1": "Stadium III"},
        normalized_diagnoses=[{"taxonomy_id": "DX-092", "source_field": "labels.scp_codes"}],
    )
    assert "R3" not in rules_of(check(case(["DX-092"], ["DX-089", "DX-090", "DX-093"]), r))


def test_r3_missing_confident_code_or_unsupported_answer_fails():
    missing = case(["DX-001"], ["DX-053", "DX-054", "DX-055"])
    assert any(r == "R3" and "LAFB" in m for r, m in check(missing, record()))
    unsupported = case(["DX-052", "DX-001", "DX-060"], ["DX-053", "DX-054", "DX-055"])
    assert any(r == "R3" and "DX-060" in m for r, m in check(unsupported, record()))


def test_r3_doubtful_likelihood_is_not_required():
    r = record(labels={"scp_codes": {"LAFB": 50.0, "SR": 0.0}, "report": "sinus rhythm"},
               normalized_diagnoses=[{"taxonomy_id": "DX-001", "source_field": "labels.scp_codes"}])
    assert "R3" not in rules_of(check(case(["DX-001"], ["DX-002", "DX-003", "DX-004"]), r))


# R4: an answer never rests only on the automatic 12SL statement.
def test_r4_answer_with_physician_label_passes_even_if_12sl_agrees():
    r = record(normalized_diagnoses=record()["normalized_diagnoses"] + [{"taxonomy_id": "DX-052", "source_field": "labels.12sl_statements"}])
    assert "R4" not in rules_of(check(GOOD_CASE, r))


def test_r4_answer_only_from_12sl_fails():
    r = record(normalized_diagnoses=record()["normalized_diagnoses"] + [{"taxonomy_id": "DX-060", "source_field": "labels.12sl_statements"}])
    assert "R4" in rules_of(check(case(["DX-052", "DX-001", "DX-060"], ["DX-053", "DX-054", "DX-055"]), r))


# R5: a normal report verdict cannot alone support a pathological answer.
def test_r5_basic_rhythm_from_normal_report_passes():
    r = record(labels={"scp_codes": {}, "report": "sinus rhythm. normal ecg"},
               normalized_diagnoses=[{"taxonomy_id": "DX-001", "source_field": "labels.report"}])
    assert "R5" not in rules_of(check(case(["DX-001"], ["DX-002", "DX-003", "DX-004"]), r))
    otherwise = record(labels={"scp_codes": {}, "report": "left axis deviation, otherwise normal ecg"},
                       normalized_diagnoses=[{"taxonomy_id": "DX-108", "source_field": "labels.report"}])
    assert "R5" not in rules_of(check(case(["DX-108"], ["DX-002", "DX-003", "DX-004"]), otherwise))


def test_r5_pathology_only_from_normal_report_fails():
    r = record(labels={"scp_codes": {}, "report": "left axis deviation probably. normal ecg"},
               normalized_diagnoses=[{"taxonomy_id": "DX-108", "source_field": "labels.report"}])
    assert "R5" in rules_of(check(case(["DX-108"], ["DX-002", "DX-003", "DX-004"]), r))


# Exceptions: only a matching entry with reason and reviewer waives a finding; pending makes the case disputed.
def test_exceptions_waive_and_set_review_state():
    findings = check(case(["DX-001"], ["DX-053", "DX-054", "DX-055"]), record())
    exc = {"case_id": "case-test-1", "rule": "R3", "detail_contains": "LAFB",
           "reason": "Требует решения эксперта.", "reviewer": "pending: эксперт"}
    assert unwaived("case-test-1", findings, [exc]) == []
    assert unwaived("case-test-1", findings, [{**exc, "reviewer": ""}])
    assert unwaived("case-test-2", findings, [{**exc, "case_id": "case-test-2"}]) == []
    assert unwaived("case-test-1", findings, [{**exc, "detail_contains": "IMI"}])
    assert expected_review_state("case-test-1", [exc]) == "disputed"
    assert expected_review_state("case-test-1", [{**exc, "reviewer": "Иванов И. И."}]) == "not_expert_reviewed"
    assert expected_review_state("case-test-1", []) == "not_expert_reviewed"


def test_rules_do_not_mutate_inputs():
    c, r = copy.deepcopy(GOOD_CASE), record()
    before = (copy.deepcopy(c), copy.deepcopy(r))
    check(c, r)
    assert (c, r) == before
