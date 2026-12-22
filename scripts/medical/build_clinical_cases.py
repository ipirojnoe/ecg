#!/usr/bin/env python3
"""Build evidence-linked clinical cases and tasks from verified ECG records.

All correct answers are derived deterministically from:
- normalized dataset labels (preserving raw labels and provenance),
- source manual annotations (reference measurements),
- dataset beat/rhythm annotation content.
No patient history is fabricated; only dataset-provided metadata is shown.
"""
from __future__ import annotations

import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_protocol import TASKS_SCORE, load_builder, max_score  # noqa: E402
from case_explanations import MIN_EXPLANATION_CHARS, ExplanationBuilder, ru_number  # noqa: E402
from clinical_context import build_clinical_context  # noqa: E402
from crosscheck_answer_keys import contradicted_case_ids, crosscheck_cases, review_note_sentences, write_reports  # noqa: E402
from common import (  # noqa: E402
    MEDICAL,
    PUBLIC_DATA,
    ensure_dirs,
    prune_stale,
    read_json,
    seeded_rank,
    write_json,
)

RECORDS_DIR = MEDICAL / "datasets" / "records"
ANN_DIR = MEDICAL / "annotations"
MEAS_DIR = MEDICAL / "measurements"
TAXONOMY = MEDICAL / "taxonomy" / "taxonomy.json"
CARDS = MEDICAL / "knowledge" / "cards.json"
CRITERIA = MEDICAL / "criteria" / "criteria.json"
CLAIMS = MEDICAL / "evidence" / "claims.json"
CASES_SRC = MEDICAL / "cases" / "cases.json"
CASE_NUMBERS = MEDICAL / "cases" / "case_numbers.json"
CANONICAL_GROUPS = MEDICAL / "cases" / "canonical_groups.json"
EXCEPTIONS = MEDICAL / "review" / "answer_key_exceptions.json"
METADATA_TERMS = MEDICAL / "mappings" / "metadata_terms_ru.json"
SOURCE_COMMENTS = MEDICAL / "mappings" / "source_comments_ru.json"
CASE_LIMITATIONS_RU = MEDICAL / "mappings" / "case_limitations_ru.json"
PUB_CASES = PUBLIC_DATA / "cases"
SEED = "ecg-case-options-v1"

FIELD_LABELS = {
    "rr_ms": "RR",
    "pr_ms": "PR",
    "qrs_ms": "QRS",
    "qt_ms": "QT",
}
FIELD_PROMPTS = {
    "rr_ms": "Измерьте калиперами интервал RR (мс) между двумя соседними зубцами R.",
    "pr_ms": "Измерьте калиперами интервал PQ (PR) в мс: от начала зубца P до начала QRS.",
    "qrs_ms": "Измерьте калиперами ширину комплекса QRS (мс).",
    "qt_ms": "Измерьте калиперами интервал QT (мс): от начала QRS до конца зубца T.",
}
FIELD_CLAIMS = {
    "rr_ms": ["CLM-RATE-CALC", "CLM-RATE-RWAVE", "CLM-PR-INTERVAL"],
    "pr_ms": ["CLM-PR-INTERVAL", "CLM-1AVB"],
    "qrs_ms": ["CLM-QRS-WIDTH", "CLM-RBBB-FEATURES", "CLM-LBBB-FEATURES"],
    "qt_ms": ["CLM-QT-MEASURE", "CLM-QT-CAVEAT", "CLM-AHA4-QT-LONGEST-LEAD"],
}
FIELD_CRITERIA = {
    "rr_ms": ["CRIT-MEASURE-INTERVALS", "CRIT-NSR-RATE"],
    "pr_ms": ["CRIT-MEASURE-INTERVALS", "CRIT-PR-NORMAL", "CRIT-PR-LONG"],
    "qrs_ms": ["CRIT-MEASURE-INTERVALS", "CRIT-QRS-NORMAL", "CRIT-RBBB", "CRIT-LBBB"],
    "qt_ms": ["CRIT-MEASURE-INTERVALS", "CRIT-QT-PROLONGED", "CRIT-QTC-FORMULAS"],
}


