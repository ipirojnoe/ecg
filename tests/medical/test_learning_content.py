"""Learning texts and protocol references (tasks T2.4–T2.7): negative tests per validator rule and builder behaviour."""
from __future__ import annotations

import copy
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from build_curriculum import load_module  # noqa: E402
from build_knowledge_cards import own_claims, section_specs  # noqa: E402
from build_protocol import load_builder  # noqa: E402
from case_explanations import lower_first, ru_number  # noqa: E402
from common import read_json, write_json  # noqa: E402
from validation_lib import (  # noqa: E402
    _load_records,
    _qtc_errors,
    lesson_number_errors,
    protocol_errors,
    rationale_errors,
    validate_knowledge,
)

MED = ROOT / "medical"
CLAIMS = {c["claim_id"]: c for c in read_json(MED / "evidence" / "claims.json")["claims"]}
RECORDS = _load_records(ROOT)
OPTION_LISTS = read_json(MED / "cases" / "protocol_options.json")["lists"]
PR_TEXT = {"text": "PR длиннее 200 мс.", "claim_ids": ["CLM-1AVB"]}


def published(case_id: str) -> tuple[dict, dict, dict]:
    case = read_json(ROOT / "public" / "data" / "cases" / f"{case_id}.json")
    ecg_id = case["ecg_id"]
    return case, RECORDS[ecg_id], read_json(MED / "measurements" / f"{ecg_id}.json")


def field_of(case: dict, field_id: str) -> dict:
    return next(f for s in case["protocol"]["steps"] for f in s["fields"] if f["field_id"] == field_id)


# --- T2.4: differential links of the cards


def test_claims_cited_only_in_the_differential_are_not_own_claims():
    spec = section_specs({t["id"]: t["name_ru"] for t in read_json(MED / "taxonomy" / "taxonomy.json")["items"]})["DX-020"]
    foreign = "CLM-MAT-EXCLUDE"
    assert any(foreign in block["claim_ids"] for block in spec["differential"])
    assert foreign not in own_claims(spec)
    assert foreign in own_claims(spec, [foreign]), "a claim linked to the topic by a guideline or a criterion is its own"
    cited_elsewhere = {**spec, "mistakes": [{"text": "", "claim_ids": [foreign]}]}
    assert foreign in own_claims(cited_elsewhere)


def test_limit_left_out_of_a_card_is_listed_on_another_card():
    limits = {x["claim_id"]: x["text_ru"] for x in read_json(MED / "evidence" / "applicability_limits_ru.json")["limits"]}
    cards = read_json(MED / "knowledge" / "cards.json")["cards"]
    listed = {limit for card in cards for limit in card["evidence_limitations"]}
    left_out = 0
    for card in cards:
        differential = {k for block in card["differential_diagnosis"] for k in block["claim_ids"]}
        missing = {k for k in card["claim_ids"] if limits[k] not in card["evidence_limitations"]}
        left_out += len(missing)
        assert missing <= differential, card["id"]
        assert {limits[k] for k in missing} <= listed, card["id"]
    assert left_out > 0


@pytest.mark.parametrize(("linked", "message"), [("DX-001", "links the topic to itself"), ("DX-999", "unknown taxonomy_id DX-999")])
def test_card_links_must_lead_to_another_existing_topic(repo, linked, message):
    path = repo / "medical" / "knowledge" / "cards.json"
    doc = read_json(path)
    card = next(c for c in doc["cards"] if c["taxonomy_id"] == "DX-001")
    card["mandatory_features"][0]["taxonomy_ids"] = [linked]
    write_json(path, doc)
    result = validate_knowledge(repo)
    assert any(message in e for e in result["errors"])


# --- T2.5: option rationales


def test_rationale_needs_known_claims_and_quoted_numbers():
    assert rationale_errors("x", PR_TEXT, CLAIMS, {}) == []
    assert rationale_errors("x", None, CLAIMS, {}) == ["x: option has no rationale"]
    assert "unknown claim" in rationale_errors("x", {**PR_TEXT, "claim_ids": ["CLM-NOPE"]}, CLAIMS, {})[0]
    assert "number 240" in rationale_errors("x", {**PR_TEXT, "text": "PR длиннее 240 мс."}, CLAIMS, {})[0]


def test_rationale_beat_count_must_match_the_annotation():
    rec = {"labels": {"beat_symbol_counts": {"V": 7}}}
    text = {"text": "На записи таких комплексов: {}.", "claim_ids": ["CLM-1AVB"]}
    assert rationale_errors("x", {**text, "text": text["text"].format(7)}, CLAIMS, rec) == []
    assert "beat count 8" in rationale_errors("x", {**text, "text": text["text"].format(8)}, CLAIMS, rec)[0]


def test_russian_number_and_sentence_helpers():
    assert ru_number(412.5, 1) == "412,5"
    assert lower_first("Комплекс широкий") == "комплекс широкий"
    assert lower_first("QRS широкий") == "QRS широкий"


