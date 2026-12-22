"""Shared helpers for acceptance checks (stdlib only).

Every check module exposes ``run(root: Path) -> CheckResult``.  A check never mutates the
repository.  Checks are deterministic: same repository state -> same findings.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable, Iterator

ACCEPTANCE_DIR = Path(__file__).resolve().parent.parent
SPEC_DIR = ACCEPTANCE_DIR / "spec"
BASELINE_DIR = ACCEPTANCE_DIR / "baseline"


@dataclass
class Finding:
    where: str
    message: str

    def __str__(self) -> str:  # pragma: no cover - formatting only
        return f"{self.where}: {self.message}"


@dataclass
class CheckResult:
    check_id: str
    title: str
    findings: list[Finding] = field(default_factory=list)
    metrics: dict[str, Any] = field(default_factory=dict)
    error: str | None = None

    @property
    def passed(self) -> bool:
        return self.error is None and not self.findings

    def add(self, where: str, message: str) -> None:
        self.findings.append(Finding(where, message))


def load_json(path: Path) -> Any:
    with path.open(encoding="utf-8") as fh:
        return json.load(fh)


def load_spec(name: str) -> Any:
    return load_json(SPEC_DIR / name)


def public_data(root: Path) -> Path:
    return root / "public" / "data"


def iter_case_docs(root: Path) -> Iterator[dict[str, Any]]:
    index = load_json(public_data(root) / "cases" / "index.json")
    for entry in index["cases"]:
        path = public_data(root) / "cases" / f"{entry['case_id']}.json"
        yield load_json(path)


def load_cards(root: Path) -> list[dict[str, Any]]:
    return load_json(public_data(root) / "medical" / "cards.json")["cards"]


def load_taxonomy(root: Path) -> list[dict[str, Any]]:
    return load_json(public_data(root) / "medical" / "taxonomy.json")["items"]


def load_claims(root: Path) -> list[dict[str, Any]]:
    return load_json(public_data(root) / "medical" / "claims.json")["claims"]


def load_sources(root: Path) -> list[dict[str, Any]]:
    return load_json(public_data(root) / "medical" / "sources.json")["sources"]


def load_criteria(root: Path) -> list[dict[str, Any]]:
    return load_json(public_data(root) / "medical" / "criteria.json")["criteria"]


def load_curriculum(root: Path) -> dict[str, Any]:
    return load_json(public_data(root) / "lessons" / "curriculum.json")


def load_ecg_index(root: Path) -> list[dict[str, Any]]:
    return load_json(public_data(root) / "ecg" / "index.json")["records"]


def text_of(block: Any) -> str:
    """Return the student-visible text of a TextBlock-like value."""
    if block is None:
        return ""
    if isinstance(block, str):
        return block
    if isinstance(block, dict):
        return str(block.get("text") or "")
    return ""


def iter_task_option_sets(task: dict[str, Any]) -> Iterator[tuple[str, list[dict[str, Any]], list[str]]]:
    """Yield (scope, options, correct_ids) for every option set in a task (flat or grouped)."""
    if task.get("options"):
        yield task["task_id"], task["options"], list(task.get("correct_ids") or [])
    for group in task.get("groups") or []:
        yield f"{task['task_id']}/{group['id']}", group.get("options") or [], list(group.get("correct_ids") or [])


def student_visible_case_texts(case: dict[str, Any]) -> Iterator[tuple[str, str]]:
    """(location, text) pairs for every case field a student can read in the UI.

    Source quotes (claims) are intentionally excluded: they are verbatim citations.
    New fields introduced by the implementation plan (clinical_context, option rationales,
    protocol steps) are included when present so the checks keep working after the redesign.
    """
    cid = case["case_id"]
    yield f"{cid}.title", case.get("title", "")
    yield f"{cid}.scoring_policy", case.get("scoring_policy", "")
    yield f"{cid}.disclaimer", case.get("disclaimer", "")
    yield f"{cid}.source_labels_note", case.get("source_labels_note", "")
    yield f"{cid}.patient_context.note", (case.get("patient_context") or {}).get("note", "") or ""
    for i, lim in enumerate(case.get("limitations") or []):
        yield f"{cid}.limitations[{i}]", lim
    for nd in case.get("normalized_diagnoses") or []:
        yield f"{cid}.normalized_diagnoses.{nd.get('taxonomy_id')}.name_ru", nd.get("name_ru", "")
    ctx = case.get("clinical_context") or {}
    for key, value in ctx.items():
        if isinstance(value, str):
            yield f"{cid}.clinical_context.{key}", value
        elif isinstance(value, list):
            for j, item in enumerate(value):
                if isinstance(item, str):
                    yield f"{cid}.clinical_context.{key}[{j}]", item
                elif isinstance(item, dict):
                    for k2, v2 in item.items():
                        if isinstance(v2, str) and k2 in {"text", "label", "value_display", "note"}:
                            yield f"{cid}.clinical_context.{key}[{j}].{k2}", v2
    for task in case.get("tasks") or []:
        tid = task["task_id"]
        yield f"{tid}.prompt", task.get("prompt", "")
        yield f"{tid}.explanation", task.get("explanation", "")
        for scope, options, _ in iter_task_option_sets(task):
            for opt in options:
                yield f"{scope}.option[{opt.get('id')}].label", opt.get("label", "")
                if opt.get("rationale"):
                    yield f"{scope}.option[{opt.get('id')}].rationale", text_of(opt.get("rationale"))
        for group in task.get("groups") or []:
            yield f"{tid}/{group['id']}.label", group.get("label", "")
            yield f"{tid}/{group['id']}.prompt", group.get("prompt", "")
        for step in task.get("steps") or []:
            yield f"{tid}.step[{step.get('id')}].prompt", step.get("prompt", "")
            yield f"{tid}.step[{step.get('id')}].explanation", step.get("explanation", "")


CARD_TEXT_LIST_FIELDS = (
    "mandatory_features",
    "additional_features",
    "recognition_algorithm",
    "differential_diagnosis",
    "common_mistakes",
    "criteria_limitations",
)


def student_visible_card_texts(card: dict[str, Any]) -> Iterator[tuple[str, str]]:
    tid = card["taxonomy_id"]
    yield f"{tid}.name_ru", card.get("name_ru", "")
    for i, syn in enumerate(card.get("synonyms") or []):
        yield f"{tid}.synonyms[{i}]", syn
    for name in ("definition", "mechanism", "clinical_significance"):
        yield f"{tid}.{name}", text_of(card.get(name))
    for name in CARD_TEXT_LIST_FIELDS:
        for i, block in enumerate(card.get(name) or []):
            yield f"{tid}.{name}[{i}]", text_of(block)
    for i, lim in enumerate(card.get("evidence_limitations") or []):
        yield f"{tid}.evidence_limitations[{i}]", lim if isinstance(lim, str) else text_of(lim)
    if card.get("status_note"):
        yield f"{tid}.status_note", card["status_note"]


def student_visible_curriculum_texts(curriculum: dict[str, Any]) -> Iterator[tuple[str, str]]:
    for level in curriculum.get("levels") or []:
        yield f"level{level.get('level')}.title", level.get("title", "")
        yield f"level{level.get('level')}.description", level.get("description", "")
    for module in curriculum.get("modules") or []:
        mid = module["module_id"]
        yield f"{mid}.title", module.get("title", "")
        yield f"{mid}.summary", module.get("summary", "")
        for si, section in enumerate(module.get("theory") or []):
            yield f"{mid}.theory[{si}].heading", section.get("heading", "")
            for pi, par in enumerate(section.get("paragraphs") or []):
                yield f"{mid}.theory[{si}].p[{pi}]", text_of(par)
        for ei, example in enumerate(module.get("examples") or []):
            yield f"{mid}.examples[{ei}].caption", example.get("caption", "")
        for question in module.get("quiz") or []:
            qid = question["question_id"]
            yield f"{qid}.prompt", question.get("prompt", "")
            yield f"{qid}.explanation", question.get("explanation", "")
            for opt in question.get("options") or []:
                yield f"{qid}.option[{opt.get('id')}]", opt.get("text", "")
        yield f"{mid}.error_review", text_of(module.get("error_review"))


def all_student_texts(root: Path) -> Iterator[tuple[str, str]]:
    for case in iter_case_docs(root):
        yield from student_visible_case_texts(case)
    for card in load_cards(root):
        yield from student_visible_card_texts(card)
    yield from student_visible_curriculum_texts(load_curriculum(root))
    for item in load_taxonomy(root):
        yield f"taxonomy.{item['id']}.name_ru", item.get("name_ru", "")
        yield f"taxonomy.{item['id']}.section_title", item.get("section_title", "")
    for crit in load_criteria(root):
        yield f"criteria.{crit['criterion_id']}.name_ru", crit.get("name_ru", "")
        if crit.get("notes"):
            yield f"criteria.{crit['criterion_id']}.notes", crit.get("notes", "")


def strip_parenthesized(text: str) -> str:
    """Remove (...) segments; a Latin term in parentheses after a Russian one is allowed."""
    previous = None
    while previous != text:
        previous = text
        text = re.sub(r"\([^()]*\)", " ", text)
    return text


def first_n(items: Iterable[Any], n: int) -> list[Any]:
    out = []
    for item in items:
        if len(out) >= n:
            break
        out.append(item)
    return out