def assign_case_numbers(case_ids: list[str], numbers_doc: dict[str, Any]) -> dict[str, int]:
    """Stable neutral numbers (decision D-23): existing numbers never change; new cases get the next numbers."""
    numbers = dict(numbers_doc["numbers"])
    if len(set(numbers.values())) != len(numbers):
        raise RuntimeError("medical/cases/case_numbers.json contains a reused number")
    next_number = max(numbers.values(), default=0) + 1
    for cid in sorted(case_ids):
        if cid not in numbers:
            numbers[cid] = next_number
            next_number += 1
    if next_number > 1000:
        raise RuntimeError("Case numbers exceed three digits")
    return numbers


def review_state(case_id: str, exceptions: list[dict[str, Any]]) -> tuple[str, str | None]:
    """A case with a pending answer-key exception is published as disputed with the reasons as review note."""
    pending = [e for e in exceptions if e["case_id"] == case_id and str(e.get("reviewer", "")).startswith("pending")]
    if not pending:
        return "not_expert_reviewed", None
    reasons = sorted({e["reason"] for e in pending})
    return "disputed", "Требует проверки экспертом. " + " ".join(reasons)


# Basic rhythm topics do not count as a finding when grading case complexity
# (acceptance/spec/content_targets.json → coverage.main_finding_ignored_topics).
BASIC_RHYTHM_TOPICS = {"DX-001", "DX-002"}


def _difficulty(dataset_id: str, answer_topics: list[str], section_of: dict[str, str]) -> int:
    """Case complexity, not topic rarity (decision D-28). Findings are answer topics other than sinus rhythm:
    1 «Базовый» — a main finding with at most one accompanying finding (the «main finding» of CHK-DATA-03);
    2 «Средний» — three findings, or a 30-min two-lead Holter-type record (MIT-BIH);
    3 «Продвинутый» — four or more findings, findings in three or more classifier sections,
    or a long monitoring record without a 12-lead context (VFDB, QTDB)."""
    findings = set(answer_topics) - BASIC_RHYTHM_TOPICS
    finding_sections = {section_of[t] for t in findings}
    if dataset_id in {"vfdb", "qtdb"} or len(findings) >= 4 or len(finding_sections) >= 3:
        return 3
    if dataset_id == "mit-bih-arrhythmia" or len(findings) == 3:
        return 2
    return 1


class OptionPlanner:
    """Deterministic answer options without answer leakage (task T1.4, plan section 7.1).

    Wrong options never include a correct answer, a topic suggested by any label of the record or a
    methodological topic; they are the nearest topics of the same classifier section (classifier
    order), falling back to the same canonical group.
    """

    def __init__(self, taxonomy_items: list[dict[str, Any]], groups_doc: dict[str, Any]):
        self.items = taxonomy_items
        self.tax = {x["id"]: x for x in taxonomy_items}
        self.position = {x["id"]: i for i, x in enumerate(taxonomy_items)}
        self.groups = groups_doc["groups"]
        self.null_option = groups_doc["null_option"]
        self.non_answer = set(groups_doc["non_answer_topics"]["ids"])
        self.count = int(groups_doc["distractors"]["count"])
        self.group_of_section = {sec: g["id"] for g in self.groups for sec in g["sections"]}
        self.never_wrong = groups_doc["distractors"]["never_wrong_together"]["rules"]

    def group_of(self, topic: str) -> str:
        return self.group_of_section[self.tax[topic]["section"]]

    def answer_topics(self, topics: list[str]) -> list[str]:
        return [t for t in topics if t not in self.non_answer]

    def _pool(self, sections: set[str], excluded: set[str]) -> list[str]:
        return [x["id"] for x in self.items if x["section"] in sections and x["id"] not in excluded and x["id"] not in self.non_answer]

    def _nearest(self, pool: list[str], anchors: list[str], count: int) -> list[str]:
        """Topics closest in classifier order to an answer of the same section (other sections rank after)."""

        def distance(topic: str) -> tuple[int, int, int]:
            same = [abs(self.position[topic] - self.position[a]) for a in anchors if self.tax[a]["section"] == self.tax[topic]["section"]]
            other = [abs(self.position[topic] - self.position[a]) for a in anchors]
            return (0, min(same), self.position[topic]) if same else (1, min(other), self.position[topic])

        return sorted(pool, key=distance)[:count]

    def not_wrong(self, key: set[str]) -> set[str]:
        """Topics compatible with the whole key (canonical_groups.json → never_wrong_together)."""
        return {t for r in self.never_wrong if set(r["when_all"]) <= key for t in r["not_wrong"]}

    def distractors(self, correct: list[str], excluded: set[str], group_sections: set[str] | None, seed_key: str) -> list[str]:
        blocked = set(correct) | excluded
        if not correct:
            pool = self._pool(group_sections or set(), blocked)
            return sorted(pool, key=lambda t: seeded_rank(seed_key, t))[: self.count]
        own_sections = {self.tax[t]["section"] for t in correct}
        chosen = self._nearest(self._pool(own_sections, blocked), correct, self.count)
        if len(chosen) < self.count and group_sections:
            rest = self._pool(group_sections, blocked | set(chosen))
            chosen += self._nearest(rest, correct, self.count - len(chosen))
        return chosen

    def option(self, topic: str) -> dict[str, str]:
        return {"id": topic, "label": self.tax[topic]["name_ru"]}

    def ordered(self, options: list[dict[str, str]], seed_key: str) -> list[dict[str, str]]:
        return sorted(options, key=lambda o: seeded_rank(seed_key + "-order", o["id"]))


