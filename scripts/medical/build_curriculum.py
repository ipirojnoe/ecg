#!/usr/bin/env python3
"""Build the 5-level curriculum from the reviewable lesson sources in medical/lessons/modules/*.json.

The sources hold the Russian texts with their claim IDs; the builder adds only what can be derived (claim unions,
criteria unions, module count), publishes the browser copies and writes the Markdown versions for the reviewers.
"""
from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MEDICAL, PUBLIC_DATA, prune_stale, read_json, sanitize_browser_value, write_json  # noqa: E402
from validation_lib import lesson_number_errors  # noqa: E402

CLAIMS = MEDICAL / "evidence" / "claims.json"
CRITERIA = MEDICAL / "criteria" / "criteria.json"
CASES_INDEX = PUBLIC_DATA / "cases" / "index.json"
MODULES_DIR = MEDICAL / "lessons" / "modules"
OUT = MEDICAL / "lessons" / "curriculum.json"
MD_DIR = MEDICAL / "lessons" / "markdown"

LEVELS = [
    {"level": 1, "title": "Основы ЭКГ", "description": "Электрофизиология, регистрация, калибровка, зубцы, интервалы, частота, ось и QTc."},
    {"level": 2, "title": "Систематическая интерпретация", "description": "Порядок чтения ЭКГ, норма, предсердия, гипертрофии и вольтаж."},
    {"level": 3, "title": "Нарушения ритма и проводимости", "description": "Синусовые и предсердные ритмы, АВ-блокады, WPW, желудочковые аритмии, кардиостимуляция."},
    {"level": 4, "title": "Патологические изменения", "description": "Ишемия и инфаркт, ST-T, QT, электролиты, Бругада, ТЭЛА, перикардит."},
    {"level": 5, "title": "Сложная клиническая практика", "description": "Сочетанные патологии, дифференциальная диагностика, неотложные состояния, динамика и артефакты."},
]


def _claim_union(blocks: list[dict[str, Any]]) -> list[str]:
    return sorted({c for block in blocks for c in block["claim_ids"]})


def load_module(path: Path) -> dict[str, Any]:
    """One lesson source plus the derived unions of its claims and criteria."""
    src = read_json(path)
    if src["module_id"] != path.stem:
        raise SystemExit(f"{path.name}: module_id {src['module_id']} differs from the file name")
    theory = [{**sec, "claim_ids": _claim_union(sec["paragraphs"])} for sec in src["theory"]]
    claim_ids = _claim_union([*theory, *src["examples"], *src["quiz"], src["error_review"]])
    criteria_ids = sorted({*src["criteria_ids"], *(c for q in src["quiz"] for c in q["criteria_ids"])})
    body = {k: v for k, v in src.items() if k != "schema_version"}
    return {**body, "theory": theory, "criteria_ids": criteria_ids, "claim_ids": claim_ids}


def reference_errors(mods: list[dict[str, Any]]) -> list[str]:
    claims = {c["claim_id"]: c for c in read_json(CLAIMS)["claims"]}
    criteria = {c["criterion_id"] for c in read_json(CRITERIA)["criteria"]}
    cases = {c["case_id"] for c in read_json(CASES_INDEX)["cases"]}
    errors: list[str] = []
    for m in mods:
        mid = m["module_id"]
        errors += [f"{mid}: missing claim {c}" for c in m["claim_ids"] if c not in claims]
        errors += [f"{mid}: missing criterion {c}" for c in m["criteria_ids"] if c not in criteria]
        refs = [ex["case_id"] for ex in m["examples"]] + m["practice_case_ids"]
        errors += [f"{mid}: missing case {c}" for c in refs if c not in cases]
        for q in m["quiz"]:
            options = {o["id"] for o in q["options"]}
            errors += [f"{q['question_id']}: correct option {c} does not exist" for c in q["correct_ids"] if c not in options]
        errors += lesson_number_errors(m, claims)
    return errors


def markdown(m: dict[str, Any]) -> str:
    """Reviewer copy: the same texts with claim IDs, correct answers and explanations."""

    def sources(block: dict[str, Any]) -> str:
        return f"_Claims: {', '.join(block['claim_ids'])}_"

    lines = [f"# {m['module_id']} — {m['title']}", "", f"Уровень {m['level']}. {m['summary']}", ""]
    for sec in m["theory"]:
        lines += [f"## {sec['heading']}", ""]
        for par in sec["paragraphs"]:
            lines += [par["text"], "", sources(par), ""]
    lines += ["## Примеры реальных ЭКГ", ""]
    for ex in m["examples"]:
        lines.append(f"- `{ex['case_id']}` — {ex['caption']} {sources(ex)}")
    lines += ["", "## Практика", "", "Случаи: " + ", ".join(m["practice_case_ids"]), "", "## Проверка знаний", ""]
    for q in m["quiz"]:
        lines.append(f"- **{q['question_id']}**: {q['prompt']}")
        lines += [f"  - {o['id']}. {o['text']}{' ✔' if o['id'] in q['correct_ids'] else ''}" for o in q["options"]]
        lines.append(f"  - Пояснение: {q['explanation']} {sources(q)}")
    lines += ["", "## Разбор ошибок", "", m["error_review"]["text"], "", sources(m["error_review"]), "", "## Источники", ""]
    lines.append("Claims: " + ", ".join(m["claim_ids"]))
    return "\n".join(lines) + "\n"


def build() -> int:
    mods = sorted((load_module(p) for p in MODULES_DIR.glob("*.json")), key=lambda m: m["order"])
    errors = reference_errors(mods)
    if errors:
        print("ERRORS:", *errors, sep="\n  ", file=sys.stderr)
        raise SystemExit(1)
    doc = {
        "schema_version": "1.0.0",
        "title": "Образовательная программа по ЭКГ",
        "levels": LEVELS,
        "module_count": len(mods),
        "modules": mods,
    }
    write_json(OUT, doc)
    write_json(PUBLIC_DATA / "lessons" / "curriculum.json", sanitize_browser_value(doc), compact=True)
    write_json(PUBLIC_DATA / "medical" / "curriculum.json", sanitize_browser_value(doc), compact=True)
    MD_DIR.mkdir(parents=True, exist_ok=True)
    for m in mods:
        (MD_DIR / f"{m['module_id']}.md").write_text(markdown(m), encoding="utf-8")
    prune_stale(MD_DIR, "*.md", {m["module_id"] for m in mods})
    print(f"Wrote {len(mods)} modules, {sum(len(m['quiz']) for m in mods)} quiz questions")
    return 0


if __name__ == "__main__":
    raise SystemExit(build())
