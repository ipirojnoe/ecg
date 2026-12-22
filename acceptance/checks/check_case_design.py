"""CHK-CASE-02..06 — pedagogical design of clinical cases in published data.

CHK-CASE-02  no answer leakage by structure: case titles are neutral; every diagnostic
             grouped task exposes the same canonical section set (presence of a section does not
             reveal a finding); multi-select tasks have >= 4 options and are not "all correct".
CHK-CASE-03  methodological topics (spec/non_diagnostic_topics.json) are never answer options.
CHK-CASE-04  explanations teach: no template phrases, >= 200 chars, mention ECG features, and every
             option of a diagnostic task carries a rationale {text, claim_ids}.
CHK-CASE-05  clinical context: every case has clinical_context with human-readable age/sex that
             is consistent with the record metadata, and surfaces real source metadata
             (height/weight, recording-quality flags, medications, annotator comments).
CHK-CASE-06  expert-review marker: expert_review_status in {not_expert_reviewed, disputed,
             expert_reviewed}; a case with a pending answer-key waiver is "disputed" and carries a
             Russian review_note for students; "expert_reviewed" needs an approved physician record
             (case_id, reviewer, date, verdict approved, notes) in medical/review/expert_reviews.json.
CHK-PROT-01  stepwise protocol (decision D-06): fixed step order rhythm -> rate -> axis -> intervals
             -> st_t -> conclusion (axis/st_t omitted for < 12 leads); a field is graded only when it
             has a reference from manual annotation or a physician label (a manual annotation must be
             the annotation file of the case's own record); free text is never graded; the device's
             automatic statement (12SL) is never a reference.
"""

from __future__ import annotations

import datetime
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


DATASET_WORDS = re.compile(r"PTB-XL|LUDB|Chapman|MIT-BIH|VFDB|QTDB|Fragment|Учебная запись|#|ecg-fragment", re.I)
TEMPLATE_PHRASES = (
    "сопоставлены с темами классификатора",
    "Это метки датасета, а не независимое врачебное заключение",
    "Ограничения сопоставления",
    "Группировка по разделам помогает",
)
ECG_FEATURE_WORDS = re.compile(
    r"зубц|зубец|интервал|комплекс|сегмент|ЧСС|частот|ритм|ось|отведени|амплитуд|длительн|QRS|ST|PQ|PR|QT|RR", re.I
)
AGE_DISPLAY = re.compile(r"^(\d{1,3} (год|года|лет)|старше 89 лет|не указан)$")
SEX_DISPLAY = {"мужской", "женский", "не указан"}
TECHNICAL_HEADER_LINE = re.compile(r"produced by|xform|^\s*$", re.I)


def _record(root: Path, ecg_id: str) -> dict[str, Any]:
    return _common.load_json(_common.public_data(root) / "ecg" / "records" / f"{ecg_id}.json")


def _diagnostic_tasks(case: dict[str, Any]) -> list[dict[str, Any]]:
    return [t for t in case.get("tasks") or [] if t.get("type") in {"multi_select", "grouped_select"}]


