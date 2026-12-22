"""CHK-INV-01/02 — medical data non-regression against a frozen baseline.

CHK-INV-01  counts never decrease and ID sets never lose members (cases, ECGs, claims, sources,
            criteria, cards, modules, measured records, covered mandatory topics ...).
            Intentional removals must be listed in acceptance/baseline/removals.json with a reason.
CHK-INV-02  invariants that must hold in every state: 113 mandatory topics with numbering 1..113
            unchanged, no expert_reviewed claim (object_id) or case (case_id) without an approved
            physician record in medical/review/expert_reviews.json, every case keeps
            disclaimer + provenance (DOI, source URL, licence, signal SHA-256).

Usage:
  python3 acceptance/checks/check_inventory.py [root]                 # check
  python3 acceptance/checks/check_inventory.py [root] --write-baseline # FORBIDDEN after 2026-12-19:
      the baseline was frozen from the delivered archive during the audit. Never regenerate it to
      make a failing check pass; document intentional removals in removals.json instead.
"""

from __future__ import annotations

import datetime
import importlib.util
import json
import re
import sys
from pathlib import Path
from typing import Any, Callable

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location("_common", Path(__file__).with_name("_common.py"))
_common = importlib.util.module_from_spec(_spec)
sys.modules["_common"] = _common
_spec.loader.exec_module(_common)  # type: ignore[union-attr]

BASELINE = _common.BASELINE_DIR / "medical_inventory.json"
REMOVALS = _common.BASELINE_DIR / "removals.json"
REVIEW_KEYS = ("case_id", "topic_id", "object_id")


def approved_reviews(path: Path, key: str) -> set[str]:
    """Ids under `key` with a complete physician entry whose verdict is approved (contract of
    medical/review/expert_reviews.json, models.ExpertReview): exactly one of case_id/topic_id/object_id,
    reviewer, ISO date, verdict, notes. A rejected or changes_requested review permits nothing."""
    out: set[str] = set()
    if not path.exists():
        return out
    for r in _common.load_json(path).get("reviews", []):
        if not isinstance(r, dict) or [k for k in REVIEW_KEYS if r.get(k) is not None] != [key]:
            continue
        date = str(r.get("date"))
        try:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
                continue
            datetime.date.fromisoformat(date)
        except ValueError:
            continue
        if r.get("verdict") != "approved" or not str(r.get("reviewer") or "").strip() or not str(r.get("notes") or "").strip():
            continue
        if isinstance(r.get(key), str) and r[key]:
            out.add(r[key])
    return out


REQUIRED_PROVENANCE = ("dataset_doi", "source_url", "license", "prepared_signal_sha256")
# Counts that are sizes of an ID set: a documented removal from the set lowers the allowed minimum.
COUNT_SETS = {
    "cases": "case_ids",
    "ecg_records": "ecg_ids",
    "claims": "claim_ids",
    "sources": "source_ids",
    "criteria": "criterion_ids",
    "cards": "card_taxonomy_ids",
    "modules": "module_ids",
    "measured_ecgs": "measured_ecg_ids",
    "covered_mandatory_topics": "covered_mandatory_topics",
}


def snapshot(root: Path) -> dict[str, Any]:
    cases = list(_common.iter_case_docs(root))
    taxonomy = _common.load_taxonomy(root)
    mandatory = [t for t in taxonomy if t.get("kind") == "mandatory"]
    mandatory_ids = {t["id"] for t in mandatory}
    covered = set()
    for c in cases:
        for nd in c.get("normalized_diagnoses") or []:
            if nd.get("taxonomy_id") in mandatory_ids:
                covered.add(nd["taxonomy_id"])
    curriculum = _common.load_curriculum(root)
    records = _common.load_ecg_index(root)
    tasks = [t for c in cases for t in c.get("tasks") or []]
    numeric_ecgs = sorted({c["ecg_id"] for c in cases for t in c.get("tasks") or [] if t.get("type") == "numeric"})
    sets = {
        "case_ids": sorted(c["case_id"] for c in cases),
        "ecg_ids": sorted(r["ecg_id"] for r in records),
        "claim_ids": sorted(c["claim_id"] for c in _common.load_claims(root)),
        "source_ids": sorted(s["id"] for s in _common.load_sources(root)),
        "criterion_ids": sorted(c["criterion_id"] for c in _common.load_criteria(root)),
        "card_taxonomy_ids": sorted(c["taxonomy_id"] for c in _common.load_cards(root)),
        "module_ids": sorted(m["module_id"] for m in curriculum["modules"]),
        "measured_ecg_ids": numeric_ecgs,
        "covered_mandatory_topics": sorted(covered),
        "annotated_ecg_ids": sorted(r["ecg_id"] for r in records if r.get("has_annotations")),
    }
    counts = {
        "cases": len(cases),
        "tasks": len(tasks),
        "numeric_tasks": sum(1 for t in tasks if t.get("type") == "numeric"),
        "ecg_records": len(records),
        "claims": len(sets["claim_ids"]),
        "sources": len(sets["source_ids"]),
        "criteria": len(sets["criterion_ids"]),
        "cards": len(sets["card_taxonomy_ids"]),
        "modules": len(sets["module_ids"]),
        "quiz_questions": sum(len(m.get("quiz") or []) for m in curriculum["modules"]),
        "lesson_examples": sum(len(m.get("examples") or []) for m in curriculum["modules"]),
        "measured_ecgs": len(numeric_ecgs),
        "covered_mandatory_topics": len(covered),
        "mandatory_topics": len(mandatory),
        "additional_topics": len(taxonomy) - len(mandatory),
    }
    numbering = {t["id"]: t.get("taxonomy_number") for t in mandatory}
    return {"schema_version": "1", "counts": counts, "sets": sets, "mandatory_numbering": numbering}


