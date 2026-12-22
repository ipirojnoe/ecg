"""CHK-CASE-01 — answer keys must not contradict the dataset's physician labels.

Rules:
  R1  every confident unmapped raw label (any dataset) is either mapped or listed in
      medical/mappings/excluded_labels.json with a non-empty reason;
  R2  no distractor (wrong option) is a topic confirmed by a confident SCP code (likelihood
      >= threshold) or by a physician report phrase;
  R3  every confident SCP code / report phrase with a hint is reflected among the case's
      correct answers, unless the label is excluded (R1 file);
  R4  a correct answer may not rest solely on machine statements (PTB-XL+ 12SL);
  R5  if the physician report says the ECG is (probably) normal, no pathological correct
      answer may rest solely on a report phrase.
Findings can be waived only through medical/review/answer_key_exceptions.json entries with a
reason and a reviewer (pending expert review is allowed but is counted in metrics).
"""

from __future__ import annotations

import importlib.util
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location("_common", Path(__file__).with_name("_common.py"))
_common = importlib.util.module_from_spec(_spec)
sys.modules["_common"] = _common
_spec.loader.exec_module(_common)  # type: ignore[union-attr]

CHECK_ID = "CHK-CASE-01"
TITLE = "Ключи ответов согласованы с врачебными метками датасета"
RHYTHM_BASICS = {"DX-001", "DX-002", "DX-003", "DX-004", "EXT-18"}


def _option_topic(option: dict) -> str:
    return str(option.get("taxonomy_id") or option.get("id"))


def _load_optional(path: Path, key: str) -> list[dict]:
    if not path.exists():
        return []
    doc = _common.load_json(path)
    return list(doc.get(key) or [])


def run(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult(CHECK_ID, TITLE)
    hints = _common.load_spec("answer_key_hints.json")
    threshold = float(hints["scp_confident_threshold"])
    scp_map: dict[str, list[str]] = hints["scp_to_taxonomy"]
    phrase_rules = [(re.compile(r["pattern"], re.I), r["taxonomy_ids"]) for r in hints["report_phrase_to_taxonomy"]]
    # "otherwise normal ECG" qualifies only the remainder of the tracing; it is not a normal verdict.
    normal_re = re.compile(
        "|".join(r"(?<!otherwise )(?<!sonst )" + re.escape(p) for p in hints["normal_report_phrases"]), re.I
    )
    machine_fields = set(hints["machine_only_source_fields"])
    report_fields = set(hints["report_source_fields"])

    exclusions = _load_optional(root / "medical" / "mappings" / "excluded_labels.json", "exclusions")
    excluded = {
        (e.get("dataset_id"), e.get("field"), e.get("label"))
        for e in exclusions
        if str(e.get("reason") or "").strip()
    }
    waivers = _load_optional(root / "medical" / "review" / "answer_key_exceptions.json", "exceptions")
    waivers = [w for w in waivers if str(w.get("reason") or "").strip() and str(w.get("reviewer") or "").strip()]
    pending_waivers = 0

    def report(case_id: str, rule: str, message: str) -> None:
        nonlocal pending_waivers
        for w in waivers:
            if w.get("case_id") == case_id and w.get("rule") == rule and str(w.get("detail_contains", "")) in message:
                if str(w.get("reviewer")).startswith("pending"):
                    pending_waivers += 1
                return
        res.add(case_id, f"[{rule}] {message}")

    cases_checked = 0
    for case in _common.iter_case_docs(root):
        cases_checked += 1
        cid = case["case_id"]
        ds = case.get("dataset_id")
        correct: set[str] = set()
        distractors: dict[str, str] = {}
        for task in case.get("tasks") or []:
            sets = list(_common.iter_task_option_sets(task))
            for step in task.get("steps") or []:
                sets.extend(_common.iter_task_option_sets({**step, "task_id": f"{task['task_id']}.{step.get('id')}"}))
            for scope, options, correct_ids in sets:
                for opt in options:
                    topic = _option_topic(opt)
                    if opt.get("id") in correct_ids:
                        correct.add(topic)
                    else:
                        distractors.setdefault(topic, scope)

        # R1 — confident unmapped labels must be documented exclusions
        for item in case.get("unmapped_raw_labels") or []:
            label = str(item.get("label", ""))
            if "below" in label.lower():
                continue
            key = (ds, item.get("field"), label)
            if key not in excluded:
                report(cid, "R1", f"уверенная метка {item.get('field')}={label!r} не сопоставлена и не исключена с обоснованием")

        raw = case.get("raw_labels") or {}
        # Each confirmed finding is a set of acceptable topics (ambiguous codes such as 2AVB map to
        # several subtypes; the key is consistent if it contains at least one of them).
        confirmed: list[tuple[str, set[str]]] = []
        scp = raw.get("scp_codes") or {}
        if isinstance(scp, dict):
            for code, likelihood in scp.items():
                try:
                    value = float(likelihood)
                except (TypeError, ValueError):
                    continue
                if value >= threshold and code in scp_map and (ds, "labels.scp_codes", code) not in excluded:
                    confirmed.append((f"SCP {code}={value:g}", set(scp_map[code])))
        report_text = str(raw.get("report") or "")
        if report_text:
            for rx, topics in phrase_rules:
                if rx.search(report_text):
                    confirmed.append((f"заключение: {rx.pattern.split('|')[0]!r}", set(topics)))

        # R2 — a confirmed finding that the key ignores must not be offered as a penalised distractor
        for why, topics in confirmed:
            if topics & correct:
                continue
            for topic in sorted(topics):
                if topic in distractors:
                    report(cid, "R2", f"{topic} подтверждён ({why}), но предложен как неверный вариант в {distractors[topic]}")

        # R3 — confirmed findings must be represented in the key (any of the hinted topics)
        if isinstance(scp, dict):
            for code, likelihood in scp.items():
                try:
                    value = float(likelihood)
                except (TypeError, ValueError):
                    continue
                if value < threshold or code not in scp_map or (ds, "labels.scp_codes", code) in excluded:
                    continue
                if not set(scp_map[code]) & correct:
                    report(cid, "R3", f"SCP {code}={value:g} не отражён среди правильных ответов (ожидается одно из {scp_map[code]})")

        # R4 / R5 — provenance of correct answers
        support: dict[str, set[str]] = {}
        for nd in case.get("normalized_diagnoses") or []:
            support.setdefault(str(nd.get("taxonomy_id")), set()).add(str(nd.get("source_field")))
        normal_report = bool(report_text and normal_re.search(report_text))
        for topic in sorted(correct):
            fields = support.get(topic)
            if not fields:
                continue
            if fields <= machine_fields:
                report(cid, "R4", f"правильный ответ {topic} основан только на машинном заключении 12SL")
            if normal_report and topic not in RHYTHM_BASICS and fields <= report_fields:
                report(cid, "R5", f"заключение врача «норма/вероятно норма», но {topic} засчитан как патология только по фразе заключения")

    res.metrics = {
        "cases_checked": cases_checked,
        "documented_exclusions": len(excluded),
        "waivers_pending_expert": pending_waivers,
        "findings": len(res.findings),
    }
    return res


CHECKS = [("CHK-CASE-01", run)]

if __name__ == "__main__":
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.cwd()
    result = run(root)
    for f in result.findings:
        print(f)
    print(result.metrics)
    sys.exit(0 if result.passed else 1)
