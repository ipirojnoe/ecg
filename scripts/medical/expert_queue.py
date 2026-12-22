#!/usr/bin/env python3
"""Expert review queue (task T1.7, decision D-02): medical/review/EXPERT_QUEUE.md + medical/review/expert_queue.csv.

Generated deterministically from the review files of the pipeline; nothing here is a medical decision:
it lists what a physician has to confirm or correct (checklists CHK-EXP-01…07, plan section 13).
"""
from __future__ import annotations

import csv
import io
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import ROOT, read_json  # noqa: E402

QUEUE_MD = "medical/review/EXPERT_QUEUE.md"
QUEUE_CSV = "medical/review/expert_queue.csv"
CSV_FIELDS = ["kind", "check", "item_id", "case_title", "subject", "reason", "what_to_check", "status"]


def _cell(text: Any) -> str:
    return " ".join(str(text or "").split()).replace("|", "\\|")


def queue_rows(root: Path = ROOT) -> list[dict[str, str]]:
    med = root / "medical"
    cases = {c["case_id"]: c for c in read_json(med / "cases" / "cases.json")["cases"]}
    reviews = read_json(med / "review" / "expert_reviews.json")["reviews"]
    reviewed = {r["case_id"] for r in reviews if r.get("case_id")}
    rows: list[dict[str, str]] = []

    for e in sorted(read_json(med / "review" / "answer_key_exceptions.json")["exceptions"], key=lambda e: (e["case_id"], e["rule"], e["detail_contains"])):
        reviewer = str(e.get("reviewer") or "")
        if not reviewer.startswith("pending") or e["case_id"] in reviewed:
            continue
        case = cases.get(e["case_id"], {})
        rows.append({
            "kind": "disputed_case",
            "check": "CHK-EXP-02",
            "item_id": e["case_id"],
            "case_title": case.get("title", ""),
            "subject": f"{e['rule']}: {e['detail_contains']}",
            "reason": e["reason"],
            "what_to_check": reviewer.removeprefix("pending:").strip(),
            "status": case.get("expert_review_status", ""),
        })

    crosscheck_path = med / "review" / "answer_key_crosscheck.json"
    if crosscheck_path.exists():
        cc = read_json(crosscheck_path)
        status_ru = {"contradicted": "противоречие: ≥ 2 независимых измерителя", "inconclusive": "измерители расходятся",
                     "single_source": "расхождение по одному измерителю"}
        for r in cc["results"]:
            if r["status"] not in status_ru or r["case_id"] in reviewed:
                continue
            t = r["threshold"]
            vals = "; ".join(f"{cc['measurers'].get(k, k)}: {v}" for k, v in r["values"].items())
            rows.append({
                "kind": "auto_crosscheck",
                "check": "CHK-EXP-02",
                "item_id": r["case_id"],
                "case_title": cases.get(r["case_id"], {}).get("title", ""),
                "subject": f"{r['taxonomy_id']} / {r['criterion_id']} ({t['operator']} {t['value']} {t['unit']})",
                "reason": f"{status_ru[r['status']]}. {vals}",
                "what_to_check": "Подтвердить или исправить ответ по записи; автоматическая сверка не является экспертной проверкой",
                "status": cases.get(r["case_id"], {}).get("expert_review_status", ""),
            })

    for t in read_json(root / "acceptance" / "spec" / "terminology.json")["expert_review_terms"]:
        rows.append({"kind": "term", "check": "CHK-EXP-03", "item_id": t["pattern"], "case_title": "", "subject": t["pattern"],
                     "reason": t["note"], "what_to_check": "Выбрать термин для словаря terms_ru.json", "status": "pending"})

    for c in read_json(med / "mappings" / "source_comments_ru.json")["comments"]:
        if c["translation_status"] == "reviewed":
            continue
        rows.append({"kind": "translation", "check": "CHK-EXP-06", "item_id": ", ".join(c["records"]), "case_title": "",
                     "subject": c["original"], "reason": c["text_ru"], "what_to_check": "Проверить перевод комментария аннотатора",
                     "status": c["translation_status"]})
    terms = read_json(med / "mappings" / "metadata_terms_ru.json")
    for section in ("medications", "recording_flags", "recording_flag_words", "recording_flag_phrases", "beat_annotation_symbols"):
        for t in terms.get(section, []):
            if t.get("translation_status") == "reviewed":
                continue
            rows.append({"kind": "translation", "check": "CHK-EXP-06", "item_id": f"{section}:{t.get('original') or t.get('field')}",
                         "case_title": "", "subject": str(t.get("original") or t.get("field")), "reason": t["text_ru"],
                         "what_to_check": "Проверить перевод по словарю метаданных", "status": "unreviewed"})
    for lim in read_json(med / "mappings" / "case_limitations_ru.json")["limitations"]:
        if lim.get("translation_status") == "reviewed":
            continue
        rows.append({"kind": "translation", "check": "CHK-EXP-06", "item_id": f"case_limitations:{lim['original'][:60]}",
                     "case_title": "", "subject": lim["original"], "reason": lim["text_ru"],
                     "what_to_check": "Проверить перевод ограничения разметки/измерений", "status": "unreviewed"})
    for lim in read_json(med / "evidence" / "applicability_limits_ru.json")["limits"]:
        if lim.get("translation_status") == "reviewed":
            continue
        rows.append({"kind": "translation", "check": "CHK-EXP-06", "item_id": f"applicability_limits:{lim['claim_id']}",
                     "case_title": "", "subject": lim["original"], "reason": lim["text_ru"],
                     "what_to_check": "Проверить перевод ограничения применимости источника", "status": "unreviewed"})

    for g in read_json(med / "review" / "card_gaps.json")["gaps"]:
        rows.append({"kind": "card_gap", "check": "CHK-EXP-04", "item_id": g["taxonomy_id"], "case_title": "",
                     "subject": g.get("section", ""), "reason": g.get("reason", ""), "what_to_check": "Дополнить карточку по источнику",
                     "status": "pending"})

    for e in sorted(read_json(med / "mappings" / "excluded_labels.json")["exclusions"], key=lambda e: (e["dataset_id"], e["field"], e["label"])):
        rows.append({"kind": "excluded_label", "check": "CHK-EXP-01", "item_id": f"{e['dataset_id']}:{e['label']}", "case_title": "",
                     "subject": e["label"], "reason": e["reason"],
                     "what_to_check": "Подтвердить, что метка не задаёт верный ответ" + (
                         f"; не считать неверными: {', '.join(e['suggests_taxonomy_ids'])}" if e.get("suggests_taxonomy_ids") else ""),
                     "status": "pending"})

    for e in sorted(read_json(med / "coverage" / "coverage_exceptions.json")["exceptions"], key=lambda e: e["taxonomy_id"]):
        rows.append({"kind": "coverage_exception", "check": "CHK-EXP-07", "item_id": e["taxonomy_id"], "case_title": "",
                     "subject": f"доступно ЭКГ: {e['max_available']}", "reason": e["reason"],
                     "what_to_check": "Подтвердить, что подходящих записей в открытых наборах нет: " + ", ".join(e["searched_datasets"]),
                     "status": "pending"})
    return rows