def _make_diagnosis_task(
    record: dict[str, Any],
    meas: dict[str, Any],
    planner: OptionPlanner,
    texts: ExplanationBuilder,
    card_claims: dict[str, list[str]],
    criteria_by_topic: dict[str, list[str]],
    weight: int,
) -> dict[str, Any] | None:
    ecg_id = record["ecg_id"]
    ds_id = record["dataset_id"]
    correct = planner.answer_topics([nd["taxonomy_id"] for nd in record["normalized_diagnoses"]])
    if not correct:
        return None
    suggested = {s["taxonomy_id"] for s in record.get("label_suggested_taxonomy_ids", [])} | planner.not_wrong(set(correct))
    task_id = f"case-{ecg_id}-diagnosis"
    claims = sorted({c for t in correct for c in card_claims.get(t, [])})
    criteria = sorted({c for t in correct for c in criteria_by_topic.get(t, [])})
    explanation = texts.diagnosis(ds_id, correct, meas)
    null_id = planner.null_option["id"]
    groups_with_findings = {planner.group_of(t) for t in correct}
    if len(groups_with_findings) >= 2:
        groups = []
        for g in planner.groups:
            ids = [t for t in correct if planner.group_of(t) == g["id"]]
            seed_key = f"{SEED}:{task_id}:{g['id']}"
            wrong = planner.distractors(ids, suggested, set(g["sections"]), seed_key)
            options = planner.ordered([planner.option(t) for t in ids + wrong], seed_key)
            options.append(dict(planner.null_option))
            options = texts.topic_options(ds_id, options, ids, null_id)
            groups.append(
                {
                    "id": g["id"],
                    "label": g["label"],
                    "prompt": g["prompt"],
                    "options": options,
                    "correct_ids": ids or [planner.null_option["id"]],
                    "scoring": {"mode": "partial_multi_select", "wrong_selection_penalty": True},
                }
            )
        return {
            "task_id": task_id,
            "type": "grouped_select",
            "prompt": "Составьте заключение по этой ЭКГ. В каждой группе отметьте находки или выберите «Нет признаков в этой группе».",
            "weight": weight,
            "groups": groups,
            "scoring": {"mode": "weighted_grouped_partial", "max_score": weight},
            "criteria_ids": criteria,
            "claim_ids": claims,
            "explanation": explanation,
        }
    group = next(g for g in planner.groups if g["id"] in groups_with_findings)
    seed_key = f"{SEED}:{task_id}"
    wrong = planner.distractors(correct, suggested, set(group["sections"]), seed_key)
    options = texts.topic_options(ds_id, planner.ordered([planner.option(t) for t in correct + wrong], seed_key), correct, null_id)
    return {
        "task_id": task_id,
        "type": "multi_select",
        "prompt": "Отметьте все находки на этой ЭКГ.",
        "weight": weight,
        "options": options,
        "correct_ids": correct,
        "scoring": {"mode": "partial_multi_select", "wrong_selection_penalty": True, "max_score": weight},
        "criteria_ids": criteria,
        "claim_ids": claims,
        "explanation": explanation,
    }


