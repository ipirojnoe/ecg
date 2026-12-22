"""clinical_context from real record metadata (task T1.3, decision D-08).

Synthetic metadata dictionaries exercise the rules; real records are covered by CHK-CASE-05 and validate_cases,
which rebuilds every case's clinical_context and checks that each `original` occurs in the record metadata.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from clinical_context import (  # noqa: E402
    CONTEXT_NOTE,
    MissingTranslation,
    age_display,
    build_clinical_context,
    header_age_sex,
    russian_years,
    sex_display,
)
from common import read_json  # noqa: E402

TERMS = read_json(ROOT / "medical" / "mappings" / "metadata_terms_ru.json")
COMMENTS = [{"original": "The PVCs are multiform.", "text_ru": "Желудочковые экстрасистолы полиморфные.", "translation_status": "unreviewed"}]


@pytest.mark.parametrize(
    ("raw", "expected"),
    [(300, "старше 89 лет"), (89, "89 лет"), (21, "21 год"), (22, "22 года"), (25, "25 лет"), (11, "11 лет"),
     (12, "12 лет"), (101 - 30, "71 год"), ("nan", "не указан"), (None, "не указан"), (-1, "не указан")],
)
def test_ptbxl_age(raw, expected):
    assert age_display("ptb-xl", raw) == expected


def test_age_above_89_in_other_datasets():
    assert age_display("ludb", ">89") == "старше 89 лет"
    assert age_display("chapman", 90) == "старше 89 лет"
    assert age_display("ludb", "34") == "34 года"


def test_russian_plural_teens():
    assert [russian_years(n) for n in (1, 2, 5, 11, 13, 14, 21, 44, 111, 112)] == [
        "1 год", "2 года", "5 лет", "11 лет", "13 лет", "14 лет", "21 год", "44 года", "111 лет", "112 лет"]


def test_sex_codes():
    assert sex_display("ptb-xl", 0) == "мужской"
    assert sex_display("ptb-xl", 1) == "женский"
    assert sex_display("ptb-xl", "1.0") == "женский"
    assert sex_display("ptb-xl", 2) == "не указан"
    assert sex_display("mit-bih-arrhythmia", "M") == "мужской"
    assert sex_display("ludb", "Female") == "женский"
    assert sex_display("qtdb", None) == "не указан"


def mitbih(header: list[str]) -> dict:
    return {"dataset_id": "mit-bih-arrhythmia", "metadata": {"header_comments": header}}


def test_mitbih_header_parsed_into_age_sex_medications_and_comments():
    ctx = build_clinical_context(
        mitbih(["77 M 1199 653 x2", "Digoxin, Isordil, Quinidine", "The PVCs are", "multiform."]), TERMS, COMMENTS)
    assert ctx["age_display"] == "77 лет" and ctx["sex_display"] == "мужской"
    assert ctx["medications"] == [{"text": "дигоксин, изосорбида динитрат, хинидин",
                                   "original": "Digoxin, Isordil, Quinidine", "translation_status": "dictionary"}]
    assert ctx["source_comments"] == [{"text": "Желудочковые экстрасистолы полиморфные.",
                                       "original": "The PVCs are multiform.", "translation_status": "unreviewed"}]
    assert ctx["recording_notes"] == []
    assert ctx["note"] == CONTEXT_NOTE


def test_xform_line_dropped_and_unknown_header_values():
    ctx = build_clinical_context(mitbih(["Produced by xform from record 100", "? ? x1", "None"]), TERMS, COMMENTS)
    assert ctx["age_display"] == "не указан" and ctx["sex_display"] == "не указан"
    assert all("xform" not in item["original"] for item in ctx["medications"] + ctx["source_comments"])
    assert ctx["medications"] == [{"text": "нет", "original": "None", "translation_status": "dictionary"}]
    assert header_age_sex(["69 F 1085 1629 x1"]) == ("69", "F")


def test_ptbxl_metadata_and_quality_flags():
    record = {"dataset_id": "ptb-xl", "metadata": {
        "age": 300, "sex": 1, "height": 170.0, "weight": "nan", "baseline_drift": ", V2-V4",
        "static_noise": None, "burst_noise": "", "electrodes_problems": "nan"}}
    ctx = build_clinical_context(record, TERMS, COMMENTS)
    assert ctx["age_display"] == "старше 89 лет" and ctx["sex_display"] == "женский"
    assert ctx["height_cm"] == 170.0 and "weight_kg" not in ctx
    assert ctx["recording_notes"] == [{"text": "Дрейф изолинии: V2–V4", "original": "baseline_drift=, V2-V4",
                                       "translation_status": "dictionary"}]
    assert ctx["medications"] == [] and ctx["source_comments"] == []


def test_missing_translation_fails_closed():
    with pytest.raises(MissingTranslation):
        build_clinical_context(mitbih(["60 F", "Unknowndrug"]), TERMS, COMMENTS)
    with pytest.raises(MissingTranslation):
        build_clinical_context(mitbih(["60 F", "None", "An untranslated annotator comment."]), TERMS, COMMENTS)
    with pytest.raises(MissingTranslation):
        build_clinical_context({"dataset_id": "ptb-xl", "metadata": {"static_noise": "unbekanntwort"}}, TERMS, COMMENTS)


def test_no_fields_beyond_contract():
    ctx = build_clinical_context({"dataset_id": "vfdb", "metadata": {}}, TERMS, COMMENTS)
    assert set(ctx) == {"age_display", "sex_display", "recording_notes", "medications", "source_comments", "note"}
    assert ctx["age_display"] == "не указан"
