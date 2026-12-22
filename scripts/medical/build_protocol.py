#!/usr/bin/env python3
"""Stepwise reading protocol of every case (task T2.6, decisions D-06 and D-18, plan section 7.3).

A field is graded only when its reference comes from a manual annotation or a physician label and is
unambiguous; every other field is a self-check without a score. The automatic statement of the device
(Marquette 12SL) is published for display after submission and is never a reference.

`build_clinical_cases.py` calls `ProtocolBuilder` for every case; run directly, this script prints how many
fields are graded in the published cases.
"""
from __future__ import annotations

import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MEDICAL, PUBLIC_DATA, read_json  # noqa: E402

OPTIONS = MEDICAL / "cases" / "protocol_options.json"
AXIS = MEDICAL / "mappings" / "axis_categories.json"
STATEMENTS_12SL = MEDICAL / "mappings" / "12sl_statements_ru.json"

INTERVAL_TOLERANCE_MS = 20.0
HEART_RATE_TOLERANCE_BPM = 5.0  # to be confirmed by an expert, CHK-EXP-05
# QTc is not graded when RR varies much: AHA 2009 advises against correction then (CLM-AHA4-QTC-RECOMMEND).
MAX_RR_SPREAD_FOR_QTC = 0.2
ANNOTATION_WINDOW_MS = 10_000.0
TASKS_SCORE = 100
PROTOCOL_FIELD_SCORE = 10
PHYSICIAN_LABEL_DATASETS = {"ptb-xl", "ludb", "chapman"}
RHYTHM_ANNOTATION_DATASETS = {"mit-bih-arrhythmia", "vfdb"}
SINUS_VARIANTS = {"DX-002", "DX-003", "DX-004"}


def _select(field_id: str, options_ref: str, reference: dict[str, Any] | None) -> dict[str, Any]:
    field: dict[str, Any] = {"field_id": field_id, "input": "select", "graded": reference is not None, "options_ref": options_ref}
    if reference:
        field["reference"] = reference
    return field


def _number(field_id: str, reference: dict[str, Any] | None) -> dict[str, Any]:
    field: dict[str, Any] = {"field_id": field_id, "input": "number", "graded": reference is not None}
    if reference:
        field["reference"] = reference
    return field