def check_non_regression(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-INV-01", "Медицинские данные не потеряны (неубывание относительно базового снимка)")
    if not BASELINE.exists():
        res.error = f"нет базового снимка {BASELINE} (заморожен при аудите 2026-12-19; не пересоздавать)"
        return res
    base = _common.load_json(BASELINE)
    current = snapshot(root)
    removals = _common.load_json(REMOVALS).get("removals", []) if REMOVALS.exists() else []
    allowed = {(r["set"], r["id"]) for r in removals if str(r.get("reason") or "").strip()}
    for key, value in base["counts"].items():
        now = current["counts"].get(key, 0)
        # A count backed by an ID set may drop only by the documented removals of that set (plan INV-01:
        # «удаление — только через removals.json»); counts without an ID set never decrease.
        set_key = COUNT_SETS.get(key)
        documented = (
            sum(1 for item in set(base["sets"].get(set_key, [])) - set(current["sets"].get(set_key, [])) if (set_key, item) in allowed)
            if set_key
            else 0
        )
        if now < value - documented:
            res.add("counts." + key, f"уменьшилось: было {value}, стало {now}" + (f" (задокументировано удалений: {documented})" if documented else ""))
    for key, ids in base["sets"].items():
        missing = sorted(set(ids) - set(current["sets"].get(key, [])))
        for item in missing:
            if (key, item) not in allowed:
                res.add("sets." + key, f"пропал элемент {item} (нет записи в removals.json с причиной)")
    res.metrics = {"counts": current["counts"], "baseline_counts": base["counts"], "documented_removals": len(allowed)}
    return res


def check_invariants(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-INV-02", "Инварианты: 113 тем и нумерация, дисклеймер, происхождение, честный статус проверки")
    taxonomy = _common.load_taxonomy(root)
    mandatory = [t for t in taxonomy if t.get("kind") == "mandatory"]
    if len(mandatory) != 113:
        res.add("taxonomy", f"обязательных тем {len(mandatory)}, ожидается 113")
    numbers = sorted(int(t.get("taxonomy_number") or 0) for t in mandatory)
    if numbers != list(range(1, 114)):
        res.add("taxonomy", "нумерация обязательных тем не равна 1..113")
    if BASELINE.exists():
        base_num = _common.load_json(BASELINE)["mandatory_numbering"]
        for tid, num in base_num.items():
            now = next((t.get("taxonomy_number") for t in mandatory if t["id"] == tid), None)
            if now != num:
                res.add(f"taxonomy.{tid}", f"номер изменился: {num} → {now}")
    review_log = root / "medical" / "review" / "expert_reviews.json"
    reviewed_claims = approved_reviews(review_log, "object_id")
    reviewed_cases = approved_reviews(review_log, "case_id")
    for claim in _common.load_claims(root):
        if claim.get("expert_review_status") == "expert_reviewed" and claim["claim_id"] not in reviewed_claims:
            res.add(claim["claim_id"], "статус expert_reviewed без записи в medical/review/expert_reviews.json")
    for case in _common.iter_case_docs(root):
        cid = case["case_id"]
        if not str(case.get("disclaimer") or "").strip():
            res.add(cid, "нет дисклеймера")
        prov = case.get("provenance") or {}
        for field in REQUIRED_PROVENANCE:
            if not str(prov.get(field) or "").strip():
                res.add(cid, f"нет provenance.{field}")
        if case.get("expert_review_status") == "expert_reviewed" and cid not in reviewed_cases:
            res.add(cid, "кейс помечен expert_reviewed без записи эксперта")
    return res


CHECKS: list[tuple[str, Callable[[Path], "_common.CheckResult"]]] = [
    ("CHK-INV-01", check_non_regression),
    ("CHK-INV-02", check_invariants),
]

if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    root = Path(args[0]) if args else Path.cwd()
    if "--write-baseline" in sys.argv:
        _common.BASELINE_DIR.mkdir(parents=True, exist_ok=True)
        BASELINE.write_text(json.dumps(snapshot(root), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"baseline written: {BASELINE}")
        sys.exit(0)
    ok = True
    for _, fn in CHECKS:
        r = fn(root)
        ok = ok and r.passed
        print(f"== {r.check_id} {'PASS' if r.passed else 'FAIL'} error={r.error}")
        for f in r.findings[:30]:
            print("  ", f)
    sys.exit(0 if ok else 1)