def render(rows: list[dict[str, str]], root: Path = ROOT) -> tuple[str, str]:
    by_kind: dict[str, list[dict[str, str]]] = {}
    for r in rows:
        by_kind.setdefault(r["kind"], []).append(r)
    selection = read_json(root / "medical" / "datasets" / "selection.json")
    new_records = sorted(
        (r["ecg_id"], r["selection_rule"]) for ds in selection["datasets"].values() for r in ds["records"] if r.get("selection_rule")
    )
    md = [
        "# Очередь экспертной проверки",
        "",
        "Файл генерируется `scripts/medical/expert_queue.py` (сборка `build_all.py`); правки вносятся в исходные файлы, а не сюда.",
        "Решения эксперта записываются в `medical/review/expert_reviews.json`, подписи — в `acceptance/signoffs.json` (раздел 13 плана).",
        "Автоматические проверки не заменяют врача: статус `expert_reviewed` назначает только эксперт.",
        "",
        "## Сводка",
        "",
        "| Что проверить | Чек-лист | Позиций |",
        "|---|---|---|",
        f"| Спорные случаи (`disputed`) | CHK-EXP-02 | {len({r['item_id'] for r in by_kind.get('disputed_case', [])})} случаев, {len(by_kind.get('disputed_case', []))} вопросов |",
        f"| Автоматическая сверка: ответы, которым противоречат измерения | CHK-EXP-02 | {len(by_kind.get('auto_crosscheck', []))} |",
        f"| Исключённые метки наборов данных | CHK-EXP-01 | {len(by_kind.get('excluded_label', []))} |",
        "| Таблица подсказок `acceptance/spec/answer_key_hints.json` | CHK-EXP-01 | вся таблица |",
        f"| Термины на решение | CHK-EXP-03 | {len(by_kind.get('term', []))} |",
        f"| Пробелы карточек | CHK-EXP-04 | {len(by_kind.get('card_gap', []))} |",
        f"| Непроверенные переводы | CHK-EXP-06 | {len(by_kind.get('translation', []))} |",
        f"| Новые записи (T1.6) | CHK-EXP-07 | {len(new_records)} |",
        f"| Исключения покрытия | CHK-EXP-07 | {len(by_kind.get('coverage_exception', []))} |",
        "",
    ]
    sections = [
        ("disputed_case", "Спорные случаи", ["Случай", "ID", "Правило", "Почему спорно", "Что проверить"],
         lambda r: [r["case_title"], f"`{r['item_id']}`", r["subject"], r["reason"], r["what_to_check"]]),
        ("auto_crosscheck", "Автоматическая сверка ответов с измерениями (не экспертная проверка)",
         ["Случай", "ID", "Тема / критерий", "Измерения", "Что проверить"],
         lambda r: [r["case_title"], f"`{r['item_id']}`", r["subject"], r["reason"], r["what_to_check"]]),
        ("excluded_label", "Метки, не задающие ответ", ["Метка", "Почему исключена", "Что проверить"],
         lambda r: [f"`{r['item_id']}`", r["reason"], r["what_to_check"]]),
        ("term", "Термины на решение", ["Термин", "Вопрос"], lambda r: [r["subject"], r["reason"]]),
        ("card_gap", "Пробелы карточек", ["Тема", "Раздел", "Причина"], lambda r: [r["item_id"], r["subject"], r["reason"]]),
        ("translation", "Переводы", ["Где", "Оригинал", "Перевод", "Статус"],
         lambda r: [f"`{r['item_id']}`", r["subject"], r["reason"], r["status"]]),
        ("coverage_exception", "Исключения покрытия", ["Тема", "Доступно", "Причина", "Что проверить"],
         lambda r: [r["item_id"], r["subject"], r["reason"], r["what_to_check"]]),
    ]
    for kind, title, header, cells in sections:
        md += [f"## {title}", ""]
        items = by_kind.get(kind, [])
        if not items:
            md += ["Нет позиций.", ""]
            continue
        md += ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
        md += ["| " + " | ".join(_cell(c) for c in cells(r)) + " |" for r in items]
        md.append("")
    md += ["## Новые записи (T1.6)", ""]
    if new_records:
        md += ["| Запись | Правило отбора |", "|---|---|"] + [f"| `{e}` | {_cell(rule)} |" for e, rule in new_records] + [""]
    else:
        md += ["Нет позиций.", ""]
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=CSV_FIELDS, lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return "\n".join(md).rstrip("\n") + "\n", buf.getvalue()


def write_queue(root: Path = ROOT) -> dict[str, int]:
    rows = queue_rows(root)
    md, table = render(rows, root)
    (root / QUEUE_MD).write_text(md, encoding="utf-8")
    (root / QUEUE_CSV).write_text(table, encoding="utf-8")
    counts: dict[str, int] = {}
    for r in rows:
        counts[r["kind"]] = counts.get(r["kind"], 0) + 1
    return counts


def main() -> int:
    counts = write_queue(ROOT)
    print(f"Expert queue written to {QUEUE_MD}: {counts}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
