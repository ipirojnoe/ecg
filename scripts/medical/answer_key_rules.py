"""Fail-closed answer-key rules R1-R5 for the build (task T1.2, plan section 7.4).

The same rules are checked independently by acceptance/checks/check_answer_keys.py (CHK-CASE-01)
with its own hint table. Here they are evaluated with the pipeline's mapping rules:

R1  every confident unmapped raw label is listed in medical/mappings/excluded_labels.json;
R2  no wrong option is a topic suggested by any label of the record (12SL, hedged report wording,
    unresolved or excluded labels, unknown infarction stage) or a methodological topic;
R3  every confident PTB-XL SCP code with a mapping rule is represented among the correct answers;
R4  no correct answer rests only on an automatic device statement (PTB-XL+ 12SL);
R5  a report whose verdict is (probably) normal does not support a pathological answer on its own.

A finding is waived only by medical/review/answer_key_exceptions.json (case_id, rule,
detail_contains, reason, reviewer). A pending reviewer makes the case "disputed".
AMBIGUOUS markers (hedged physician wording) must name a taxonomy id that is a correct answer.
"""
from __future__ import annotations

import re
from typing import Any, Iterator

NULL_OPTION_ID = "NONE"


def option_sets(task: dict[str, Any]) -> Iterator[tuple[str, list[dict[str, Any]], list[str]]]:
    if task.get("options"):
        yield task["task_id"], task["options"], list(task.get("correct_ids") or [])
    for group in task.get("groups") or []:
        yield f"{task['task_id']}/{group['id']}", group.get("options") or [], list(group.get("correct_ids") or [])


def _topic(option: dict[str, Any]) -> str:
    return str(option.get("taxonomy_id") or option["id"])


def diagnostic_tasks(case: dict[str, Any]) -> list[dict[str, Any]]:
    return [t for t in case.get("tasks") or [] if str(t.get("task_id", "")).endswith("-diagnosis")]


def correct_and_wrong(case: dict[str, Any]) -> tuple[set[str], dict[str, str]]:
    correct: set[str] = set()
    wrong: dict[str, str] = {}
    for task in diagnostic_tasks(case):
        for scope, options, correct_ids in option_sets(task):
            for opt in options:
                if opt["id"] == NULL_OPTION_ID:
                    continue
                if opt["id"] in correct_ids:
                    correct.add(_topic(opt))
                else:
                    wrong.setdefault(_topic(opt), scope)
    return correct, wrong


def normal_verdict(report: str, policy: dict[str, Any]) -> bool:
    return bool(report) and any(re.search(p, report, flags=re.IGNORECASE | re.DOTALL) for p in policy["normal_report_patterns"])


def answer_key_findings(
    case: dict[str, Any],
    record: dict[str, Any],
    rules_doc: dict[str, Any],
    exclusions: list[dict[str, Any]],
    non_answer_topics: set[str],
    not_wrong_topics: set[str] | None = None,
) -> list[tuple[str, str]]:
    """Return (rule, message) findings for one case; empty list = consistent answer key."""
    policy = rules_doc["policy_parameters"]
    rules = rules_doc["rules"]
    ds = record["dataset_id"]
    excluded = {(e["dataset_id"], e["field"], e["label"]) for e in exclusions if str(e.get("reason") or "").strip()}
    findings: list[tuple[str, str]] = []
    correct, wrong = correct_and_wrong(case)

    for item in record.get("unmapped_raw_labels") or []:
        label = str(item.get("label", ""))
        if "below" in label.lower():
            continue
        if (ds, item.get("field"), label) not in excluded:
            findings.append(("R1", f"confident label {item.get('field')}={label} is neither mapped nor excluded with a reason"))

    suggested = {s["taxonomy_id"] for s in record.get("label_suggested_taxonomy_ids") or []}
    blocked = suggested | set(not_wrong_topics or set())
    for topic, scope in sorted(wrong.items()):
        if topic in blocked:
            findings.append(("R2", f"{topic} is suggested by a label of the record but offered as a wrong option in {scope}"))
    for task in case.get("tasks") or []:
        for scope, options, _ in option_sets(task):
            for opt in options:
                if _topic(opt) in non_answer_topics:
                    findings.append(("R2", f"methodological topic {_topic(opt)} offered as an answer option in {scope}"))

    if ds == "ptb-xl":
        confident = float(policy["ptbxl_confident_likelihood"])
        by_key = {(r["source_field"], r["source_value"]): r for r in rules if r["dataset_id"] == ds}
        stage = (record["labels"].get("infarction_stadium1") or "").strip()
        for code, value in sorted((record["labels"].get("scp_codes") or {}).items()):
            try:
                likelihood = float(value)
            except (TypeError, ValueError):
                continue
            if likelihood < confident or (ds, "labels.scp_codes", code) in excluded:
                continue
            mi_ids = {tid for r in rules if r["id"].startswith(f"ptb-mi-{code}-") for tid in r["taxonomy_ids"]}
            rule = by_key.get(("labels.scp_codes[100]", code))
            expected = mi_ids or set(rule["taxonomy_ids"] if rule else [])
            if expected and not expected & correct:
                findings.append(("R3", f"SCP {code}={likelihood:g} is not represented among correct answers (expected one of {sorted(expected)}; stage {stage or 'unknown'})"))

    machine = set(policy["machine_source_fields"])
    report_fields = set(policy["report_source_fields"])
    basics = set(policy["rhythm_basic_topics"])
    support: dict[str, set[str]] = {}
    for nd in record.get("normalized_diagnoses") or []:
        support.setdefault(nd["taxonomy_id"], set()).add(nd["source_field"])
    report = str((record.get("labels") or {}).get("report") or "")
    is_normal = normal_verdict(report, policy)
    for topic in sorted(correct):
        fields = support.get(topic)
        if not fields:
            findings.append(("R3", f"correct answer {topic} has no supporting normalized label"))
            continue
        if fields <= machine:
            findings.append(("R4", f"correct answer {topic} rests only on the automatic 12SL statement"))
        if is_normal and topic not in basics and fields <= report_fields:
            findings.append(("R5", f"report verdict is normal but {topic} rests only on a report phrase"))
    return findings


def unwaived(case_id: str, findings: list[tuple[str, str]], exceptions: list[dict[str, Any]]) -> list[str]:
    out = []
    for rule, message in findings:
        waived = any(
            e["case_id"] == case_id and e["rule"] == rule and str(e.get("detail_contains", "")) in message
            and str(e.get("reason") or "").strip() and str(e.get("reviewer") or "").strip()
            for e in exceptions
        )
        if not waived:
            out.append(f"[{rule}] {message}")
    return out


def expected_review_state(case_id: str, exceptions: list[dict[str, Any]], contradicted: set[str] | frozenset[str] = frozenset()) -> str:
    """Disputed when an answer-key exception is pending or the automated cross-check found a contradiction."""
    pending = any(e["case_id"] == case_id and str(e.get("reviewer", "")).startswith("pending") for e in exceptions)
    return "disputed" if pending or case_id in contradicted else "not_expert_reviewed"
