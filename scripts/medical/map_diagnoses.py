#!/usr/bin/env python3
"""Map raw dataset labels/annotations to the 113+ taxonomy with explicit rules.

Rules live in medical/mappings/diagnosis_mapping_rules.json. Raw labels are never overwritten.

Answer keys come only from physician labels and reference annotations (decision D-10, task T1.2):
- PTB-XL diagnostic SCP statements need likelihood 100; rhythm/form statements are also accepted with
  likelihood 0 (PTB-XL: "likelihood is set to 0 if unknown") when the physician report confirms them
  (rule field ``likelihood_unknown_confirm``); values strictly between 0 and 100 are explicit doubt;
- an ambiguous code (``resolve_by_report``, e.g. 2AVB without type, PACE without mode) is resolved to
  a subtype only by the physician report; otherwise it stays unresolved (expert queue);
- physician report phrases map to answers, except pathological phrases in a report whose verdict is
  normal (rule R5) and phrases marked ``role: suggest`` (hedged wording);
- PTB-XL+ 12SL statements are automatic device output: never an answer (rule R4).

Every topic a label merely suggests (12SL, hedged phrases, unresolved or excluded labels, axis field)
is stored in ``label_suggested_taxonomy_ids`` so that the case builder never offers it as a wrong
answer (rule R2). Labels without a defensible rule stay in ``unmapped_raw_labels``; confident ones
must be listed with a reason in medical/mappings/excluded_labels.json (rule R1).
"""
from __future__ import annotations

import re
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MEDICAL, ensure_dirs, read_json, write_json  # noqa: E402

RECORDS_DIR = MEDICAL / "datasets" / "records"
TAXONOMY_PATH = MEDICAL / "taxonomy" / "taxonomy.json"
RULES_PATH = MEDICAL / "mappings" / "diagnosis_mapping_rules.json"
EXCLUSIONS_PATH = MEDICAL / "mappings" / "excluded_labels.json"
OUT_SUMMARY = MEDICAL / "mappings" / "mapped_diagnoses.json"

ACUTE_STAGES = {"Stadium I", "Stadium I-II", "Stadium II", "Stadium I-II-III"}
KNOWN_STAGES = ACUTE_STAGES | {"Stadium II-III", "Stadium III"}
SCP_FIELD = "labels.scp_codes[100]"
REPORT_FIELD = "labels.report"
MACHINE_FIELD = "labels.ptbxlplus_12sl.statements[]"
AXIS_FIELD = "labels.heart_axis"


def _rule_index(rules: list[dict[str, Any]]) -> dict[tuple[str, str, str], dict[str, Any]]:
    return {(r["dataset_id"], r["source_field"], r["source_value"]): r for r in rules}


