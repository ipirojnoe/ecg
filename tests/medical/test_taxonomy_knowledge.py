from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from common import read_json  # noqa: E402
from validation_lib import unsupported_numbers, validate_knowledge, validate_sources  # noqa: E402


def test_113_mandatory_topics_preserve_numbering_and_sections():
    tax = read_json(ROOT / "medical/taxonomy/taxonomy.json")
    items = tax["items"]
    mandatory = [x for x in items if x["kind"] == "mandatory"]
    additional = [x for x in items if x["kind"] == "additional"]
    assert tax["mandatory_count"] == 113
    assert len(mandatory) == 113
    assert len(additional) == 19
    assert sorted(x["taxonomy_number"] for x in mandatory) == list(range(1, 114))
    assert len({x["id"] for x in items}) == len(items) == 132
    assert [x["section"] for x in mandatory][:41] == ["I"] * 41
    assert mandatory[0]["name_ru"] == "Синусовый ритм"
    assert mandatory[40]["name_ru"].startswith("Нарушение работы стимулятора")
    assert mandatory[41]["name_ru"] == "АВ-блокада I степени"
    assert mandatory[112]["name_ru"] == "Артефакты, обусловленные тремором"
    # Local OCR book TOC verification was performed and recorded.
    assert tax["toc_verification"]["local_book_available"] is True
    assert len(tax["toc_verification"]["sha256"]) == 64
    assert "verified" in tax["toc_verification"]["result"].lower() or "match" in tax["toc_verification"]["result"].lower()


def test_cards_cover_all_topics_with_required_fields_and_no_draft_skeletons():
    tax = read_json(ROOT / "medical/taxonomy/taxonomy.json")
    doc = read_json(ROOT / "medical/knowledge/cards.json")
    cards = doc["cards"]
    assert len(cards) == len(tax["items"]) == 132
    by_id = {c["taxonomy_id"]: c for c in cards}
    required_fields = [
        "id", "taxonomy_id", "name_ru", "name_en", "synonyms", "definition", "mechanism",
        "mandatory_features", "additional_features", "quantitative_criteria", "key_leads",
        "recognition_algorithm", "differential_diagnosis", "common_mistakes", "criteria_limitations",
        "clinical_significance", "related_cases", "source_ids", "claim_ids", "verification_status",
        "expert_review_status",
    ]
    drafts = []
    for item in tax["items"]:
        card = by_id[item["id"]]
        for field in required_fields:
            assert field in card, (item["id"], field)
        assert card["expert_review_status"] == "not_expert_reviewed"
        if card["verification_status"] == "draft":
            drafts.append(item["id"])
            assert card["claim_ids"] == []
            assert card["definition"] is None
            assert card["mandatory_features"] == []
        else:
            assert card["claim_ids"]
            assert card["definition"] is not None
    # All cards now have traceable claims; absence of real ECGs for some rare topics is reported separately.
    assert len(drafts) == 0
    assert doc["verified_card_count"] == 132
    assert doc["draft_card_count"] == 0


def test_criteria_traceable_and_discrepancies_preserved():
    doc = read_json(ROOT / "medical/criteria/criteria.json")
    criteria = {c["criterion_id"]: c for c in doc["criteria"]}
    assert len(criteria) == 94
    # Source discrepancy variants are preserved with claim ids.
    qt = criteria["CRIT-QT-PROLONGED"]
    assert len(qt["variants"]) >= 4
    assert "расхождение источников" in qt["notes"].lower()
    thresholds = {v["threshold"] for v in qt["variants"]}
    assert {440, 450, 460} <= thresholds
    short = criteria["CRIT-QT-SHORT"]
    assert {350, 390, 330, 340} <= {v["threshold"] for v in short["variants"]}
    assert "no universal" in " ".join(short["exceptions"]).lower()
    # No automatic universal criteria for complex morphology.
    assert criteria["CRIT-AF"]["automatable"] == "not_automatable"
    assert criteria["CRIT-LBBB"]["automatable"] == "not_automatable"
    assert criteria["CRIT-PR-NORMAL"]["automatable"] == "mathematical"
    assert criteria["CRIT-PR-NORMAL"]["threshold"] == 120 and criteria["CRIT-PR-NORMAL"]["threshold_high"] == 200


