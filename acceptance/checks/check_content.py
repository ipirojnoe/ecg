"""CHK-CONT-01..03 and CHK-DATA-01..04 — content completeness, evidence base, data coverage.

CHK-CONT-01  knowledge cards of mandatory topics are complete (spec/content_targets.json 'cards')
CHK-CONT-02  evidence base: guideline-grade sources present, blog share capped, key topics cite guidelines
CHK-CONT-03  lessons: module count, quiz size, every paragraph cited, all case references resolve
CHK-DATA-01  PTB-XL published at >= 500 Hz
CHK-DATA-02  >= 3 real ECGs per mandatory topic (or documented exception)
CHK-DATA-03  key topics: >= 5 ECGs and a difficulty-1 "main finding" case
CHK-DATA-04  data budget (public/data size, single signal size)
"""

from __future__ import annotations

import importlib.util
import re
import sys
from pathlib import Path
from typing import Any, Callable

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location("_common", Path(__file__).with_name("_common.py"))
_common = importlib.util.module_from_spec(_spec)
sys.modules["_common"] = _common
_spec.loader.exec_module(_common)  # type: ignore[union-attr]

MIB = 1024 * 1024


def _targets() -> dict[str, Any]:
    return _common.load_spec("content_targets.json")


def _optional_list(root: Path, rel: str, key: str) -> list[dict[str, Any]]:
    path = root / rel
    if not path.exists():
        return []
    return list(_common.load_json(path).get(key) or [])


def _has_claims(block: Any) -> bool:
    return isinstance(block, dict) and len(block.get("claim_ids") or []) > 0


