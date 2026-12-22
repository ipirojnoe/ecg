"""Answer options without answer leakage (task T1.4): deterministic order, distractor selection, stable numbers.

The planner is exercised with the real classifier and medical/cases/canonical_groups.json on hand-built records,
so the tests pin the selection rule, not the published data.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from build_clinical_cases import OptionPlanner, _make_diagnosis_task, assign_case_numbers  # noqa: E402
from case_explanations import ExplanationBuilder  # noqa: E402
from common import read_json  # noqa: E402

TAXONOMY = read_json(ROOT / "medical" / "taxonomy" / "taxonomy.json")["items"]
GROUPS = read_json(ROOT / "medical" / "cases" / "canonical_groups.json")
SECTION = {x["id"]: x["section"] for x in TAXONOMY}
TEXTS = ExplanationBuilder(
    {x["id"]: x["name_ru"] for x in TAXONOMY},
    {c["taxonomy_id"]: c for c in read_json(ROOT / "medical" / "knowledge" / "cards.json")["cards"]},
    {},
)
NO_MEASUREMENTS = {"available": False, "recommended": None}
POSITION = {x["id"]: i for i, x in enumerate(TAXONOMY)}


@pytest.fixture(scope="module")
def planner() -> OptionPlanner:
    return OptionPlanner(TAXONOMY, GROUPS)


def record(ecg_id: str, topics: list[str], suggested: list[str] | None = None) -> dict:
    return {
        "ecg_id": ecg_id,
        "dataset_id": "ptb-xl",
        "normalized_diagnoses": [{"taxonomy_id": t, "name_ru": t, "source_field": "labels.scp_codes"} for t in topics],
        "label_suggested_taxonomy_ids": [{"taxonomy_id": t, "source": "labels.12sl_statements"} for t in suggested or []],
    }


def task(planner: OptionPlanner, ecg_id: str, topics: list[str], suggested: list[str] | None = None) -> dict:
    out = _make_diagnosis_task(record(ecg_id, topics, suggested), NO_MEASUREMENTS, planner, TEXTS, {}, {}, 60)
    assert out is not None
    return out


def option_sets(t: dict) -> list[tuple[list[str], list[str]]]:
    if t["type"] == "multi_select":
        return [([o["id"] for o in t["options"]], t["correct_ids"])]
    return [([o["id"] for o in g["options"]], g["correct_ids"]) for g in t["groups"]]


def test_same_inputs_give_identical_tasks(planner):
    a = task(planner, "ptbxl-1", ["DX-001", "DX-042"])
    b = task(planner, "ptbxl-1", ["DX-001", "DX-042"])
    assert a == b


def test_order_is_seeded_by_case_not_by_answer_position(planner):
    # The correct answers do not always come first: across cases the option order differs, the option set does not.
    orders = {tuple(task(planner, f"ptbxl-{i}", ["DX-042"])["options"][j]["id"] for j in range(4)) for i in range(1, 30)}
    sets = {frozenset(o) for o in orders}
    assert len(sets) == 1 and len(orders) > 1
    first_is_correct = sum(task(planner, f"ptbxl-{i}", ["DX-042"])["options"][0]["id"] == "DX-042" for i in range(1, 30))
    assert first_is_correct < 29


def test_multi_select_has_three_nearest_same_section_distractors(planner):
    t = task(planner, "ptbxl-7", ["DX-042"])
    assert t["type"] == "multi_select"
    ids = [o["id"] for o in t["options"]]
    wrong = [i for i in ids if i not in t["correct_ids"]]
    assert len(ids) >= 4 and len(wrong) == 3
    assert all(SECTION[w] == SECTION["DX-042"] for w in wrong)
    same_section = [x["id"] for x in TAXONOMY if x["section"] == SECTION["DX-042"] and x["id"] not in GROUPS["non_answer_topics"]["ids"] and x["id"] != "DX-042"]
    nearest = sorted(same_section, key=lambda x: (abs(POSITION[x] - POSITION["DX-042"]), POSITION[x]))[:3]
    assert sorted(wrong) == sorted(nearest)


def test_suggested_and_compatible_topics_are_never_wrong(planner):
    base = task(planner, "ptbxl-7", ["DX-042"])
    wrong = [o["id"] for o in base["options"] if o["id"] not in base["correct_ids"]]
    blocked = task(planner, "ptbxl-7", ["DX-042"], suggested=[wrong[0]])
    assert wrong[0] not in [o["id"] for o in blocked["options"]]
    assert len(blocked["options"]) == 4
    # never_wrong_together: a sinus variant must not be offered against sinus rhythm as "wrong".
    rule = next(r for r in GROUPS["distractors"]["never_wrong_together"]["rules"] if len(r["when_all"]) == 1)
    t = task(planner, "ptbxl-8", list(rule["when_all"]))
    offered_wrong = {i for ids, correct in option_sets(t) for i in ids if i not in correct}
    assert not offered_wrong & set(rule["not_wrong"])


def test_methodological_topics_never_offered(planner):
    non_answer = set(GROUPS["non_answer_topics"]["ids"])
    for i, topics in enumerate([["DX-001"], ["DX-001", "DX-052", "DX-091"], ["DX-030"], ["DX-067", "DX-106"]]):
        t = task(planner, f"ludb-{i}", topics)
        assert not {o for ids, _ in option_sets(t) for o in ids} & non_answer


def test_methodological_only_record_gets_no_diagnosis_task(planner):
    meth = GROUPS["non_answer_topics"]["ids"][0]
    assert _make_diagnosis_task(record("ptbxl-9", [meth]), NO_MEASUREMENTS, planner, TEXTS, {}, {}, 60) is None


def test_grouped_select_uses_all_canonical_groups_with_null_option(planner):
    t = task(planner, "ptbxl-11", ["DX-001", "DX-052", "DX-091"])
    assert t["type"] == "grouped_select"
    assert [g["id"] for g in t["groups"]] == [g["id"] for g in GROUPS["groups"]]
    assert [g["label"] for g in t["groups"]] == [g["label"] for g in GROUPS["groups"]]
    for g, canon in zip(t["groups"], GROUPS["groups"]):
        ids = [o["id"] for o in g["options"]]
        assert len(ids) >= 4 and ids[-1] == GROUPS["null_option"]["id"]
        assert all(SECTION[i] in canon["sections"] for i in ids[:-1])
        if g["correct_ids"] == [GROUPS["null_option"]["id"]]:
            assert len(ids) == 4  # three wrong topics + NONE: an empty group looks like any other
        else:
            assert GROUPS["null_option"]["id"] not in g["correct_ids"]


def test_single_group_answer_is_multi_select(planner):
    assert task(planner, "ptbxl-12", ["DX-001", "DX-042"])["type"] == "multi_select"


def test_case_numbers_are_append_only():
    doc = {"numbers": {"case-a": 1, "case-c": 2}}
    numbers = assign_case_numbers(["case-c", "case-b", "case-a", "case-d"], doc)
    assert numbers == {"case-a": 1, "case-c": 2, "case-b": 3, "case-d": 4}
    assert doc["numbers"] == {"case-a": 1, "case-c": 2}
    # A removed case keeps its number reserved: it is never handed to a new case.
    assert assign_case_numbers(["case-c", "case-e"], doc) == {"case-a": 1, "case-c": 2, "case-e": 3}
    with pytest.raises(RuntimeError):
        assign_case_numbers([], {"numbers": {"case-a": 1, "case-b": 1}})


def test_every_option_explains_itself(planner):
    t = task(planner, "ptbxl-11", ["DX-001", "DX-052", "DX-091"])
    for g in t["groups"]:
        for o in g["options"]:
            assert o["rationale"]["claim_ids"]
            found = "эта находка есть" in o["rationale"]["text"]
            assert found == (o["id"] in g["correct_ids"] and o["id"] != GROUPS["null_option"]["id"])
    assert len(t["explanation"]) >= 200