def test_knowledge_validator_passes_and_detects_mutated_threshold(repo):
    res = validate_knowledge(ROOT)
    assert res["passed"], res["errors"]
    repo_res = validate_knowledge(repo)
    assert repo_res["passed"]
    # Mutate a diagnostic threshold without changing its claim quote: validator must fail.
    from conftest import mutate_json

    def mutate(d):
        for c in d["criteria"]:
            if c["criterion_id"] == "CRIT-PR-LONG":
                c["threshold"] = 350
    mutate_json(repo, "medical/criteria/criteria.json", mutate)
    bad = validate_knowledge(repo)
    assert not bad["passed"]
    assert any("CRIT-PR-LONG" in e and "not traceable" in e for e in bad["errors"])


def test_knowledge_validator_detects_missing_source_and_expert_overclaim(repo):
    from conftest import mutate_json

    def bad_claim_ref(d):
        d["cards"][0]["claim_ids"].append("CLM-DOES-NOT-EXIST")
    mutate_json(repo, "medical/knowledge/cards.json", bad_claim_ref)
    res = validate_knowledge(repo)
    assert not res["passed"]
    assert any("unknown claim" in e for e in res["errors"])

    repo2 = Path(str(repo) + "-2")
    from conftest import make_repo_copy

    r2 = make_repo_copy(repo.parent, repo2.name)

    def overclaim(d):
        d["cards"][0]["expert_review_status"] = "expert_reviewed"
    mutate_json(r2, "medical/knowledge/cards.json", overclaim)
    res2 = validate_knowledge(r2)
    assert not res2["passed"]
    assert any("expert review overclaim" in e for e in res2["errors"])


@pytest.mark.parametrize(
    ("text", "quote", "missing"),
    [
        ("QRS ≥120 мс в V1–V6", "QRS duration of 120 ms", []),
        ("QRS ≥130 мс", "QRS duration of 120 ms", ["130"]),
        ("ST ≥5 мм", "подъём сегмента ST ≥0,5 мВ", ["5"]),
        ("ST ≥0,5 мВ", "подъём сегмента ST ≥ 0,5 мВ", []),
        ("3+ комплексов подряд", "Three or more ventricular complexes", []),
        ("3+ комплексов подряд", "ventricular complexes in leads V1-3", ["3"]),
        ("проведение 2:1", "conduction ratio of 2 to 1", ["2:1"]),
        ("проведение 2:1", "проведением 2:1-4:1", []),
        ("проведение 1:1: регулярное", "Only one focus", ["1:1"]),
        ("возможен S1Q3T3", "S I Q III T III pattern", []),
        ("возможен S1Q3T3", "Right axis deviation (16%)", ["S1Q3T3"]),
        ("300 / число больших клеток", "5 LARGE squares = 1 second", ["300"]),
        ("порог 34 мс", "тахикардию [34].", ["34"]),
    ],
)
def test_unsupported_numbers(text, quote, missing):
    assert unsupported_numbers(text, [{"quote": quote}]) == missing


def test_unsupported_numbers_allows_topic_ratio_and_document_year():
    claim = {"quote": "QTc is prolonged", "source_id": "aha-2009-part4", "publication_date": "2009-03-17"}
    assert unsupported_numbers("Порог AHA 2009", [claim]) == []
    assert unsupported_numbers("Порог AHA 2018", [claim]) == ["2018"]
    assert unsupported_numbers("Проведение 1:1", [claim], "Тахикардия с проведением 1:1") == []
    assert unsupported_numbers("Порог 450 мс", []) == ["450"]


def test_knowledge_validator_detects_number_without_unit(repo):
    from conftest import mutate_json

    def invent_ratio(d):
        card = next(c for c in d["cards"] if c["taxonomy_id"] == "DX-019")
        card["definition"]["text"] += " Проведение 7:1."
    mutate_json(repo, "medical/knowledge/cards.json", invent_ratio)
    res = validate_knowledge(repo)
    assert any("Card DX-019.definition: number 7:1" in e for e in res["errors"])