# --- T2.6: measurements, protocol references, machine statements


def test_qtc_is_recomputed_independently():
    beat = {"lead": "ii", "beat_index": 0, "qt_ms": 400.0, "rr_ms": 1000.0, "qtc_bazett_ms": 400.0, "qtc_fridericia_ms": 400.0}
    assert _qtc_errors("e", [beat]) == []
    assert len(_qtc_errors("e", [{**beat, "qtc_bazett_ms": 410.0}])) == 1
    assert len(_qtc_errors("e", [{**beat, "qtc_fridericia_ms": None}])) == 1


def test_published_protocol_matches_its_record_and_defects_are_found():
    case, rec, meas = published("case-ludb-63")
    assert protocol_errors(case, rec, meas, OPTION_LISTS, set()) == []

    def errors_after(field_id: str, **reference) -> list[str]:
        broken = copy.deepcopy(case)
        field_of(broken, field_id)["reference"].update(reference)
        return protocol_errors(broken, rec, meas, OPTION_LISTS, set())

    number = next(f for s in case["protocol"]["steps"] for f in s["fields"] if f["input"] == "number" and f["graded"])
    fid, value = number["field_id"], number["reference"]["value"]
    assert any("is not the annotated" in e for e in errors_after(fid, value=value + 1))
    assert any("tolerance must be" in e for e in errors_after(fid, tolerance=500.0))
    assert any("is not a label of the record" in e for e in errors_after("rhythm", correct_ids=["DX-020"]))
    assert any("exactly one correct option" in e for e in errors_after("rhythm", correct_ids=[]))


def test_disputed_topic_gives_no_graded_reference():
    case, rec, meas = published("case-ludb-63")
    correct = field_of(case, "rhythm")["reference"]["correct_ids"][0]
    option = next(o for o in OPTION_LISTS["protocol_rhythms"]["options"] if o["id"] == correct)
    doubtful = set(option["taxonomy_ids"])
    assert any("topic is disputed" in e for e in protocol_errors(case, rec, meas, OPTION_LISTS, doubtful))


def test_machine_statements_are_joined_and_unknown_codes_stop_the_build():
    builder = load_builder()
    _, rec, _ = published("case-ptbxl-3")
    result = builder.machine_statements(rec)
    assert result["source"] == "12sl"
    joined = " ".join(s["code"] for s in result["statements"]).split()
    assert joined == [c for c in rec["labels"]["ptbxlplus_12sl"]["statements"] if c in joined]
    assert all(s["text_ru"][0] == s["text_ru"][0].upper() and s["original"] for s in result["statements"])
    broken = copy.deepcopy(rec)
    broken["labels"]["ptbxlplus_12sl"]["statements"].append("NO-SUCH-CODE")
    with pytest.raises(RuntimeError, match="NO-SUCH-CODE"):
        builder.machine_statements(broken)
    assert builder.machine_statements({"labels": {}}) is None


# --- T2.7: lessons


def lesson() -> dict:
    return load_module(MED / "lessons" / "modules" / "L1-M2.json")


def test_lesson_numbers_come_from_the_cited_claims():
    assert lesson_number_errors(lesson(), CLAIMS) == []


def test_invented_lesson_numbers_are_rejected():
    m = lesson()
    m["theory"][1]["paragraphs"][0]["text"] += " Порог — 237 мс."
    m["examples"][0]["caption"] += " Ответ — 411 мс."
    q = m["quiz"][0]
    next(o for o in q["options"] if o["id"] in q["correct_ids"])["text"] = "130–210 мс"
    q["explanation"] += " У пожилых — 233 мс."
    m["error_review"]["text"] += " Норма — 77 мс."
    found = " ".join(lesson_number_errors(m, CLAIMS))
    for number in ("237", "411", "130", "210", "233", "77"):
        assert f"number {number} " in found


def test_explanation_may_repeat_the_numbers_of_wrong_options_but_the_correct_option_may_not():
    q = {"question_id": "Q", "prompt": "Частота?", "options": [{"id": "A", "text": "321 мс"}, {"id": "B", "text": "больше 200 мс"}],
         "correct_ids": ["B"], "explanation": "321 мс — не порог.", "claim_ids": ["CLM-1AVB"]}
    assert lesson_number_errors({"module_id": "M", "quiz": [q]}, CLAIMS) == []
    assert lesson_number_errors({"module_id": "M", "quiz": [{**q, "correct_ids": ["A"]}]}, CLAIMS)


def test_lesson_source_name_must_match_the_module(tmp_path):
    write_json(tmp_path / "L9-M9.json", read_json(MED / "lessons" / "modules" / "L1-M1.json"))
    with pytest.raises(SystemExit, match="differs from the file name"):
        load_module(tmp_path / "L9-M9.json")
