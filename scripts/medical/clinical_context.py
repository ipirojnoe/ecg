#!/usr/bin/env python3
"""Human-readable clinical context from real record metadata (decision D-08, plan section 7.2).

Only values present in the dataset metadata are shown. Nothing is invented:
- age/sex are converted to Russian display strings by fixed dataset rules;
- PTB-XL height/weight and recording-quality flags are shown as recorded;
- MIT-BIH/QTDB header lines: line 1 = age/sex, line 2 = medications, line 3+ = annotator comments;
  technical lines ("Produced by xform ...") are dropped.
Medications and quality-flag words are translated by the dictionary
``medical/mappings/metadata_terms_ru.json``; free annotator comments are translated manually in
``medical/mappings/source_comments_ru.json`` and stay ``unreviewed`` until an expert checks them.
A value without a translation stops the build (fail-closed) instead of being shown untranslated.
"""
from __future__ import annotations

import re
from typing import Any

PTBXL_AGE_CODE_OVER_89 = 300.0
CONTEXT_NOTE = "Данные из метаданных записи; анамнез отсутствует."
TECHNICAL_HEADER_LINE = re.compile(r"produced by|xform", re.I)
PTBXL_QUALITY_FLAGS = ("baseline_drift", "static_noise", "burst_noise", "electrodes_problems")
UNKNOWN_VALUES = {"", "unknown", "nan", "none", "null", "n/a", "?"}
LEAD_TOKENS = {
    "i": "I",
    "ii": "II",
    "iii": "III",
    "avr": "aVR",
    "avl": "aVL",
    "avf": "aVF",
}


class MissingTranslation(ValueError):
    """Raised when a metadata value has no dictionary entry or manual translation."""


def russian_years(n: int) -> str:
    """Return «N год/года/лет» with Russian plural agreement."""
    if n % 10 == 1 and n % 100 != 11:
        word = "год"
    elif 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        word = "года"
    else:
        word = "лет"
    return f"{n} {word}"


def _number(value: Any) -> float | None:
    if value is None:
        return None
    text = str(value).strip()
    if text.lower() in UNKNOWN_VALUES:
        return None
    try:
        number = float(text)
    except ValueError:
        return None
    if number != number:  # NaN
        return None
    return number


def age_display(dataset_id: str, raw_age: Any) -> str:
    """PTB-XL codes ages above 89 as 300 (dataset documentation); every dataset: >89 -> «старше 89 лет»."""
    if raw_age is not None and str(raw_age).strip().replace(" ", "") in {">89", "89+"}:
        return "старше 89 лет"  # LUDB writes ages above 89 as ">89"
    age = _number(raw_age)
    if age is None or age < 0:
        return "не указан"
    if (dataset_id == "ptb-xl" and age >= PTBXL_AGE_CODE_OVER_89) or age > 89:
        return "старше 89 лет"
    return russian_years(int(age))


def sex_display(dataset_id: str, raw_sex: Any) -> str:
    """PTB-XL: 0 = male, 1 = female (dataset documentation); other datasets: M/F/Male/Female."""
    if raw_sex is None:
        return "не указан"
    code = str(raw_sex).strip()
    if dataset_id == "ptb-xl":
        number = _number(code)
        return {0: "мужской", 1: "женский"}.get(int(number) if number is not None else -1, "не указан")
    return {"m": "мужской", "male": "мужской", "f": "женский", "female": "женский"}.get(code.lower(), "не указан")


def header_age_sex(header_comments: list[str]) -> tuple[str | None, str | None]:
    """MIT-BIH/QTDB header line 1: «<age> <sex> ...»; «?» means unknown."""
    if not header_comments:
        return None, None
    m = re.match(r"\s*(\S+)\s+([MF?])\b", header_comments[0])
    if not m:
        return None, None
    age, sex = m.group(1), m.group(2)
    return (None if age in {"?", "-1"} else age), (None if sex == "?" else sex)


def _content_lines(header_comments: list[str]) -> list[str]:
    return [line for line in header_comments if line.strip() and not TECHNICAL_HEADER_LINE.search(line)]


def _normalise_space(text: str) -> str:
    return " ".join(text.split())


def _translate_medications(line: str, terms: dict[str, Any]) -> dict[str, str]:
    medications = {m["original"].lower(): m for m in terms["medications"]}
    parts = [p.strip() for p in line.split(",") if p.strip()]
    if not parts:
        raise MissingTranslation(f"empty medication line {line!r}")
    texts = []
    for part in parts:
        entry = medications.get(part.lower())
        if entry is None:
            raise MissingTranslation(f"medication {part!r} is not in medical/mappings/metadata_terms_ru.json")
        texts.append(entry["text_ru"])
    return {"text": ", ".join(texts), "original": _normalise_space(line), "translation_status": "dictionary"}