def check_leakage(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-CASE-02", "Структура кейса не выдаёт ответ (нейтральные названия, канонические разделы)")
    group_sets: dict[tuple[str, ...], list[str]] = {}
    for case in _common.iter_case_docs(root):
        cid = case["case_id"]
        title = str(case.get("title") or "")
        if DATASET_WORDS.search(title):
            res.add(cid, f"название содержит датасет/номер записи: «{title}»")
        for nd in case.get("normalized_diagnoses") or []:
            name = str(nd.get("name_ru") or "")
            if name and name.lower() in title.lower():
                res.add(cid, f"название раскрывает диагноз «{name}»")
        for task in _diagnostic_tasks(case):
            if task.get("type") == "grouped_select":
                key = tuple(sorted(g["id"] for g in task.get("groups") or []))
                group_sets.setdefault(key, []).append(task["task_id"])
            else:
                opts = task.get("options") or []
                if len(opts) < 4:
                    res.add(task["task_id"], f"вариантов {len(opts)} < 4")
                if opts and len(set(task.get("correct_ids") or [])) >= len(opts):
                    res.add(task["task_id"], "все варианты правильные")
    if len(group_sets) > 1:
        sizes = sorted(((len(v), k) for k, v in group_sets.items()), reverse=True)
        res.add(
            "grouped_select",
            f"наборы разделов различаются между кейсами ({len(group_sets)} разных наборов; самый частый {list(sizes[0][1])})",
        )
    res.metrics = {"distinct_group_sets": len(group_sets)}
    return res


def check_non_diagnostic(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-CASE-03", "Методические темы не используются как варианты ответа")
    banned = {t["id"] for t in _common.load_spec("non_diagnostic_topics.json")["topics"]}
    for case in _common.iter_case_docs(root):
        for task in case.get("tasks") or []:
            for scope, options, _ in _common.iter_task_option_sets(task):
                for opt in options:
                    topic = str(opt.get("taxonomy_id") or opt.get("id"))
                    if topic in banned:
                        res.add(scope, f"методическая тема {topic} «{opt.get('label')}» как вариант ответа")
    return res


def check_explanations(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-CASE-04", "Объяснения обучают: признаки, разбор каждого варианта, без шаблонов")
    missing_rationale = 0
    for case in _common.iter_case_docs(root):
        for task in case.get("tasks") or []:
            tid = task["task_id"]
            text = str(task.get("explanation") or "")
            for phrase in TEMPLATE_PHRASES:
                if phrase.lower() in text.lower():
                    res.add(tid, f"шаблонная фраза «{phrase}»")
            if len(text) < 200:
                res.add(tid, f"объяснение короче 200 символов ({len(text)})")
            if not ECG_FEATURE_WORDS.search(text):
                res.add(tid, "объяснение не упоминает ни одного ЭКГ-признака")
            if task.get("type") in {"multi_select", "grouped_select"}:
                for scope, options, _ in _common.iter_task_option_sets(task):
                    for opt in options:
                        rationale = opt.get("rationale")
                        ok = (
                            isinstance(rationale, dict)
                            and len(str(rationale.get("text") or "")) >= 40
                            and len(rationale.get("claim_ids") or []) >= 1
                        )
                        if not ok:
                            missing_rationale += 1
                            if missing_rationale <= 200:
                                res.add(f"{scope}.{opt.get('id')}", "нет разбора варианта (rationale.text ≥ 40 символов + claim_ids)")
    res.metrics = {"options_without_rationale": missing_rationale}
    return res


def _expected_age(record_meta: dict[str, Any]) -> tuple[str | None, str | None]:
    """Return (age_years_str, sex_code) from raw metadata of any supported dataset."""
    age = record_meta.get("age")
    sex = record_meta.get("sex")
    comments = record_meta.get("header_comments") or []
    if age is None and comments:
        m = re.match(r"\s*(\d{1,3})\s+([MF])\b", comments[0])
        if m:
            age, sex = m.group(1), m.group(2)
    return (None if age in (None, "", "Unknown") else str(age)), (None if sex in (None, "", "Unknown") else str(sex))


def _sex_display(dataset_id: str, code: str | None) -> str:
    if code is None:
        return "не указан"
    if dataset_id == "ptb-xl":  # PTB-XL: 0 = male, 1 = female (dataset documentation)
        return {"0": "мужской", "1": "женский"}.get(code, "не указан")
    return {"M": "мужской", "F": "женский", "Male": "мужской", "Female": "женский"}.get(code, "не указан")


def check_clinical_context(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-CASE-05", "Клинический контекст: читаемые возраст/пол и все реальные метаданные записи")
    for case in _common.iter_case_docs(root):
        cid = case["case_id"]
        ctx = case.get("clinical_context")
        if not isinstance(ctx, dict):
            res.add(cid, "нет clinical_context")
            continue
        meta = _record(root, case["ecg_id"]).get("metadata") or {}
        age_raw, sex_raw = _expected_age(meta)
        age_display = str(ctx.get("age_display") or "")
        sex_display = str(ctx.get("sex_display") or "")
        if not AGE_DISPLAY.match(age_display):
            res.add(cid, f"age_display «{age_display}» не в формате «N лет»/«старше 89 лет»/«не указан»")
        elif age_raw is not None:
            # LUDB writes ages above 89 as ">89"; PTB-XL codes them as 300.
            value = 300.0 if age_raw.strip().replace(" ", "") in {">89", "89+"} else float(age_raw)
            expected = "старше 89 лет" if value >= 300 or value > 89 else str(int(value))
            if not age_display.startswith(expected):
                res.add(cid, f"age_display «{age_display}» не соответствует метаданным {age_raw!r}")
        expected_sex = _sex_display(str(case.get("dataset_id")), sex_raw)
        if sex_display not in SEX_DISPLAY:
            res.add(cid, f"sex_display «{sex_display}» не из {sorted(SEX_DISPLAY)}")
        elif sex_display != expected_sex:
            res.add(cid, f"sex_display «{sex_display}», по метаданным ожидается «{expected_sex}»")
        for field, key in (("height", "height_cm"), ("weight", "weight_kg")):
            if meta.get(field) not in (None, "", "nan") and ctx.get(key) in (None, ""):
                res.add(cid, f"в метаданных есть {field}={meta.get(field)}, но нет clinical_context.{key}")
        flags = [k for k in ("baseline_drift", "static_noise", "burst_noise", "electrodes_problems") if meta.get(k)]
        if flags and not ctx.get("recording_notes"):
            res.add(cid, f"флаги качества записи {flags} не показаны (clinical_context.recording_notes)")
        comments = [c for c in meta.get("header_comments") or [] if not TECHNICAL_HEADER_LINE.search(c)]
        if len(comments) >= 2 and not ctx.get("medications"):
            res.add(cid, f"в заголовке есть строка препаратов «{comments[1]}», но нет clinical_context.medications")
        if len(comments) >= 3 and not ctx.get("source_comments"):
            res.add(cid, "комментарий аннотатора из заголовка не показан (clinical_context.source_comments)")
        for item in (ctx.get("medications") or []) + (ctx.get("source_comments") or []):
            if not isinstance(item, dict) or not item.get("text") or not item.get("original"):
                res.add(cid, "элемент medications/source_comments должен иметь text (рус.) и original (как в источнике)")
                break
    return res


EXPERT_STATES = {"not_expert_reviewed", "disputed", "expert_reviewed"}


def check_expert_marker(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-CASE-06", "Пометка «требует проверки» для спорных случаев и учёт экспертной проверки")
    exc_path = root / "medical" / "review" / "answer_key_exceptions.json"
    rev_path = root / "medical" / "review" / "expert_reviews.json"
    pending = set()
    if exc_path.exists():
        for e in _common.load_json(exc_path).get("exceptions", []):
            if str(e.get("reviewer", "")).startswith("pending"):
                pending.add(e.get("case_id"))
    reviewed = approved_reviews(rev_path, "case_id")
    counts: dict[str, int] = {}
    for case in _common.iter_case_docs(root):
        cid = case["case_id"]
        state = case.get("expert_review_status")
        counts[str(state)] = counts.get(str(state), 0) + 1
        if state not in EXPERT_STATES:
            res.add(cid, f"expert_review_status={state!r} не из {sorted(EXPERT_STATES)}")
            continue
        if cid in pending and state != "disputed":
            res.add(cid, "есть отложенное исключение в answer_key_exceptions.json — статус должен быть disputed")
        if state == "disputed":
            note = str(case.get("review_note") or "")
            if len(note) < 40 or not re.search(r"[А-Яа-яЁё]", note):
                res.add(cid, "disputed без review_note (≥40 символов, по-русски): что именно спорно")
        if state == "expert_reviewed" and cid not in reviewed:
            res.add(cid, "expert_reviewed без записи в medical/review/expert_reviews.json")
    res.metrics = {"states": counts, "pending_waivers": len(pending)}
    return res


PROTOCOL_ORDER_12 = ["rhythm", "rate", "axis", "intervals", "st_t", "conclusion"]
PROTOCOL_ORDER_SHORT = ["rhythm", "rate", "intervals", "conclusion"]
REFERENCE_SOURCES = {"manual_annotation", "physician_label"}
NUMERIC_UNITS = {"ms", "bpm", "deg"}


def check_protocol(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-PROT-01", "Пошаговый протокол: порядок шагов и оценка только проверяемых полей")
    graded = ungraded = 0
    for case in _common.iter_case_docs(root):
        cid = case["case_id"]
        n_leads = int((case.get("ecg_summary") or {}).get("n_leads") or 0)
        protocol = case.get("protocol")
        if not isinstance(protocol, dict):
            res.add(cid, "нет protocol {steps: [...]}")
            continue
        steps = protocol.get("steps") or []
        order = [s.get("step_id") for s in steps]
        expected = PROTOCOL_ORDER_12 if n_leads >= 12 else PROTOCOL_ORDER_SHORT
        if order != expected:
            res.add(cid, f"шаги {order}, ожидается {expected} ({n_leads} отв.)")
        for step in steps:
            for fld in step.get("fields") or []:
                where = f"{cid}/{step.get('step_id')}/{fld.get('field_id')}"
                ref = fld.get("reference")
                if fld.get("graded"):
                    graded += 1
                    if fld.get("input") == "text":
                        res.add(where, "свободный текст не оценивается автоматически (graded=false)")
                    if not isinstance(ref, dict) or ref.get("source") not in REFERENCE_SOURCES:
                        res.add(where, f"graded=true без эталона из {sorted(REFERENCE_SOURCES)}")
                    elif ref.get("source") == "manual_annotation":
                        ann = ref.get("annotation_file")
                        if not ann or not (root / str(ann)).exists():
                            res.add(where, f"файл ручной разметки не найден: {ann}")
                        elif ann != f"medical/annotations/{case.get('ecg_id')}.json":
                            res.add(where, f"файл ручной разметки {ann} не относится к записи {case.get('ecg_id')}")
                    if fld.get("input") == "number":
                        if (ref or {}).get("unit") not in NUMERIC_UNITS or not (ref or {}).get("tolerance"):
                            res.add(where, f"числовое поле: unit из {sorted(NUMERIC_UNITS)} и tolerance > 0")
                else:
                    ungraded += 1
                machine = fld.get("machine_value")
                if machine is not None and (not isinstance(machine, dict) or machine.get("source") != "12sl"):
                    res.add(where, "machine_value допускается только как {source: '12sl'} (автоматическое заключение аппарата)")
                if isinstance(ref, dict) and "12sl" in str(ref.get("source", "")).lower():
                    res.add(where, "автоматическое заключение аппарата не может быть эталоном")
    res.metrics = {"graded_fields": graded, "self_check_fields": ungraded}
    return res


CHECKS: list[tuple[str, Callable[[Path], "_common.CheckResult"]]] = [
    ("CHK-CASE-02", check_leakage),
    ("CHK-CASE-03", check_non_diagnostic),
    ("CHK-CASE-04", check_explanations),
    ("CHK-CASE-05", check_clinical_context),
    ("CHK-CASE-06", check_expert_marker),
    ("CHK-PROT-01", check_protocol),
]

if __name__ == "__main__":
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.cwd()
    ok = True
    for _, fn in CHECKS:
        r = fn(root)
        ok = ok and r.passed
        print(f"== {r.check_id} {'PASS' if r.passed else 'FAIL'} findings={len(r.findings)} {r.metrics}")
        for f in r.findings[:8]:
            print("  ", f)
    sys.exit(0 if ok else 1)
