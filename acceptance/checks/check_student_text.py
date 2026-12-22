"""CHK-TEXT-01/02/03 — student-visible text quality in published data (public/data).

CHK-TEXT-01  no internal identifiers / file paths / technical jargon in student text
CHK-TEXT-02  no forbidden (calqued, misspelled) Russian terminology
CHK-TEXT-03  no untranslated English runs (>= 3 consecutive Latin words outside the whitelist)

Source quotes (claims) are excluded: they are verbatim citations shown as such.
The UI layer is checked separately by the Playwright DOM scan (tests ACC-E2E-TEXT).
"""

from __future__ import annotations

import importlib.util
import re
import sys
from pathlib import Path
from typing import Callable

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location("_common", Path(__file__).with_name("_common.py"))
_common = importlib.util.module_from_spec(_spec)
sys.modules["_common"] = _common
_spec.loader.exec_module(_common)  # type: ignore[union-attr]

MAX_FINDINGS_PER_RULE = 400
LATIN_WORD = re.compile(r"[A-Za-z][A-Za-z'+-]*[A-Za-z+]|[A-Za-z]")
TOKEN = re.compile(r"[A-Za-zА-Яа-яЁё0-9'+-]+")


def _compile(pattern: dict) -> re.Pattern[str]:
    flags = 0 if pattern.get("case_sensitive") else re.IGNORECASE
    return re.compile(pattern["pattern"], flags)


def _texts(root: Path):
    for where, text in _common.all_student_texts(root):
        if text:
            yield where, str(text)


def check_internal_ids(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-TEXT-01", "Нет служебных ID, путей и технического жаргона в учебных текстах")
    spec = _common.load_spec("terminology.json")
    rules = [(p["id"], _compile(p)) for p in spec["internal_identifier_patterns"]]
    counts: dict[str, int] = {}
    for where, text in _texts(root):
        for rule_id, rx in rules:
            m = rx.search(text)
            if m:
                counts[rule_id] = counts.get(rule_id, 0) + 1
                if counts[rule_id] <= MAX_FINDINGS_PER_RULE:
                    res.add(where, f"[{rule_id}] «{m.group(0)}»")
    res.metrics = {"by_rule": counts, "total": sum(counts.values())}
    return res


def check_terminology(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-TEXT-02", "Нет запрещённых калек и опечаток в медицинской терминологии")
    spec = _common.load_spec("terminology.json")
    rules = [(p, _compile(p)) for p in spec["forbidden_terms"]]
    counts: dict[str, int] = {}
    for where, text in _texts(root):
        for rule, rx in rules:
            candidate = _common.strip_parenthesized(text) if rule.get("strip_parenthesized") else text
            m = rx.search(candidate)
            if m:
                counts[rule["id"]] = counts.get(rule["id"], 0) + 1
                if counts[rule["id"]] <= MAX_FINDINGS_PER_RULE:
                    res.add(where, f"[{rule['id']}] «{m.group(0)}» → {rule['preferred']}")
    expert = []
    for term in spec.get("expert_review_terms", []):
        rx = re.compile(term["pattern"], re.IGNORECASE)
        hits = sum(1 for _, text in _texts(root) if rx.search(text))
        expert.append({"pattern": term["pattern"], "occurrences": hits})
    res.metrics = {"by_rule": counts, "total": sum(counts.values()), "expert_review_terms": expert}
    return res


def english_runs(text: str, whitelist: set[str], min_run: int) -> list[str]:
    text = _common.strip_parenthesized(text)
    runs: list[str] = []
    current: list[str] = []
    for tok in TOKEN.findall(text):
        is_latin = bool(LATIN_WORD.fullmatch(tok)) and not re.search(r"[А-Яа-яЁё]", tok)
        if is_latin and tok not in whitelist and len(tok) > 1:
            current.append(tok)
            continue
        if len(current) >= min_run:
            runs.append(" ".join(current))
        current = []
    if len(current) >= min_run:
        runs.append(" ".join(current))
    return runs


def check_english(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-TEXT-03", "Нет непереведённых английских фрагментов в учебных текстах")
    spec = _common.load_spec("terminology.json")["english_run"]
    whitelist = set(spec["whitelist"])
    total = 0
    for where, text in _texts(root):
        for run in english_runs(text, whitelist, int(spec["min_run"])):
            total += 1
            if total <= MAX_FINDINGS_PER_RULE:
                res.add(where, f"«{run[:120]}»")
    res.metrics = {"total": total}
    return res


CHECKS: list[tuple[str, Callable[[Path], "_common.CheckResult"]]] = [
    ("CHK-TEXT-01", check_internal_ids),
    ("CHK-TEXT-02", check_terminology),
    ("CHK-TEXT-03", check_english),
]

if __name__ == "__main__":
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.cwd()
    ok = True
    for _, fn in CHECKS:
        r = fn(root)
        ok = ok and r.passed
        print(f"== {r.check_id} {'PASS' if r.passed else 'FAIL'} {r.metrics}")
        for f in r.findings[:15]:
            print("  ", f)
    sys.exit(0 if ok else 1)