def _translate_flag_value(raw: str, terms: dict[str, Any]) -> str:
    words = {w["original"].lower(): w["text_ru"] for w in terms["recording_flag_words"]}
    phrases = sorted(terms.get("recording_flag_phrases", []), key=lambda p: -len(p["original"]))
    text = raw.strip(" ,;")
    lowered = text.lower()
    for phrase in phrases:
        if lowered == phrase["original"].lower():
            return phrase["text_ru"]
    by_phrase = {phrase["original"].lower(): phrase["text_ru"] for phrase in phrases}
    chunks = []
    for chunk in text.split(","):
        phrase = by_phrase.get(" ".join(chunk.split()).lower())
        if phrase is not None:  # a known phrase inside a comma-separated list, e.g. " , alles, noisy recording,"
            chunks.append(phrase)
            continue
        tokens = [_translate_flag_token(token, words) for token in chunk.split()]
        if tokens:
            chunks.append(" ".join(tokens))
    return ", ".join(chunks)


def _translate_flag_token(token: str, words: dict[str, str]) -> str:
    """Translate one token of a PTB-XL flag value: lead names/ranges are normalised, words via dictionary."""
    pieces = re.split(r"(-)", token)
    out = []
    for piece in pieces:
        if piece == "-":
            out.append("–")
            continue
        low = piece.lower()
        if low in LEAD_TOKENS:
            out.append(LEAD_TOKENS[low])
        elif re.fullmatch(r"v\d{0,2}", low):
            out.append("V" + low[1:])
        elif re.fullmatch(r"\d{1,2}", low):
            out.append(low)
        elif low in words:
            out.append(words[low])
        else:
            raise MissingTranslation(f"recording-quality word {piece!r} is not in medical/mappings/metadata_terms_ru.json")
    return "".join(out)


def _recording_notes(meta: dict[str, Any], terms: dict[str, Any]) -> list[dict[str, str]]:
    flag_names = {f["field"]: f["text_ru"] for f in terms["recording_flags"]}
    notes = []
    for field in PTBXL_QUALITY_FLAGS:
        raw = meta.get(field)
        if raw in (None, "") or str(raw).strip(" ,").lower() in UNKNOWN_VALUES:
            continue
        if field not in flag_names:
            raise MissingTranslation(f"quality flag {field} is not in medical/mappings/metadata_terms_ru.json")
        value = _translate_flag_value(str(raw), terms)
        notes.append(
            {
                "text": f"{flag_names[field]}: {value}" if value else flag_names[field],
                "original": f"{field}={str(raw).strip()}",
                "translation_status": "dictionary",
            }
        )
    return notes


def _source_comments(lines: list[str], comments: dict[str, Any]) -> list[dict[str, str]]:
    if not lines:
        return []
    original = _normalise_space(" ".join(lines))
    entry = comments.get(original)
    if entry is None:
        raise MissingTranslation(f"annotator comment has no manual translation in medical/mappings/source_comments_ru.json: {original!r}")
    return [{"text": entry["text_ru"], "original": original, "translation_status": entry["translation_status"]}]


def _positive(value: Any) -> float | None:
    number = _number(value)
    if number is None or number <= 0:
        return None
    return int(number) if float(number).is_integer() else number


def build_clinical_context(
    record: dict[str, Any],
    terms: dict[str, Any],
    comment_translations: list[dict[str, Any]],
) -> dict[str, Any]:
    """Build the ``clinical_context`` object of a case from the record's real metadata."""
    ds = record["dataset_id"]
    meta = record.get("metadata") or {}
    header = [str(x) for x in meta.get("header_comments") or []]
    comments = {_normalise_space(c["original"]): c for c in comment_translations}
    raw_age, raw_sex = meta.get("age"), meta.get("sex")
    if raw_age is None and raw_sex is None and header:
        raw_age, raw_sex = header_age_sex(header)
    ctx: dict[str, Any] = {
        "age_display": age_display(ds, raw_age),
        "sex_display": sex_display(ds, raw_sex),
    }
    height, weight = _positive(meta.get("height")), _positive(meta.get("weight"))
    if height is not None:
        ctx["height_cm"] = height
    if weight is not None:
        ctx["weight_kg"] = weight
    ctx["recording_notes"] = _recording_notes(meta, terms)
    medications: list[dict[str, str]] = []
    lines = _content_lines(header)
    if len(lines) >= 2:
        medications.append(_translate_medications(lines[1], terms))
    rx = meta.get("rx")
    if rx is not None and str(rx).strip().lower() not in UNKNOWN_VALUES:
        medications.append(_translate_medications(str(rx), terms))
    ctx["medications"] = medications
    source_lines = lines[2:] if len(lines) >= 3 else []
    for field in ("hx", "sx"):
        value = meta.get(field)
        if value is not None and str(value).strip().lower() not in UNKNOWN_VALUES:
            source_lines.append(str(value))
    ctx["source_comments"] = _source_comments(source_lines, comments)
    ctx["note"] = CONTEXT_NOTE
    return ctx
