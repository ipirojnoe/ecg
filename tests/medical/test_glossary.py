"""Terminology dictionary and Russian student text (task T2.1).

The dictionary medical/glossary/terms_ru.json must cover every CHK-TEXT-02 rule, its taxonomy renames must be
applied, and every English service string that reaches a student (annotation limits, measurement reasons, beat
symbols, source applicability limits) must have a Russian translation.
"""
from __future__ import annotations

import copy
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from common import read_json  # noqa: E402
from import_annotations import BEAT_SYMBOLS  # noqa: E402
from validation_lib import validate_glossary  # noqa: E402

MED = ROOT / "medical"
GLOSSARY = read_json(MED / "glossary" / "terms_ru.json")
SPEC = read_json(ROOT / "acceptance" / "spec" / "terminology.json")
TAX = read_json(MED / "taxonomy" / "taxonomy.json")["items"]
CARDS = read_json(MED / "knowledge" / "cards.json")["cards"]


def test_dictionary_covers_every_acceptance_rule_and_never_claims_expert_review():
    linked = {rid for t in GLOSSARY["terms"] for rid in t["acceptance_rule_ids"]}
    assert {r["id"] for r in SPEC["forbidden_terms"]} <= linked
    assert all(t["expert_review_status"] != "expert_reviewed" for t in GLOSSARY["terms"])
    assert validate_glossary(ROOT, TAX, CARDS) == []


def test_taxonomy_keeps_ids_and_numbers_and_uses_zubec():
    assert len([t for t in TAX if t["kind"] == "mandatory"]) == 113
    by_id = {t["id"]: t for t in TAX}
    assert by_id["DX-108"]["name_ru"] == "Высокие остроконечные зубцы T"
    assert by_id["DX-108"]["taxonomy_number"] == 108
    assert {r["source_wording"] for r in GLOSSARY["taxonomy_renames"]} >= {"Высокие остроконечные волны T", "Изменения волны P"}
    volna = re.compile(r"\bволн(а|ы|у|е|ой|ам|ами|ах)?\s+[PQRSTU]\b", re.IGNORECASE)
    assert not [t["id"] for t in TAX if volna.search(t["name_ru"]) or volna.search(t["section_title"])]


def test_validator_rejects_calque_in_topic_name():
    tax = copy.deepcopy(TAX)
    item = next(t for t in tax if t["id"] == "DX-110")
    item["name_ru"] = "Увеличение волны U"
    errors = validate_glossary(ROOT, tax, CARDS)
    assert any("volna-letter" in e and "DX-110" in e for e in errors)
    assert any("rename DX-110" in e for e in errors)


def test_validator_rejects_calque_in_card_name():
    cards = copy.deepcopy(CARDS)
    cards[0]["name_ru"] = "ST-подъём"
    assert any("st-podem" in e for e in validate_glossary(ROOT, TAX, cards))


def test_validator_requires_dictionary_term_for_each_rule(tmp_path):
    (tmp_path / "medical" / "glossary").mkdir(parents=True)
    (tmp_path / "acceptance" / "spec").mkdir(parents=True)
    glossary = copy.deepcopy(GLOSSARY)
    glossary["terms"] = [t for t in glossary["terms"] if "podsubr" not in t["acceptance_rule_ids"]]
    (tmp_path / "medical" / "glossary" / "terms_ru.json").write_text(json.dumps(glossary, ensure_ascii=False), encoding="utf-8")
    (tmp_path / "acceptance" / "spec" / "terminology.json").write_text(json.dumps(SPEC, ensure_ascii=False), encoding="utf-8")
    assert any("podsubr" in e for e in validate_glossary(tmp_path, TAX, CARDS))
    (tmp_path / "medical" / "glossary" / "terms_ru.json").unlink()
    assert validate_glossary(tmp_path, TAX, CARDS) == ["medical/glossary/terms_ru.json missing"]


def test_every_beat_symbol_has_a_russian_name():
    names = {b["original"]: b["text_ru"] for b in read_json(MED / "mappings" / "metadata_terms_ru.json")["beat_annotation_symbols"]}
    assert set(BEAT_SYMBOLS) <= set(names)
    assert all(re.search(r"[А-Яа-яЁё]", v) and "beat" not in v for v in names.values())


def test_every_service_limitation_shown_in_cases_is_translated():
    table = {x["original"] for x in read_json(MED / "mappings" / "case_limitations_ru.json")["limitations"]}
    used = set()
    for path in (MED / "annotations").glob("*.json"):
        used.update(read_json(path).get("limits", []))
    for path in (MED / "measurements").glob("*.json"):
        meas = read_json(path)
        if not meas.get("available") and meas.get("reason"):
            used.add(meas["reason"])
    assert used and used <= table


def test_every_claim_limit_has_a_current_translation():
    claims = {c["claim_id"]: c["applicability_limits"] for c in read_json(MED / "evidence" / "claims.json")["claims"]}
    limits = {x["claim_id"]: x for x in read_json(MED / "evidence" / "applicability_limits_ru.json")["limits"]}
    assert set(claims) == set(limits)
    assert all(limits[k]["original"] == v for k, v in claims.items())
    assert all(re.search(r"[А-Яа-яЁё]", x["text_ru"]) for x in limits.values())
    for card in CARDS:
        assert all(re.search(r"[А-Яа-яЁё]", lim) for lim in card.get("evidence_limitations", [])), card["taxonomy_id"]


def _student_text_checks():
    import importlib.util

    common_spec = importlib.util.spec_from_file_location("_common", ROOT / "acceptance" / "checks" / "_common.py")
    common = importlib.util.module_from_spec(common_spec)
    sys.modules["_common"] = common
    common_spec.loader.exec_module(common)
    spec = importlib.util.spec_from_file_location("check_student_text", ROOT / "acceptance" / "checks" / "check_student_text.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_published_student_text_is_russian_without_service_ids():
    """T2.2: CHK-TEXT-01/02/03 on the published data (regression guard inside the pytest suite)."""
    checks = _student_text_checks()
    for check in (checks.check_internal_ids, checks.check_terminology, checks.check_english):
        result = check(ROOT)
        assert result.error is None and result.findings == [], [(f.where, f.message) for f in result.findings[:5]]


def test_english_run_detector_still_catches_untranslated_text():
    checks = _student_text_checks()
    wl = set(SPEC["english_run"]["whitelist"])
    assert checks.english_runs("Fibrillatory waves may be fine", wl, 3)
    assert not checks.english_runs("Волны фибрилляции (fibrillatory waves may be fine)", wl, 3)