def _entry(
    tax: dict[str, Any],
    tax_id: str,
    rule: dict[str, Any],
    source_label: str,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    item = tax[tax_id]
    out = {
        "taxonomy_id": tax_id,
        "name_ru": item["name_ru"],
        "name_en": item["name_en"],
        "source_label": source_label,
        "source_field": rule["source_field"],
        "mapping_rule_id": rule["id"],
        "mapping_status": "source_label_mapped",
        "mapping_confidence": "source_label_explicit",
        "expert_review_status": "not_expert_reviewed",
    }
    if rule.get("limitation_note"):
        out["limitation_note"] = rule["limitation_note"]
    if extra:
        out.update(extra)
    return out


def _search(pattern: str, text: str) -> re.Match[str] | None:
    return re.search(pattern, text, flags=re.IGNORECASE | re.DOTALL)


def normal_report_verdict(report: str, policy: dict[str, Any]) -> bool:
    """True when the physician report states the ECG is (probably) normal ("otherwise normal" excluded)."""
    if not report:
        return False
    return any(_search(p, report) for p in policy["normal_report_patterns"])


def _likelihood(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _exclusion_index(exclusions: list[dict[str, Any]]) -> dict[tuple[str, str, str], dict[str, Any]]:
    return {(e["dataset_id"], e["field"], e["label"]): e for e in exclusions}


class _Mapper:
    def __init__(self, meta: dict[str, Any], tax: dict[str, Any], rules: list[dict[str, Any]], policy: dict[str, Any], exclusions: list[dict[str, Any]]):
        self.meta = meta
        self.tax = tax
        self.rules = rules
        self.rid = _rule_index(rules)
        self.by_id = {r["id"]: r for r in rules}
        self.policy = policy
        self.ds = meta["dataset_id"]
        self.excluded = _exclusion_index(exclusions)
        self.normalized: dict[str, dict[str, Any]] = {}
        self.unmapped: list[dict[str, str]] = []
        self.suggested: dict[tuple[str, str], dict[str, str]] = {}

    def add(self, tax_id: str, rule: dict[str, Any], label: str, extra: dict[str, Any] | None = None) -> None:
        if tax_id not in self.tax:
            raise ValueError(f"Mapping rule {rule['id']} references unknown taxonomy id {tax_id}")
        self.normalized.setdefault(tax_id, _entry(self.tax, tax_id, rule, label, extra))

    def suggest(self, tax_ids: list[str], source: str) -> None:
        for tid in tax_ids:
            if tid not in self.tax:
                raise ValueError(f"Suggestion from {source} references unknown taxonomy id {tid}")
            self.suggested.setdefault((tid, source), {"taxonomy_id": tid, "source": source})

    def unmapped_label(self, field: str, label: str, exclusion_label: str | None = None) -> None:
        self.unmapped.append({"field": field, "label": label})
        exclusion = self.excluded.get((self.ds, field, exclusion_label or label))
        if exclusion:
            self.suggest(exclusion.get("suggests_taxonomy_ids", []), f"excluded label {field}={label}")

    def result(self) -> dict[str, Any]:
        answers = set(self.normalized)
        suggested = [s for key, s in sorted(self.suggested.items()) if s["taxonomy_id"] not in answers]
        return {
            "normalized_diagnoses": [self.normalized[k] for k in sorted(self.normalized)],
            "unmapped_raw_labels": sorted(self.unmapped, key=lambda x: (x["field"], x["label"])),
            "label_suggested_taxonomy_ids": suggested,
            "mapping_status": "normalized_with_traceable_rules" if self.normalized else "no_normalized_diagnosis_labels",
        }

    # --- PTB-XL -------------------------------------------------------------------------------
    def map_ptbxl(self) -> None:
        labels = self.meta["labels"]
        scp: dict[str, Any] = labels.get("scp_codes") or {}
        report = labels.get("report") or ""
        stage = (labels.get("infarction_stadium1") or "").strip()
        normal_verdict = normal_report_verdict(report, self.policy)
        confident = float(self.policy["ptbxl_confident_likelihood"])
        unknown = float(self.policy["ptbxl_unknown_likelihood"])
        stage_key = "acute" if stage in ACUTE_STAGES else "scar"

        for code, raw_value in sorted(scp.items()):
            value = _likelihood(raw_value)
            rule = self.rid.get((self.ds, SCP_FIELD, code))
            mi_rule = self.by_id.get(f"ptb-mi-{code}-{stage_key}")
            if mi_rule is not None:
                other = self.by_id.get(f"ptb-mi-{code}-{'scar' if stage_key == 'acute' else 'acute'}")
                if value is not None and value >= confident:
                    for tid in mi_rule["taxonomy_ids"]:
                        self.add(tid, mi_rule, f"{code} ({stage or 'unknown stage'})", {"source_label_field": "labels.scp_codes", "scp_likelihood": value, "infarction_stadium1": stage or None})
                    if stage not in KNOWN_STAGES and other is not None:
                        # Unknown age: the acute-stage topic cannot be called wrong either.
                        self.suggest(other["taxonomy_ids"], f"SCP {code} (infarction stage not stated)")
                    continue
                self.suggest(sorted(set(mi_rule["taxonomy_ids"]) | set(other["taxonomy_ids"] if other else [])), f"SCP {code}:{raw_value} (likelihood_below_100)")
                self.unmapped_label("labels.scp_codes", f"{code}:{raw_value} (likelihood_below_100)")
                continue
            if rule is None:
                if value is not None and value >= confident:
                    self.unmapped_label("labels.scp_codes", code)
                else:
                    self.unmapped_label("labels.scp_codes", f"{code}:{raw_value} (likelihood_below_100)", exclusion_label=code)
                continue
            candidates = list(rule.get("taxonomy_ids", []))
            accepted = value is not None and value >= confident
            via = "likelihood_100"
            if not accepted and value == unknown and rule.get("likelihood_unknown_confirm"):
                if report and _search(rule["likelihood_unknown_confirm"], report):
                    accepted, via = True, "likelihood_unknown_confirmed_by_report"
            if not accepted:
                self.suggest(candidates, f"SCP {code}:{raw_value} (likelihood_below_100)")
                self.unmapped_label("labels.scp_codes", f"{code}:{raw_value} (likelihood_below_100)", exclusion_label=code)
                continue
            if rule.get("resolve_by_report"):
                resolved = [r for r in rule["resolve_by_report"] if report and _search(r["pattern"], report)]
                if not resolved:
                    self.suggest(candidates, f"SCP {code} (subtype not stated by report)")
                    self.unmapped_label("labels.scp_codes", code)
                    continue
                candidates = sorted({tid for r in resolved for tid in r["taxonomy_ids"]})
            for tid in candidates:
                self.add(tid, rule, code, {"source_label_field": "labels.scp_codes", "scp_likelihood": value, "scp_acceptance": via})

        # Extensive anterior infarction is derived from ASMI + ALMI (both confident).
        if float(scp.get("ASMI", 0.0) or 0.0) >= confident and float(scp.get("ALMI", 0.0) or 0.0) >= confident:
            rule_id = "ptb-mi-extensive-anterior-acute" if stage_key == "acute" else "ptb-mi-extensive-anterior-scar"
            combo = self.by_id.get(rule_id)
            if combo:
                self.add(combo["taxonomy_ids"][0], combo, f"ASMI+ALMI ({stage or 'unknown stage'})", {"source_label_field": "labels.scp_codes[100]+infarction_stadium1 (derived combination)", "infarction_stadium1": stage or None})

        basics = set(self.policy["rhythm_basic_topics"])
        for rule in (r for r in self.rules if r["dataset_id"] == self.ds and r["source_field"] == REPORT_FIELD):
            match = _search(rule["source_value"], report) if report else None
            if not match:
                continue
            matched_text = " ".join(match.group(0).split())[:120]
            pathological = [t for t in rule["taxonomy_ids"] if t not in basics]
            if rule.get("role") == "suggest" or (normal_verdict and pathological):
                self.suggest(rule["taxonomy_ids"], f"report phrase: {matched_text}")
                continue
            for tid in rule["taxonomy_ids"]:
                self.add(tid, rule, f"report phrase: {matched_text}", {"source_label_field": "labels.report"})

        for code in (labels.get("ptbxlplus_12sl") or {}).get("statements", []):
            rule = self.rid.get((self.ds, MACHINE_FIELD, code))
            if rule:
                self.suggest(rule["taxonomy_ids"], f"12SL automatic statement: {code}")

        axis = labels.get("heart_axis")
        if axis:
            rule = self.rid.get((self.ds, AXIS_FIELD, str(axis)))
            if rule:
                self.suggest(rule["taxonomy_ids"], f"heart_axis={axis}")

    # --- LUDB ----------------------------------------------------------------------------------
    def map_ludb(self) -> None:
        labels = self.meta["labels"]
        present = {label for values in labels.values() if isinstance(values, list) for label in values}
        for field in ["rhythms", "axis", "conduction", "extrasystoles", "hypertrophies", "pacing", "ischemia", "repolarization", "other"]:
            for label in labels.get(field, []):
                rule = self.rid.get((self.ds, field, label))
                if not rule or present & set(rule.get("unless_labels", [])):
                    self.unmapped_label(f"labels.{field}", label)
                    continue
                for tid in rule["taxonomy_ids"]:
                    self.add(tid, rule, label, {"source_label_field": f"labels.{field}"})
        hyp = set(labels.get("hypertrophies", []))
        if {"Left ventricular hypertrophy", "Right ventricular hypertrophy"} <= hyp:
            combo = self.rid.get((self.ds, "hypertrophies+combined", "Left ventricular hypertrophy + Right ventricular hypertrophy"))
            if combo:
                self.add("DX-080", combo, "Left ventricular hypertrophy + Right ventricular hypertrophy", {"source_label_field": "labels.hypertrophies (derived combination)"})

    def map_chapman(self) -> None:
        for cond in self.meta["labels"].get("conditions", []):
            rule = self.rid.get((self.ds, "labels.conditions[].code", cond["code"]))
            if not rule:
                self.unmapped_label("labels.conditions", f"{cond['code']} {cond['name']}")
                continue
            for tid in rule["taxonomy_ids"]:
                self.add(tid, rule, f"{cond['code']} {cond['name']}", {"source_label_field": "labels.conditions"})

    def map_mitbih(self) -> None:
        meta = self.meta
        if meta.get("annotation_summary", {}).get("beat_count", 0) > 0:
            rule = self.rid.get((self.ds, "annotations[].kind=beat", "any beat annotation"))
            self.add("EXT-19", rule, "MIT-BIH reference beat annotations present", {"source_label_field": "annotations.beats"})
        symbol_counts = meta.get("labels", {}).get("beat_symbol_counts", {})
        for code in sorted(symbol_counts):
            if int(symbol_counts.get(code, 0) or 0) <= 0:
                continue
            rule = self.rid.get((self.ds, "labels.beat_symbol_counts", code))
            if not rule:
                continue
            if rule.get("role") == "suggest":
                self.suggest(rule["taxonomy_ids"], f"MIT-BIH beat annotation {code}")
                continue
            self.add(rule["taxonomy_ids"][0], rule, f"MIT-BIH reference annotation {code} (count={int(symbol_counts[code])})", {"source_label_field": "labels.beat_symbol_counts"})
        for seg in meta.get("labels", {}).get("rhythm_segments", []):
            label = seg.get("rhythm_label")
            rate = seg.get("median_rate_bpm")
            seg_rule = self.rid.get((self.ds, "labels.rhythm_segments", label))
            if seg_rule and seg_rule.get("role") == "suggest":
                self.suggest(seg_rule["taxonomy_ids"], f"MIT-BIH rhythm annotation {label}")
                continue
            if label == "NOD":
                rule = self.rid.get((self.ds, "labels.rhythm_segments", "NOD"))
                if rule:
                    label_text = "MIT-BIH rhythm segment NOD" + (f" (median {rate} bpm)" if rate else "")
                    self.add("DX-021", rule, label_text, {"source_label_field": "labels.rhythm_segments", "rhythm_start_ms": seg.get("start_ms"), "rhythm_end_ms": seg.get("end_ms"), "median_rate_bpm": rate})
            elif label == "IVR" and rate is not None and 50.0 <= float(rate) <= 120.0:
                rule = self.rid.get((self.ds, "labels.rhythm_segments", "IVR"))
                if rule:
                    self.add("DX-031", rule, f"MIT-BIH rhythm segment IVR (median {rate} bpm)", {"source_label_field": "labels.rhythm_segments", "rhythm_start_ms": seg.get("start_ms"), "rhythm_end_ms": seg.get("end_ms"), "median_rate_bpm": rate})

    def map_ecg_fragment(self) -> None:
        for code in self.meta.get("labels", {}).get("source_label_codes", []):
            rule = self.rid.get((self.ds, "labels.source_label_codes[]", code))
            if rule:
                for tid in rule["taxonomy_ids"]:
                    self.add(tid, rule, f"source fragment category {code}", {"source_label_field": "labels.source_label_codes"})

    def map_vfdb(self) -> None:
        for label in self.meta["labels"].get("rhythm_labels", []):
            rule = self.rid.get((self.ds, "rhythm_annotations[].rhythm_label", label))
            if not rule:
                self.unmapped_label("labels.rhythm_labels", label)
                continue
            for tid in rule["taxonomy_ids"]:
                self.add(tid, rule, label, {"source_label_field": "labels.rhythm_labels"})


def map_record(
    meta: dict[str, Any],
    tax: dict[str, Any],
    rules: list[dict[str, Any]],
    policy: dict[str, Any] | None = None,
    exclusions: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    if policy is None:
        policy = read_json(RULES_PATH)["policy_parameters"]
    if exclusions is None:
        exclusions = read_json(EXCLUSIONS_PATH)["exclusions"] if EXCLUSIONS_PATH.exists() else []
    mapper = _Mapper(meta, tax, rules, policy, exclusions)
    handler = {
        "ptb-xl": mapper.map_ptbxl,
        "ludb": mapper.map_ludb,
        "chapman": mapper.map_chapman,
        "mit-bih-arrhythmia": mapper.map_mitbih,
        "ecg-fragment-dangerous-arrhythmia": mapper.map_ecg_fragment,
        "vfdb": mapper.map_vfdb,
    }.get(meta["dataset_id"])
    if handler is not None:  # qtdb: measurement-only records without diagnosis labels
        handler()
    return mapper.result()


def main() -> int:
    ensure_dirs()
    taxonomy_doc = read_json(TAXONOMY_PATH)
    tax = {item["id"]: item for item in taxonomy_doc["items"]}
    rules_doc = read_json(RULES_PATH)
    rules = rules_doc["rules"]
    policy = rules_doc["policy_parameters"]
    exclusions = read_json(EXCLUSIONS_PATH)["exclusions"]
    by_topic: dict[str, list[dict[str, Any]]] = defaultdict(list)
    all_rules_used: set[str] = set()
    count = 0
    for path in sorted(RECORDS_DIR.glob("*.json")):
        meta = read_json(path)
        mapped = map_record(meta, tax, rules, policy, exclusions)
        meta.update(mapped)
        write_json(path, meta)
        for nd in mapped["normalized_diagnoses"]:
            by_topic[nd["taxonomy_id"]].append(
                {
                    "ecg_id": meta["ecg_id"],
                    "dataset_id": meta["dataset_id"],
                    "source_label": nd["source_label"],
                    "mapping_rule_id": nd["mapping_rule_id"],
                    "mapping_confidence": nd["mapping_confidence"],
                }
            )
            all_rules_used.add(nd["mapping_rule_id"])
        count += 1

    summary = {
        "schema_version": "1.0.0",
        "record_count": count,
        "mapped_topic_count": len(by_topic),
        "rules_used": sorted(all_rules_used),
        "by_taxonomy_id": {k: sorted(v, key=lambda x: x["ecg_id"]) for k, v in sorted(by_topic.items())},
    }
    write_json(OUT_SUMMARY, summary)
    print(f"Mapped diagnoses for {count} records across {len(by_topic)} taxonomy topics")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