def _make_annotation_task(record: dict[str, Any], weight: int, beat_names: dict[str, str], texts: ExplanationBuilder) -> dict[str, Any]:
    ecg_id = record["ecg_id"]
    counts = record["labels"].get("beat_symbol_counts", {})
    present_symbols = [s for s, c in counts.items() if c > 0]
    distractor_symbols = ["N", "V", "A", "F", "S", "Q", "L", "R"]
    missing = sorted({*present_symbols, *distractor_symbols} - set(beat_names))
    if missing:
        raise RuntimeError(f"{ecg_id}: beat symbols {missing} are not in metadata_terms_ru.json beat_annotation_symbols")
    correct = sorted(present_symbols)
    distractor_pool = [s for s in distractor_symbols if s not in correct]
    distractor_pool.sort(key=lambda s: seeded_rank(f"{SEED}:{ecg_id}:ann", s))
    options = [
        {"id": s, "label": f"{s} — {beat_names[s]}", "rationale": texts.beat_option(s, counts.get(s, 0))}
        for s in correct + distractor_pool[:3]
    ]
    options.sort(key=lambda o: seeded_rank(f"{SEED}:{ecg_id}:ann-order", o["id"]))
    return {
        "task_id": f"case-{ecg_id}-annotations",
        "type": "multi_select",
        "prompt": "Какие типы комплексов отмечены на этой записи в разметке MIT-BIH?",
        "weight": weight,
        "options": options,
        "correct_ids": correct,
        "scoring": {"mode": "partial_multi_select", "wrong_selection_penalty": True, "max_score": weight},
        "criteria_ids": ["CRIT-ANNOTATION-ORIGIN"],
        "claim_ids": ["CLM-MITDB-ANNOTATION", "CLM-MITDB-ANNOTATION-REVIEW"],
        "explanation": texts.beats_explanation({s: counts[s] for s in correct}),
    }


def _make_numeric_task(
    record: dict[str, Any],
    meas: dict[str, Any],
    weight: int,
    texts: ExplanationBuilder,
) -> dict[str, Any] | None:
    rec = meas.get("recommended")
    if not rec:
        return None
    ecg_id = record["ecg_id"]
    if record["dataset_id"] == "mit-bih-arrhythmia":
        rr = float(rec["rr_ms"])
        task = {
            "task_id": f"case-{ecg_id}-measurement-rr",
            "type": "numeric",
            "prompt": "Измерьте калиперами интервал RR (мс) между соседними нормальными комплексами (N–N) в отмеченном месте записи.",
            "weight": weight,
            "answer": {"value": rr, "unit": "ms", "tolerance": 20.0, "tolerance_type": "absolute"},
            "scoring": {"mode": "numeric_within_tolerance", "max_score": weight},
            "criteria_ids": ["CRIT-MEASURE-INTERVALS"],
            "claim_ids": ["CLM-RATE-CALC", "CLM-RATE-RWAVE", "CLM-MITDB-ANNOTATION"],
            "reference": {
                "annotation_file": f"medical/annotations/{ecg_id}.json",
                "method": meas["method"],
                "start_sample": rec["start_sample"],
                "end_sample": rec["end_sample"],
                "lead": rec["lead"],
                "tolerance_justification": meas["tolerance"]["justification"],
            },
            "explanation": texts.numeric(
                "rr_ms", "RR", rr, 20.0, f"отведение {rec['lead']}", "расстояние между соседними отметками комплексов в исходной разметке"
            ),
        }
        return task
    values = rec.get("values", {})
    available_fields = [f for f in ["pr_ms", "qrs_ms", "qt_ms", "rr_ms"] if values.get(f) is not None]
    if not available_fields:
        return None
    # Deterministic rotation across records to cover multiple interval types.
    order = sorted(available_fields, key=lambda f: seeded_rank(f"{SEED}:{ecg_id}:field", f))
    field = order[0]
    value = float(values[field])
    tolerance = float(meas["tolerance"]["interval_ms"])
    label = FIELD_LABELS[field]
    task = {
        "task_id": f"case-{ecg_id}-measurement-{field.replace('_ms','')}",
        "type": "numeric",
        "prompt": FIELD_PROMPTS[field],
        "weight": weight,
        "answer": {"value": value, "unit": "ms", "tolerance": tolerance, "tolerance_type": "absolute"},
        "scoring": {"mode": "numeric_within_tolerance", "max_score": weight},
        "criteria_ids": FIELD_CRITERIA[field],
        "claim_ids": list(dict.fromkeys(FIELD_CLAIMS[field] + texts.numeric_claims(field))),
        "reference": {
            "annotation_file": f"medical/annotations/{ecg_id}.json",
            "method": meas["method"],
            "lead": rec["lead"],
            "beat_index": rec["beat_index"],
            "samples": rec.get("samples"),
            "times_ms": rec.get("times_ms"),
            "tolerance_justification": meas["tolerance"]["justification"],
            "field": field,
        },
        "explanation": texts.numeric(
            field,
            label,
            value,
            tolerance,
            f"отведение {rec['lead'].upper()}, комплекс на {ru_number(rec['times_ms']['r_peak'] / 1000.0, 1)} с записи",
            "ручная разметка кардиолога",
        ),
    }
    return task