def check_cards(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-CONT-01", "Карточки обязательных тем заполнены и подкреплены источниками")
    t = _targets()["cards"]
    key = set(_targets()["key_topics"]["ids"])
    gaps = {g["taxonomy_id"] for g in _optional_list(root, t["gaps_file"], "gaps") if str(g.get("reason") or "").strip()}
    mandatory = [c for c in _common.load_cards(root) if c.get("kind") == "mandatory"]
    complete = 0
    for card in mandatory:
        tid = card["taxonomy_id"]
        problems = []
        definition = card.get("definition") or {}
        if len(_common.text_of(definition)) < t["definition_min_chars"]:
            problems.append(f"определение < {t['definition_min_chars']} символов")
        for field, minimum in (
            ("mandatory_features", t["mandatory_features_min"]),
            ("differential_diagnosis", t["differential_diagnosis_min"]),
            ("common_mistakes", t["common_mistakes_min"]),
            ("recognition_algorithm", t["recognition_algorithm_min"]),
        ):
            if len(card.get(field) or []) < minimum:
                problems.append(f"{field} < {minimum}")
        if t["clinical_significance_required"] and not _common.text_of(card.get("clinical_significance")):
            problems.append("нет clinical_significance")
        if t["every_block_needs_claim"]:
            blocks = [card.get("definition"), card.get("mechanism"), card.get("clinical_significance")]
            for field in _common.CARD_TEXT_LIST_FIELDS:
                blocks.extend(card.get(field) or [])
            if any(isinstance(b, dict) and _common.text_of(b) and not _has_claims(b) for b in blocks):
                problems.append("есть блок без claim_ids")
        if not problems:
            complete += 1
            continue
        if tid in gaps and not (tid in key and not t["key_topics_gaps_allowed"]):
            continue
        res.add(tid, "; ".join(problems))
    gap_share = len(gaps) / max(1, len(mandatory))
    if gap_share > t["max_gap_share"]:
        res.add("card_gaps.json", f"доля задокументированных пробелов {gap_share:.0%} > {t['max_gap_share']:.0%}")
    res.metrics = {"mandatory_cards": len(mandatory), "complete": complete, "documented_gaps": len(gaps)}
    return res


def check_sources(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-CONT-02", "Доказательная база: клинические рекомендации РФ/ESC/UDMI, доля блогов ограничена")
    t = _targets()["sources"]
    sources = {s["id"]: s for s in _common.load_sources(root)}
    claims = _common.load_claims(root)
    by_source: dict[str, int] = {}
    for c in claims:
        by_source[c["source_id"]] = by_source.get(c["source_id"], 0) + 1
    web = sum(n for sid, n in by_source.items() if sources.get(sid, {}).get("type") == "educational_web")
    share = web / max(1, len(claims))
    if share > t["max_educational_web_claim_share"]:
        res.add("claims", f"доля утверждений из образовательных сайтов {share:.0%} > {t['max_educational_web_claim_share']:.0%}")
    for doc in t["required_documents"]:
        rx = re.compile(doc["title_pattern"])
        matching = [s for s in sources.values() if rx.search(str(s.get("title") or "")) and s.get("type") == doc["type"]]
        n_claims = sum(by_source.get(s["id"], 0) for s in matching)
        if not matching:
            res.add(doc["id"], f"нет источника типа {doc['type']} с названием /{doc['title_pattern']}/")
        elif n_claims < doc["min_claims"]:
            res.add(doc["id"], f"утверждений из источника {n_claims} < {doc['min_claims']}")
    guideline_types = set(t["guideline_types"])
    claim_type = {c["claim_id"]: sources.get(c["source_id"], {}).get("type") for c in claims}
    cards = {c["taxonomy_id"]: c for c in _common.load_cards(root)}
    for tid in _targets()["key_topics"]["ids"]:
        card = cards.get(tid)
        if card is None:
            res.add(tid, "нет карточки")
            continue
        if not any(claim_type.get(cid) in guideline_types for cid in card.get("claim_ids") or []):
            res.add(tid, "ключевая тема без утверждения из клинических рекомендаций/консенсуса")
    res.metrics = {"educational_web_claim_share": round(share, 3), "claims": len(claims), "sources": len(sources)}
    return res


def check_lessons(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-CONT-03", "Уроки: объём проверки знаний, цитирование, разрешимые ссылки")
    t = _targets()["lessons"]
    cur = _common.load_curriculum(root)
    case_ids = {c["case_id"] for c in _common.load_json(_common.public_data(root) / "cases" / "index.json")["cases"]}
    modules = cur.get("modules") or []
    if len(modules) < t["min_modules"]:
        res.add("curriculum", f"модулей {len(modules)} < {t['min_modules']}")
    for m in modules:
        mid = m["module_id"]
        if len(m.get("quiz") or []) < t["min_quiz_questions_per_module"]:
            res.add(mid, f"вопросов {len(m.get('quiz') or [])} < {t['min_quiz_questions_per_module']}")
        for sec in m.get("theory") or []:
            for par in sec.get("paragraphs") or []:
                if t["every_paragraph_needs_claim"] and not _has_claims(par):
                    res.add(mid, f"абзац без источника: «{_common.text_of(par)[:60]}»")
        refs = [e.get("case_id") for e in m.get("examples") or []] + list(m.get("practice_case_ids") or [])
        for ref in refs:
            if ref not in case_ids:
                res.add(mid, f"ссылка на несуществующий кейс {ref}")
    return res


def _topic_ecgs(root: Path) -> tuple[dict[str, set[str]], dict[str, list[dict[str, Any]]]]:
    ecgs: dict[str, set[str]] = {}
    cases_by_topic: dict[str, list[dict[str, Any]]] = {}
    for case in _common.iter_case_docs(root):
        for nd in case.get("normalized_diagnoses") or []:
            tid = str(nd.get("taxonomy_id"))
            ecgs.setdefault(tid, set()).add(case["ecg_id"])
            cases_by_topic.setdefault(tid, []).append(case)
    return ecgs, cases_by_topic


def check_sampling(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-DATA-01", "PTB-XL опубликован в 500 Гц (records500)")
    min_hz = _targets()["sampling"]["ptb-xl_min_hz"]
    for rec in _common.load_ecg_index(root):
        if rec.get("dataset_id") == "ptb-xl" and float(rec.get("sampling_frequency_hz") or 0) < min_hz:
            res.add(rec["ecg_id"], f"{rec.get('sampling_frequency_hz')} Гц < {min_hz}")
    return res


def check_coverage(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-DATA-02", "Не менее 3 реальных ЭКГ на обязательную тему (или задокументированное исключение)")
    t = _targets()["coverage"]
    exceptions = {}
    for e in _optional_list(root, t["exceptions_file"], "exceptions"):
        if all(e.get(f) not in (None, "", []) for f in t["exception_required_fields"]):
            exceptions[e["taxonomy_id"]] = e
    ecgs, _ = _topic_ecgs(root)
    mandatory = [x["id"] for x in _common.load_taxonomy(root) if x.get("kind") == "mandatory"]
    below = 0
    for tid in mandatory:
        n = len(ecgs.get(tid, set()))
        if n >= t["min_ecgs_per_mandatory_topic"]:
            continue
        exc = exceptions.get(tid)
        if exc and n >= int(exc.get("max_available") or 0):
            continue
        below += 1
        res.add(tid, f"ЭКГ: {n} < {t['min_ecgs_per_mandatory_topic']} и нет обоснованного исключения")
    res.metrics = {"topics_below_target": below, "documented_exceptions": len(exceptions)}
    return res


def check_key_topics(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-DATA-03", "Ключевые темы: ≥5 ЭКГ и простой кейс уровня 1 с этой находкой как главной")
    kt = _targets()["key_topics"]
    cov = _targets()["coverage"]
    exceptions = {e["taxonomy_id"]: e for e in _optional_list(root, cov["exceptions_file"], "exceptions")}
    ignored = set(cov["main_finding_ignored_topics"])
    ecgs, cases_by_topic = _topic_ecgs(root)
    for tid in kt["ids"]:
        n = len(ecgs.get(tid, set()))
        exc = exceptions.get(tid)
        if n < kt["min_ecgs"] and not (exc and n >= int(exc.get("max_available") or 0)):
            res.add(tid, f"ЭКГ: {n} < {kt['min_ecgs']}")
        simple = [
            c for c in cases_by_topic.get(tid, [])
            if int(c.get("difficulty") or 0) == 1
            and len({nd["taxonomy_id"] for nd in c.get("normalized_diagnoses") or []} - ignored - {tid})
            <= cov["main_finding_max_other_findings"]
        ]
        # A documented exception with max_available = 0 means no real ECG of the topic exists in the searched
        # open data, so no case of any difficulty can exist (plan T1.6: coverage_exceptions.json).
        no_ecg_documented = bool(exc and n == 0 and int(exc.get("max_available") or 0) == 0 and all(
            exc.get(f) not in (None, "", []) for f in cov["exception_required_fields"] if f != "max_available"))
        if not simple and not no_ecg_documented:
            res.add(tid, "нет кейса сложности 1, где эта находка главная")
    return res


def check_budget(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-DATA-04", "Бюджет данных: public/data и размер отдельного сигнала")
    t = _targets()["data_budget"]
    total = 0
    for path in _common.public_data(root).rglob("*"):
        if path.is_file():
            size = path.stat().st_size
            total += size
            if path.suffix == ".bin" and size > t["max_single_signal_mib"] * MIB:
                res.add(str(path.relative_to(root)), f"{size / MIB:.1f} МиБ > {t['max_single_signal_mib']} МиБ")
    if total > t["public_data_max_mib"] * MIB:
        res.add("public/data", f"{total / MIB:.1f} МиБ > {t['public_data_max_mib']} МиБ")
    res.metrics = {"public_data_mib": round(total / MIB, 1)}
    return res


CHECKS: list[tuple[str, Callable[[Path], "_common.CheckResult"]]] = [
    ("CHK-CONT-01", check_cards),
    ("CHK-CONT-02", check_sources),
    ("CHK-CONT-03", check_lessons),
    ("CHK-DATA-01", check_sampling),
    ("CHK-DATA-02", check_coverage),
    ("CHK-DATA-03", check_key_topics),
    ("CHK-DATA-04", check_budget),
]

if __name__ == "__main__":
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.cwd()
    ok = True
    for _, fn in CHECKS:
        r = fn(root)
        ok = ok and r.passed
        print(f"== {r.check_id} {'PASS' if r.passed else 'FAIL'} findings={len(r.findings)} {r.metrics}")
        for f in r.findings[:6]:
            print("  ", f)
    sys.exit(0 if ok else 1)