class ProtocolBuilder:
    def __init__(self, options_doc: dict[str, Any], axis_doc: dict[str, Any], statements_doc: dict[str, Any]):
        self.rhythms = options_doc["lists"]["protocol_rhythms"]["options"]
        self.annotation_rhythms = options_doc["references"]["rhythm_annotations"]["labels"]
        self.st_t = options_doc["references"]["st_t_scp_codes"]
        self.axis = axis_doc
        self.statements = {x["code"]: x for x in statements_doc["statements"]}
        self.undocumented = {x["code"] for x in statements_doc["undocumented_codes"]}

    # --- references --------------------------------------------------------------------------------

    def _rate_fits(self, option_id: str, rate: float | None) -> bool:
        """A sinus rhythm whose measured rate is outside the range of the label has no reliable reference."""
        low, high = next(o for o in self.rhythms if o["id"] == option_id).get("rate_range_bpm") or (None, None)
        return rate is None or ((low is None or rate >= low) and (high is None or rate <= high))

    def rhythm_reference(self, record: dict[str, Any], ann: dict[str, Any], rate: float | None, focus: dict[str, Any] | None, disputed: set[str]) -> dict[str, Any] | None:
        ds = record["dataset_id"]
        if ds in RHYTHM_ANNOTATION_DATASETS and focus:
            start, end = focus["time_ms"] - ANNOTATION_WINDOW_MS / 2, focus["time_ms"] + ANNOTATION_WINDOW_MS / 2
            for seg in ann.get("rhythm_annotations", []):
                option = self.annotation_rhythms.get(seg["rhythm_label"])
                if option and seg["start_ms"] <= start and seg["end_ms"] >= end and self._rate_fits(option, rate):
                    return {
                        "source": "manual_annotation",
                        "correct_ids": [option],
                        "annotation_file": f"medical/annotations/{record['ecg_id']}.json",
                        "evidence": f"rhythm_annotations: {seg['rhythm_label']} for the whole 10 s around the case focus",
                    }
            return None
        if ds not in PHYSICIAN_LABEL_DATASETS or (ds == "ptb-xl" and str(record["labels"].get("validated_by_human")) != "True"):
            return None
        labels = {nd["taxonomy_id"]: nd for nd in record["normalized_diagnoses"]}
        rhythm_topics = {t for o in self.rhythms for t in o["taxonomy_ids"]} & set(labels)
        if rhythm_topics & disputed:
            return None
        if rhythm_topics & SINUS_VARIANTS:
            rhythm_topics -= {"DX-001"}
        if len(rhythm_topics) != 1:
            return None  # no rhythm label, or several rhythms on one record
        topic = rhythm_topics.pop()
        option = next(o["id"] for o in self.rhythms if topic in o["taxonomy_ids"])
        if not self._rate_fits(option, rate):
            return None
        nd = labels[topic]
        return {"source": "physician_label", "correct_ids": [option], "evidence": f"{nd['source_label_field']}: {nd['source_label']}"}

    def axis_reference(self, record: dict[str, Any], disputed: set[str]) -> dict[str, Any] | None:
        labels = {nd["taxonomy_id"]: nd for nd in record["normalized_diagnoses"]}
        if disputed & (set(self.axis["topics"]) | set(self.axis["deviation_required_topics"])):
            return None
        found = [(self.axis["topics"][t], f"{nd['source_label_field']}: {nd['source_label']}") for t, nd in labels.items() if t in self.axis["topics"]]
        if not found and record["dataset_id"] == "ludb":
            table = {x["label"]: x["category"] for x in self.axis["ludb_axis"]}
            found = [(table[v], f"labels.axis: {v}") for v in record["labels"].get("axis") or []]
        if not found and record["dataset_id"] == "ptb-xl" and record["labels"].get("heart_axis"):
            code = record["labels"]["heart_axis"]
            category = {x["code"]: x["category"] for x in self.axis["ptbxl_heart_axis"]}[code]
            found = [(category, f"labels.heart_axis: {code}")] if category else []
        if len({c for c, _ in found}) != 1:
            return None
        category, evidence = found[0]
        if category == "AXIS_NORMAL" and set(labels) & set(self.axis["deviation_required_topics"]):
            return None  # the labels contradict each other
        return {"source": "physician_label", "correct_ids": [category], "evidence": evidence}

    def st_t_reference(self, record: dict[str, Any], disputed: set[str]) -> dict[str, Any] | None:
        if record["dataset_id"] != "ptb-xl" or "DX-106" in disputed:
            return None
        codes = record["labels"].get("scp_codes") or {}
        if set(codes) & set(self.st_t["blocking"]):
            return None
        graded = [c for c in codes if c in self.st_t["graded"]]
        options = {self.st_t["graded"][c] for c in graded}
        if len(options) != 1 or min(codes[c] for c in graded) < self.st_t["min_likelihood"]:
            return None
        option = options.pop()
        if option in {"ST_T_NORMAL", "ST_T_NONSPECIFIC"} and re.search(self.st_t["blocking_report"], record["labels"].get("report") or "", re.I):
            return None
        if any(nd["taxonomy_id"] in {f"DX-{n:03d}" for n in range(81, 106)} for nd in record["normalized_diagnoses"]):
            return None  # infarction or a definite ST-T finding: one option cannot describe it
        return {"source": "physician_label", "correct_ids": [option], "evidence": "labels.scp_codes: " + ", ".join(f"{c}={codes[c]:g}" for c in graded)}

    def _measured(self, record: dict[str, Any], value: float, unit: str, tolerance: float, method: str) -> dict[str, Any]:
        return {
            "source": "manual_annotation",
            "value": value,
            "unit": unit,
            "tolerance": tolerance,
            "annotation_file": f"medical/annotations/{record['ecg_id']}.json",
            "method": method,
        }

    def rate_field(self, record: dict[str, Any], meas: dict[str, Any]) -> dict[str, Any]:
        rate = meas.get("heart_rate")
        if not rate:
            return _number("hr_bpm", None)
        where = "на 10 секундах вокруг отмеченного места" if record["dataset_id"] == "mit-bih-arrhythmia" else "по всем размеченным циклам"
        method = f"60 000 / средний RR {where}, циклов: {rate['n_cycles']}, отведение {rate['lead'].upper()}"
        return _number("hr_bpm", self._measured(record, rate["value_bpm"], "bpm", HEART_RATE_TOLERANCE_BPM, method))

    def interval_fields(self, record: dict[str, Any], meas: dict[str, Any], tasks: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """An interval that a measurement task of the case already asks for is answered once, in that task."""
        rec = meas.get("recommended") or {}
        values = rec.get("values", {})
        rate = meas.get("heart_rate") or {}
        fields = []
        for field_id, key, formula in (
            ("pq_ms", "pr_ms", None),
            ("qrs_ms", "qrs_ms", None),
            ("qt_ms", "qt_ms", None),
            ("qtc_bazett_ms", "qtc_bazett_ms", "формула Базетта: QT / √RR"),
            ("qtc_fridericia_ms", "qtc_fridericia_ms", "формула Фридеричиа: QT / ∛RR"),
        ):
            value = values.get(key)
            topics = {nd["taxonomy_id"] for nd in record["normalized_diagnoses"]}
            if formula and ("DX-020" in topics or rate.get("rr_spread") is None or rate["rr_spread"] > MAX_RR_SPREAD_FOR_QTC):
                value = None
            if value is None:
                fields.append(_number(field_id, None))
                continue
            place = f"отведение {rec['lead'].upper()}, комплекс на {rec['times_ms']['r_peak'] / 1000.0:.1f} с".replace(".", ",")
            method = f"ручная разметка, {place}" + (f"; {formula}, RR в секундах" if formula else "")
            field = _number(field_id, self._measured(record, value, "ms", INTERVAL_TOLERANCE_MS, method))
            task = next((t for t in tasks if (t.get("reference") or {}).get("field") == key), None)
            if task:
                field |= {"input": "task", "task_ref": task["task_id"]}
            fields.append(field)
        return fields

    def conclusion_fields(self, record: dict[str, Any], tasks: list[dict[str, Any]]) -> list[dict[str, Any]]:
        fields: list[dict[str, Any]] = []
        task = next((t for t in tasks if t["task_id"].endswith("-diagnosis")), None) or next((t for t in tasks if t["task_id"].endswith("-annotations")), None)
        if task:
            ds = record["dataset_id"]
            field: dict[str, Any] = {"field_id": "findings", "input": "task", "task_ref": task["task_id"], "graded": True}
            if ds in PHYSICIAN_LABEL_DATASETS:
                field["reference"] = {"source": "physician_label", "evidence": "normalized_diagnoses"}
            elif ds in RHYTHM_ANNOTATION_DATASETS:
                field["reference"] = {
                    "source": "manual_annotation",
                    "annotation_file": f"medical/annotations/{record['ecg_id']}.json",
                    "evidence": "beat and rhythm annotations of the record",
                }
            else:
                field["graded"] = False  # the label is a dataset folder category, not a physician's statement
            fields.append(field)
        fields.append({"field_id": "free_text", "input": "text", "graded": False})
        return fields

    # --- result --------------------------------------------------------------------------------------

    def build(self, record: dict[str, Any], ann: dict[str, Any], meas: dict[str, Any], case: dict[str, Any], disputed: set[str]) -> dict[str, Any]:
        """`disputed` holds the topics of the case that measurements or the expert queue call into question."""
        rate = (meas.get("heart_rate") or {}).get("value_bpm")
        steps = {
            "rhythm": [_select("rhythm", "protocol_rhythms", self.rhythm_reference(record, ann, rate, case.get("focus"), disputed))],
            "rate": [self.rate_field(record, meas)],
            "axis": [_select("axis_category", "protocol_axis", self.axis_reference(record, disputed))],
            "intervals": self.interval_fields(record, meas, case["tasks"]),
            "st_t": [_select("st_t", "protocol_st_t", self.st_t_reference(record, disputed))],
            "conclusion": self.conclusion_fields(record, case["tasks"]),
        }
        if record["n_leads"] < 12:
            del steps["axis"], steps["st_t"]
        return {"steps": [{"step_id": k, "fields": v} for k, v in steps.items()]}

    def machine_statements(self, record: dict[str, Any]) -> dict[str, Any] | None:
        """12SL statements in Russian; codes are joined into readable statements by the rules of the dictionary."""
        block = record["labels"].get("ptbxlplus_12sl")
        if not block:
            return None
        out: list[dict[str, Any]] = []
        attach = False
        for code in block["statements"]:
            if code in self.undocumented:
                continue
            if code not in self.statements:
                raise RuntimeError(f"{record['ecg_id']}: 12SL code {code} is not in {STATEMENTS_12SL.name}")
            x = self.statements[code]
            if x["join"] == "end":
                attach = False
                continue
            if not out or (x["join"] in {"new", "open"} and not attach):
                out.append({"codes": [], "originals": [], "text": ""})
            current = out[-1]
            glue = "" if x["join"] in {"add", "link"} or not current["text"] or current["text"].endswith("(") else " "
            current["codes"].append(code)
            current["originals"].append(x["original"])
            current["text"] += glue + x["text_ru"]
            attach = x["join"] in {"open", "link"}
        return {
            "source": "12sl",
            "statements": [
                {"code": " ".join(s["codes"]), "text_ru": s["text"].strip(" ,")[:1].upper() + s["text"].strip(" ,")[1:], "original": " ".join(s["originals"])}
                for s in out
            ],
        }


def max_score(protocol: dict[str, Any]) -> int:
    """Best result of the stepwise mode: the tasks plus 10 points for every graded field.

    A field answered in a task of the case adds nothing: its points are already in the tasks.
    """
    graded = [f for step in protocol["steps"] for f in step["fields"] if f["graded"] and f["input"] != "task"]
    return TASKS_SCORE + PROTOCOL_FIELD_SCORE * len(graded)


def browser_options(options_doc: dict[str, Any]) -> dict[str, Any]:
    """The part of the answer lists that the browser needs: labels only, no rules of the references."""
    return {
        "schema_version": options_doc["schema_version"],
        "lists": {
            name: {"label": x["label"], "options": [{"id": o["id"], "label": o["label"]} for o in x["options"]]}
            for name, x in options_doc["lists"].items()
        },
    }


def load_builder() -> ProtocolBuilder:
    return ProtocolBuilder(read_json(OPTIONS), read_json(AXIS), read_json(STATEMENTS_12SL))


def main() -> int:
    graded: Counter[str] = Counter()
    total: Counter[str] = Counter()
    for path in sorted((PUBLIC_DATA / "cases").glob("case-*.json")):
        for step in read_json(path)["protocol"]["steps"]:
            for field in step["fields"]:
                total[field["field_id"]] += 1
                graded[field["field_id"]] += bool(field["graded"])
    for field_id, n in total.items():
        print(f"{field_id}: graded {graded[field_id]} of {n}")
    print(f"graded fields: {sum(graded.values())} of {sum(total.values())}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