def _focus_for(record: dict[str, Any], meas: dict[str, Any], ann: dict[str, Any]) -> dict[str, Any] | None:
    rec = meas.get("recommended")
    if rec:
        if record["dataset_id"] == "mit-bih-arrhythmia":
            mid = (rec["start_sample"] + rec["end_sample"]) / 2.0 / record["sampling_frequency_hz"] * 1000.0
            return {"time_ms": round(mid, 3), "lead": rec["lead"], "reason": "reference RR annotation"}
        times = rec.get("times_ms", {})
        t = times.get("r_peak")
        if t is not None:
            return {"time_ms": round(float(t), 3), "lead": rec["lead"], "reason": "reference annotation beat"}
    if record["dataset_id"] == "vfdb":
        for seg in ann.get("rhythm_annotations", []):
            if seg["rhythm_label"] in {"VF", "VT"}:
                return {"time_ms": round((seg["start_ms"] + seg["end_ms"]) / 2.0, 3), "lead": record["leads"][0], "reason": f"annotated {seg['rhythm_label']} segment"}
    return None


def main() -> int:
    ensure_dirs()
    CASES_SRC.parent.mkdir(parents=True, exist_ok=True)
    PUB_CASES.mkdir(parents=True, exist_ok=True)
    tax_doc = read_json(TAXONOMY)
    all_items = tax_doc["items"]
    tax = {x["id"]: x for x in all_items}
    cards = {c["taxonomy_id"]: c for c in read_json(CARDS)["cards"]}
    card_claims = {tid: c["claim_ids"] for tid, c in cards.items()}
    criteria = read_json(CRITERIA)["criteria"]
    criteria_by_topic: dict[str, list[str]] = defaultdict(list)
    for c in criteria:
        for tid in c["taxonomy_ids"]:
            criteria_by_topic[tid].append(c["criterion_id"])
    claims = {c["claim_id"]: c for c in read_json(CLAIMS)["claims"]}
    planner = OptionPlanner(all_items, read_json(CANONICAL_GROUPS))
    exceptions = read_json(EXCEPTIONS)["exceptions"]
    metadata_terms = read_json(METADATA_TERMS)
    beat_names = {b["original"]: b["text_ru"] for b in metadata_terms["beat_annotation_symbols"]}
    texts = ExplanationBuilder({t: x["name_ru"] for t, x in tax.items()}, cards, beat_names)
    limitation_ru = {x["original"]: x["text_ru"] for x in read_json(CASE_LIMITATIONS_RU)["limitations"]}

    def translate_limitation(text: str) -> str:
        if text not in limitation_ru:
            raise RuntimeError(f"limitation {text!r} is not translated in medical/mappings/case_limitations_ru.json")
        return limitation_ru[text]
    comment_translations = read_json(SOURCE_COMMENTS)["comments"]
    record_paths = sorted(RECORDS_DIR.glob("*.json"))
    numbers_doc = read_json(CASE_NUMBERS)
    numbers = assign_case_numbers([f"case-{p.stem}" for p in record_paths], numbers_doc)
    if numbers != numbers_doc["numbers"]:
        write_json(CASE_NUMBERS, {**numbers_doc, "numbers": numbers})
    known_cases = {f"case-{p.stem}" for p in record_paths}
    for e in exceptions:
        if e["case_id"] not in known_cases:
            raise RuntimeError(f"answer_key_exceptions.json references unknown case {e['case_id']}")

    cases = []
    protocol_inputs: dict[str, tuple[dict[str, Any], dict[str, Any], dict[str, Any]]] = {}
    index_entries = []
    for record_path in record_paths:
        record = read_json(record_path)
        ecg_id = record["ecg_id"]
        ann = read_json(ANN_DIR / f"{ecg_id}.json") if (ANN_DIR / f"{ecg_id}.json").exists() else {"events": [], "beats": [], "rhythm_annotations": []}
        meas = read_json(MEAS_DIR / f"{ecg_id}.json") if (MEAS_DIR / f"{ecg_id}.json").exists() else {"available": False, "recommended": None}
        nds = record.get("normalized_diagnoses", [])
        sections = sorted({tax[nd["taxonomy_id"]]["section"] for nd in nds})
        ds_id = record["dataset_id"]
        tasks: list[dict[str, Any]] = []
        if ds_id == "mit-bih-arrhythmia":
            non_annotation_ids = set(planner.answer_topics([nd["taxonomy_id"] for nd in nds])) - {"DX-056"}
            if non_annotation_ids:
                tasks.append(_make_annotation_task(record, 40, beat_names, texts))
                num = _make_numeric_task(record, meas, 20, texts)
                if num:
                    tasks.append(num)
                diagnosis = _make_diagnosis_task(record, meas, planner, texts, card_claims, criteria_by_topic, 40)
                if diagnosis is None:
                    raise RuntimeError(f"No diagnostic answer topics for {ecg_id}")
                tasks.append(diagnosis)
            else:
                tasks.append(_make_annotation_task(record, 60, beat_names, texts))
                num = _make_numeric_task(record, meas, 40, texts)
                if num:
                    tasks.append(num)
        elif planner.answer_topics([nd["taxonomy_id"] for nd in nds]):
            num = _make_numeric_task(record, meas, 40, texts)
            weight = 60 if num else 100
            diagnosis = _make_diagnosis_task(record, meas, planner, texts, card_claims, criteria_by_topic, weight)
            if diagnosis is None:
                raise RuntimeError(f"No diagnostic answer topics for {ecg_id}")
            tasks.append(diagnosis)
            if num:
                tasks.append(num)
        else:
            num = _make_numeric_task(record, meas, 100, texts)
            if num:
                tasks.append(num)
        if not tasks:
            raise RuntimeError(f"No tasks could be constructed for {ecg_id}")

        # Validate weights sum to 100 and every task has criteria/claims.
        if sum(t["weight"] for t in tasks) != 100:
            raise RuntimeError(f"Task weights do not sum to 100 for {ecg_id}")
        for t in tasks:
            if not t.get("criteria_ids"):
                raise RuntimeError(f"Task {t['task_id']} has no criteria")
            if not t.get("claim_ids"):
                raise RuntimeError(f"Task {t['task_id']} has no claims")
            if len(t["explanation"]) < MIN_EXPLANATION_CHARS:
                raise RuntimeError(f"Task {t['task_id']}: explanation is shorter than {MIN_EXPLANATION_CHARS} characters: {t['explanation']}")
            for cid in t["claim_ids"]:
                if cid not in claims:
                    raise RuntimeError(f"Task {t['task_id']} unknown claim {cid}")

        explanation_claim_ids = sorted({cid for t in tasks for cid in t["claim_ids"]})
        explanation_source_ids = sorted({claims[cid]["source_id"] for cid in explanation_claim_ids})
        criteria_ids = sorted({cid for t in tasks for cid in t["criteria_ids"]})
        metadata = record.get("metadata", {})
        case_id = f"case-{ecg_id}"
        number = numbers[case_id]
        review_status, review_note = review_state(case_id, exceptions)
        case = {
            "schema_version": "1.0.0",
            "case_id": case_id,
            "ecg_id": ecg_id,
            "title": f"ЭКГ № {number:03d}",
            "display_number": number,
            "dataset_id": ds_id,
            "dataset_version": record["dataset_version"],
            "difficulty": _difficulty(ds_id, planner.answer_topics([nd["taxonomy_id"] for nd in nds]), {t: x["section"] for t, x in tax.items()}),
            "sections": sections,
            "section_titles": sorted({tax[nd["taxonomy_id"]]["section_title"] for nd in nds}),
            "normalized_diagnoses": nds,
            "raw_labels": record["labels"],
            "unmapped_raw_labels": record.get("unmapped_raw_labels", []),
            "source_labels_note": "Метки показаны так, как они записаны в наборе данных. Темы тренажёра подобраны по этим меткам, врачебным заключением это не считается.",
            "patient_context": {
                "age": metadata.get("age"),
                "sex": metadata.get("sex"),
                "note": "Только данные исходной записи, анамнеза нет.",
                "patient_id": metadata.get("patient_id"),
            },
            "clinical_context": build_clinical_context(record, metadata_terms, comment_translations),
            "provenance": {
                "dataset_url": record["dataset_url"],
                "dataset_doi": record["dataset_doi"],
                "source_url": record["source_url"],
                "original_id": record["original_id"],
                "license": record["license"],
                "license_url": record["license_url"],
                "original_files_fingerprint_sha256": record["original_files_fingerprint_sha256"],
                "prepared_signal_sha256": record["prepared_signal"]["sha256"],
                "annotation_file": f"annotations/{ecg_id}.json",
                "annotation_source": ann.get("annotation_source"),
                "measurement_source": meas.get("source_annotation_file"),
                "verification_status": record["verification_status"],
                "expert_review_status": "not_expert_reviewed",
            },
            "ecg_summary": {
                "n_leads": record["n_leads"],
                "leads": record["leads"],
                "sampling_frequency_hz": record["sampling_frequency_hz"],
                "duration_seconds": record["duration_seconds"],
                "n_samples": record["n_samples"],
                "source_format": record["source_format"],
            },
            "focus": _focus_for(record, meas, ann),
            "tasks": tasks,
            "criteria_ids": criteria_ids,
            "claim_ids": explanation_claim_ids,
            "source_ids": explanation_source_ids,
            "max_score": TASKS_SCORE,  # raised below when the protocol has graded fields
            "passing_score": 70,
            "scoring_policy": "В заданиях с выбором балл пропорционален числу верно отмеченных вариантов за вычетом неверно отмеченных. За измерение даётся полный балл, если ответ укладывается в допуск, иначе 0. Баллы за задания складываются, максимум 100. В пошаговом режиме каждое оцениваемое поле протокола добавляет до 10 баллов. Для зачёта нужно 70 % возможных баллов.",
            "verification_status": "source_verified",
            "expert_review_status": review_status,
            "disclaimer": "Образовательный тренажёр, для клинической диагностики не подходит.",
            "limitations": sorted(
                set(
                    [
                        "Анамнеза нет: показаны только данные исходной записи.",
                        "Независимый врач метки набора данных для этого проекта не проверял.",
                    ]
                    + [
                        f"Тема {nd['taxonomy_id']} ({nd['name_ru']}) основана на исходной метке набора данных «{nd['source_label']}»; её карточка в справочнике ещё не готова."
                        for nd in nds
                        if cards.get(nd["taxonomy_id"], {}).get("verification_status") == "draft"
                    ]
                    + ([translate_limitation(meas["reason"])] if not meas.get("available") and meas.get("reason") else [])
                    + [f"Разметка: {translate_limitation(a)}" for a in ann.get("limits", [])]
                )
            ),
        }
        if review_note is not None:
            case["review_note"] = review_note
        # Basic integrity: answers must match the answer topics of the normalized diagnoses.
        answer_topics = set(planner.answer_topics([nd["taxonomy_id"] for nd in nds]))
        for t in tasks:
            if t["type"] == "multi_select" and t["task_id"].endswith("-diagnosis"):
                if set(t["correct_ids"]) != answer_topics:
                    raise RuntimeError(f"Diagnosis answer mismatch in {ecg_id}")
            if t["type"] == "grouped_select":
                flat = {cid for g in t["groups"] for cid in g["correct_ids"]} - {planner.null_option["id"]}
                if flat != answer_topics:
                    raise RuntimeError(f"Grouped answer mismatch in {ecg_id}")
        cases.append(case)
        protocol_inputs[case_id] = (record, ann, meas)
        index_entries.append(
            {
                "case_id": case["case_id"],
                "ecg_id": ecg_id,
                "title": case["title"],
                "display_number": case["display_number"],
                "dataset_id": ds_id,
                "dataset_version": record["dataset_version"],
                "difficulty": case["difficulty"],
                "sections": sections,
                "section_titles": case["section_titles"],
                "has_measurements": bool(meas.get("available")),
                "has_annotations": bool(ann.get("available")),
                "task_types": sorted({t["type"] for t in tasks}),
                "n_tasks": len(tasks),
                "focus": case["focus"],
                **{key: case["ecg_summary"][key] for key in ("n_leads", "duration_seconds", "sampling_frequency_hz")},
                "normalized_taxonomy_ids": sorted({nd["taxonomy_id"] for nd in nds}),
                "case_path": f"cases/{case['case_id']}.json",
            }
        )
        print(f"case {case['case_id']}: tasks={[(t['type'], t['weight']) for t in tasks]}, difficulty={case['difficulty']}")

    # Automated consistency check of the answer keys (not expert review): a correct answer that two
    # independent measurers clearly contradict makes the case disputed; the key itself is never changed.
    root = MEDICAL.parent
    crosscheck = crosscheck_cases(cases, root)
    flagged = contradicted_case_ids(crosscheck)
    topic_names = {tid: x["name_ru"] for tid, x in tax.items()}
    # Topics in doubt give no protocol reference: contradicted by measurements or pending in the expert queue.
    doubtful: dict[str, set[str]] = defaultdict(set)
    for x in crosscheck["results"]:
        if x["status"] == "contradicted":
            doubtful[x["case_id"]].add(x["taxonomy_id"])
    for e in exceptions:
        if str(e.get("reviewer", "")).startswith("pending") and e["detail_contains"] in tax:
            doubtful[e["case_id"]].add(e["detail_contains"])
    protocols = load_builder()
    entry_by_id = {entry["case_id"]: entry for entry in index_entries}
    for case in cases:
        if case["case_id"] in flagged:
            sentences = review_note_sentences(crosscheck, case["case_id"], topic_names)
            note = case.get("review_note") or "Требует проверки экспертом."
            case["expert_review_status"] = "disputed"
            case["review_note"] = " ".join([note, *sentences])
        if case["expert_review_status"] == "disputed":
            for t in case["tasks"]:
                if t["type"] != "numeric":
                    t["explanation"] += " Часть ответов этого случая спорна и ждёт проверки экспертом."
        record, ann, meas = protocol_inputs[case["case_id"]]
        case["protocol"] = protocols.build(record, ann, meas, case, doubtful[case["case_id"]])
        case["max_score"] = max_score(case["protocol"])
        entry_by_id[case["case_id"]]["expert_review_status"] = case["expert_review_status"]
        statements = protocols.machine_statements(record)
        if statements:
            case["machine_statements"] = statements
        write_json(PUB_CASES / f"{case['case_id']}.json", case)
    prune_stale(PUB_CASES, "case-*.json", {case["case_id"] for case in cases})
    write_reports(crosscheck, root)

    write_json(
        CASES_SRC,
        {
            "schema_version": "1.0.0",
            "note": "Generated by scripts/medical/build_clinical_cases.py. Cases use only real ECG records and source-derived answers.",
            "case_count": len(cases),
            "cases": cases,
        },
    )
    write_json(
        PUBLIC_DATA / "cases" / "index.json",
        {
            "schema_version": "1.0.0",
            "case_count": len(index_entries),
            "cases": sorted(index_entries, key=lambda x: x["case_id"]),
        },
    )
    print(f"Wrote {len(cases)} cases")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
