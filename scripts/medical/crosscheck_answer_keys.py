#!/usr/bin/env python3
"""Automated consistency check of answer keys against independent measurements.

This is NOT expert review and never sets expert_reviewed. It looks for correct answers that the
record's own measurements clearly contradict, using thresholds from medical/criteria/criteria.json
(each traceable to claims) and the rules and guard bands in medical/review/crosscheck_rules.json.

Measurers (independent of the physician label):
  * PTB-XL: PTB-XL+ 1.0.1 global features of two algorithms, GE 12SL and Uni-G (University of
    Glasgow), files .cache/datasets/ptb-xl-plus/features/*.csv. ECGdeli global features are not
    used: they are maxima over leads (PRi_max, QRSd_max, QTci_max, RRi_max) and differ from 12SL and
    Uni-G by a median of 68-120 ms, so they do not measure the same quantity;
  * every 10-60 s record: this script's own measurements on the published raw signal. Heart rate
    from R peaks of two different detectors (wfdb XQRS and GQRS); QRS peak-to-peak amplitude and
    frontal QRS axis (net QRS in I and aVF) around XQRS peaks count as ONE measurer ("signal");
  * LUDB, QTDB: manual delineation of the dataset (heart rate from the annotated R peaks of one
    lead; PR, QRS, QTc of the reference beat in tests/reference/reference_measurements.json;
    LUDB frontal axis from the net QRS area between the annotated QRS onset and offset in I and aVF).

A correct answer is "contradicted" only when at least two measurers place the value beyond the
criterion threshold by more than the guard band; one measurer gives a "single_source" note;
measurers on both sides give "inconclusive". A parameter is used only when the median pairwise
difference between measurers does not exceed its guard band; the 95th percentile is reported too,
so the check never claims more precision than it has.

Outputs: medical/review/answer_key_crosscheck.json and medical/reports/answer_key_crosscheck.md.
"""
from __future__ import annotations

import csv
import math
import sys
from itertools import combinations
from pathlib import Path
from typing import Any

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from answer_key_rules import correct_and_wrong  # noqa: E402
from common import ROOT, read_json, write_json  # noqa: E402

RULES_REL = Path("medical/review/crosscheck_rules.json")
OUT_JSON_REL = Path("medical/review/answer_key_crosscheck.json")
OUT_MD_REL = Path("medical/reports/answer_key_crosscheck.md")
FEATURES_REL = Path(".cache/datasets/ptb-xl-plus/features")
LIMB = ["I", "II", "III", "aVR", "aVL", "aVF"]
PRECORDIAL = ["V1", "V2", "V3", "V4", "V5", "V6"]
FEATURE_FILES = {"12sl": "12sl_features.csv", "unig": "unig_features.csv"}
MEASURER_NAMES = {
    "12sl": "PTB-XL+: алгоритм GE 12SL",
    "unig": "PTB-XL+: алгоритм Uni-G (Глазго)",
    "manual": "ручная разметка из набора данных",
    "signal": "сигнал: амплитуда и ось по комплексам (детектор XQRS)",
    "xqrs": "сигнал: ЧСС по детектору XQRS",
    "gqrs": "сигнал: ЧСС по детектору GQRS",
}
MIN_BEATS = 4
MAX_SIGNAL_SECONDS = 60.0


def _float(value: Any) -> float | None:
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


# ----------------------------------------------------------------------------- PTB-XL+ features
def load_ptbxl_features(ptb_ids: set[int], root: Path = ROOT) -> dict[str, dict[int, dict[str, float]]]:
    wanted = {"HR__Global", "RR_Mean_Global", "PR_Int_Global", "QRS_Dur_Global", "QT_IntFridericia_Global",
              "QT_IntFramingham_Global", "QRS_AxisFront_Global"} | {f"QRS_AmpPP_{lead}" for lead in LIMB + PRECORDIAL}
    out: dict[str, dict[int, dict[str, float]]] = {}
    for name, fname in FEATURE_FILES.items():
        path = root / FEATURES_REL / fname
        if not path.exists():
            raise SystemExit(f"missing {path}: run scripts/medical/download_datasets.py")
        rows: dict[int, dict[str, float]] = {}
        with path.open(newline="", encoding="utf-8") as fh:
            for row in csv.DictReader(fh):
                eid = int(float(row["ecg_id"]))
                if eid not in ptb_ids:
                    continue
                rows[eid] = {k: v for k in wanted if k in row and (v := _float(row[k])) is not None}
        out[name] = rows
    return out


def ptbxl_measurements(features: dict[str, dict[int, dict[str, float]]], eid: int) -> dict[str, dict[str, float]]:
    per: dict[str, dict[str, float]] = {}
    for name, rows in features.items():
        f = rows.get(eid)
        if not f:
            continue
        m: dict[str, float] = {}
        if "HR__Global" in f:
            m["heart_rate"] = f["HR__Global"]
        elif f.get("RR_Mean_Global"):
            m["heart_rate"] = 60000.0 / f["RR_Mean_Global"]
        for key, param in (("PR_Int_Global", "pr_interval"), ("QRS_Dur_Global", "qrs_duration"), ("QRS_AxisFront_Global", "qrs_axis")):
            if f.get(key):
                m[param] = f[key]
        qtc = f.get("QT_IntFridericia_Global") or f.get("QT_IntFramingham_Global")
        if qtc:
            m["qtc"] = qtc
        limb = [f[f"QRS_AmpPP_{lead}"] for lead in LIMB if f.get(f"QRS_AmpPP_{lead}")]
        prec = [f[f"QRS_AmpPP_{lead}"] for lead in PRECORDIAL if f.get(f"QRS_AmpPP_{lead}")]
        if len(limb) == len(LIMB):
            m["qrs_amplitude_limb"] = max(abs(v) for v in limb)
        if len(prec) == len(PRECORDIAL):
            m["qrs_amplitude_precordial"] = max(abs(v) for v in prec)
        if m:
            per[name] = m
    return per


# ----------------------------------------------------------------------------- own signal measurements
def load_signal_mv(record: dict[str, Any], root: Path = ROOT) -> np.ndarray:
    raw = np.frombuffer((root / "public" / "data" / "ecg" / "signals" / f"{record['ecg_id']}.bin").read_bytes(), dtype="<i2")
    n_leads = len(record["leads"])
    sig = raw.reshape(-1, n_leads).astype(float)
    cal = record["calibration"]
    gain = np.asarray(cal["gain_per_mv"], dtype=float)
    zero = np.asarray(cal.get("adc_zero") or [0] * n_leads, dtype=float)
    base = np.asarray(cal.get("baseline") or [0] * n_leads, dtype=float)
    return (sig - zero - base) / gain


def _lead_index(leads: list[str], name: str) -> int | None:
    low = [x.lower() for x in leads]
    return low.index(name.lower()) if name.lower() in low else None


def _hr(peaks: np.ndarray, fs: float) -> float | None:
    if len(peaks) < MIN_BEATS:
        return None
    rr = np.diff(np.sort(peaks)) / fs
    rr = rr[(rr > 0.25) & (rr < 3.0)]
    return float(60.0 / rr.mean()) if len(rr) >= MIN_BEATS - 1 else None


def _qrs_pp(sig: np.ndarray, peaks: np.ndarray, fs: float, idx: int) -> float | None:
    half = int(round(0.08 * fs))
    vals = [np.ptp(sig[p - half:p + half, idx]) for p in peaks if p - half >= 0 and p + half <= len(sig)]
    return float(np.median(vals)) if len(vals) >= MIN_BEATS - 1 else None


def _net_qrs(sig: np.ndarray, peaks: np.ndarray, fs: float, idx: int) -> float | None:
    half, pre0, pre1 = int(round(0.06 * fs)), int(round(0.12 * fs)), int(round(0.08 * fs))
    vals = []
    for p in peaks:
        if p - pre0 < 0 or p + half > len(sig):
            continue
        baseline = float(np.median(sig[p - pre0:p - pre1, idx]))
        seg = sig[p - half:p + half, idx] - baseline
        vals.append(float(seg.max() + seg.min()))
    return float(np.median(vals)) if len(vals) >= MIN_BEATS - 1 else None


def signal_measurements(record: dict[str, Any], root: Path = ROOT) -> dict[str, dict[str, float]]:
    import wfdb.processing as wp

    if record["duration_seconds"] > MAX_SIGNAL_SECONDS:
        return {}
    fs = float(record["sampling_frequency_hz"])
    sig = load_signal_mv(record, root)
    leads = record["leads"]
    ref = _lead_index(leads, "II")
    if ref is None:
        ref = 0
    detectors = {
        "xqrs": lambda x: wp.xqrs_detect(sig=x, fs=fs, verbose=False),
        "gqrs": lambda x: wp.gqrs_detect(sig=x, fs=fs),
    }
    out: dict[str, dict[str, float]] = {}
    peaks_by: dict[str, np.ndarray] = {}
    for name, detect in detectors.items():
        try:
            peaks_by[name] = np.asarray(detect(sig[:, ref]), dtype=int)
        except Exception:  # a detector failure is reported as "no measurement", never as a value
            continue
        hr = _hr(peaks_by[name], fs)
        if hr is not None:
            out[name] = {"heart_rate": hr}
    peaks = peaks_by.get("xqrs")
    if peaks is None or len(peaks) < MIN_BEATS:
        return out
    m: dict[str, float] = {}
    idx = {lead: _lead_index(leads, lead) for lead in LIMB + PRECORDIAL}
    if all(idx[lead] is not None for lead in LIMB):
        limb = [_qrs_pp(sig, peaks, fs, idx[lead]) for lead in LIMB]
        if all(v is not None for v in limb):
            m["qrs_amplitude_limb"] = max(limb)
        net_i, net_avf = _net_qrs(sig, peaks, fs, idx["I"]), _net_qrs(sig, peaks, fs, idx["aVF"])
        if net_i is not None and net_avf is not None and (abs(net_i) + abs(net_avf)) > 0.05:
            m["qrs_axis"] = math.degrees(math.atan2(net_avf, net_i))
    if all(idx[lead] is not None for lead in PRECORDIAL):
        prec = [_qrs_pp(sig, peaks, fs, idx[lead]) for lead in PRECORDIAL]
        if all(v is not None for v in prec):
            m["qrs_amplitude_precordial"] = max(prec)
    if m:
        out["signal"] = m
    return out


def _manual_axis(record: dict[str, Any], beats: list[dict[str, Any]], root: Path = ROOT) -> float | None:
    """Frontal axis from the net QRS area between the annotated QRS onset and offset in I and aVF."""
    sig = load_signal_mv(record, root)
    fs = float(record["sampling_frequency_hz"])
    area: dict[str, float] = {}
    for lead in ("i", "avf"):
        idx = _lead_index(record["leads"], lead)
        vals = []
        for b in beats:
            q = b.get("qrs")
            if idx is None or str(b.get("lead")).lower() != lead or not q or q["offset_sample"] <= q["onset_sample"]:
                continue
            seg = sig[q["onset_sample"]:q["offset_sample"] + 1, idx] - sig[q["onset_sample"], idx]
            vals.append(float(seg.sum()) / fs)
        if len(vals) >= MIN_BEATS - 1:
            area[lead] = float(np.median(vals))
    if len(area) < 2 or abs(area["i"]) + abs(area["avf"]) < 1e-3:
        return None
    return math.degrees(math.atan2(area["avf"], area["i"]))


def manual_measurements(record: dict[str, Any], reference: dict[str, Any], root: Path = ROOT) -> dict[str, float]:
    m: dict[str, float] = {}
    if record["dataset_id"] not in {"ludb", "qtdb"}:
        return m
    ann_path = root / "medical" / "annotations" / f"{record['ecg_id']}.json"
    if ann_path.exists():
        ann = read_json(ann_path)
        beats = [b for b in ann.get("beats") or [] if b.get("r_peak_sample") is not None]
        leads = sorted({str(b.get("lead")) for b in beats})
        lead = "ii" if "ii" in leads else (leads[0] if leads else None)
        peaks = sorted({int(b["r_peak_sample"]) for b in beats if str(b.get("lead")) == lead})
        fs = float(record["sampling_frequency_hz"])
        hr = _hr(np.asarray(peaks), fs) if record["duration_seconds"] <= MAX_SIGNAL_SECONDS else None
        if hr is not None:
            m["heart_rate"] = hr
        axis = _manual_axis(record, beats, root) if record["dataset_id"] == "ludb" else None
        if axis is not None:
            m["qrs_axis"] = axis
    rec = (reference or {}).get("recommended") or {}
    values = rec.get("values") or {}
    for key, param in (("pr_ms", "pr_interval"), ("qrs_ms", "qrs_duration"), ("qtc_fridericia_ms", "qtc")):
        if _float(values.get(key)) is not None:
            m[param] = float(values[key])
    return m


# ----------------------------------------------------------------------------- verdicts
def _violates(param: str, crit: dict[str, Any], value: float, guard: float) -> bool | None:
    """True: value contradicts the criterion beyond the guard band; False: it does not; None: cannot judge."""
    thr = _float(crit.get("threshold"))
    if thr is None:
        return None
    if crit.get("unit") == "mm":  # amplitude criteria in mm at 10 mm/mV
        thr = thr / 10.0
    op = str(crit.get("operator"))
    if param == "qrs_axis" and value < -90:
        return None  # north-west axis: neither rule can judge it
    if op in ("<", "<="):
        return value >= thr + guard
    if op in (">", ">="):
        return value <= thr - guard
    return None


def classify(verdicts: dict[str, bool | None], enabled: bool = True) -> str:
    """Status of one correct answer from per-measurer verdicts (True = beyond threshold + guard band)."""
    judged = [v for v in verdicts.values() if v is not None]
    if not enabled:
        return "parameter_disabled"
    if not judged:
        return "not_measured"
    if all(judged):
        return "contradicted" if len(judged) >= 2 else "single_source"
    return "inconclusive" if any(judged) else "consistent"


def guard_validation(all_values: dict[str, list[dict[str, float]]], params: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for param, cfg in params.items():
        diffs: list[float] = []
        for per_record in all_values.get(param, []):
            for a, b in combinations(sorted(per_record), 2):
                d = abs(per_record[a] - per_record[b])
                if param == "qrs_axis":
                    d = min(d, 360 - d)
                diffs.append(d)
        p95 = float(np.percentile(diffs, 95)) if diffs else None
        median = float(np.median(diffs)) if diffs else None
        enabled = median is not None and len(diffs) >= 10 and median <= cfg["guard"]
        out[param] = {"guard": cfg["guard"], "unit": cfg["unit"], "pairwise_differences": len(diffs),
                      "median_pairwise_difference": None if median is None else round(median, 3),
                      "p95_pairwise_difference": None if p95 is None else round(p95, 3), "enabled": bool(enabled)}
    return out


def crosscheck_cases(cases: list[dict[str, Any]], root: Path = ROOT) -> dict[str, Any]:
    """Check the correct answers of the given cases; returns the report document (nothing is written)."""
    rules_doc = read_json(root / RULES_REL)
    criteria = {c["criterion_id"]: c for c in read_json(root / "medical" / "criteria" / "criteria.json")["criteria"]}
    references = read_json(root / "tests" / "reference" / "reference_measurements.json")["records"]
    records = {c["ecg_id"]: read_json(root / "medical" / "datasets" / "records" / f"{c['ecg_id']}.json") for c in cases}

    ptb_ids = {int(r["original_id"]) for r in records.values() if r["dataset_id"] == "ptb-xl"}
    features = load_ptbxl_features(ptb_ids, root) if ptb_ids else {}

    measured: dict[str, dict[str, dict[str, float]]] = {}
    for ecg_id, rec in sorted(records.items()):
        per: dict[str, dict[str, float]] = {}
        if rec["dataset_id"] == "ptb-xl":
            per.update(ptbxl_measurements(features, int(rec["original_id"])))
        per.update(signal_measurements(rec, root))
        manual = manual_measurements(rec, references.get(ecg_id, {}), root)
        if manual:
            per["manual"] = manual
        measured[ecg_id] = per

    # values[param] -> list of {measurer: value} per record, for guard-band validation
    values: dict[str, list[dict[str, float]]] = {}
    for per in measured.values():
        by_param: dict[str, dict[str, float]] = {}
        for measurer, m in per.items():
            for param, v in m.items():
                by_param.setdefault(param, {})[measurer] = v
        for param, mv in by_param.items():
            if len(mv) >= 2:
                values.setdefault(param, []).append(mv)
    validation = guard_validation(values, rules_doc["parameters"])

    results: list[dict[str, Any]] = []
    for case in sorted(cases, key=lambda c: c["case_id"]):
        correct, _ = correct_and_wrong(case)
        per = measured.get(case["ecg_id"], {})
        for rule in rules_doc["rules"]:
            if rule["taxonomy_id"] not in correct:
                continue
            param, crit = rule["parameter"], criteria[rule["criterion_id"]]
            guard = rules_doc["parameters"][param]["guard"]
            vals = {name: round(m[param], 3) for name, m in sorted(per.items()) if param in m}
            verdicts = {name: _violates(param, crit, v, guard) for name, v in vals.items()}
            status = classify(verdicts, validation[param]["enabled"])
            results.append({
                "case_id": case["case_id"], "display_number": case.get("display_number"), "ecg_id": case["ecg_id"],
                "taxonomy_id": rule["taxonomy_id"], "criterion_id": rule["criterion_id"], "parameter": param,
                "threshold": {"operator": crit["operator"], "value": crit["threshold"], "unit": crit["unit"], "claim_ids": crit["claim_ids"]},
                "guard": guard, "values": vals, "status": status,
            })

    counts: dict[str, int] = {}
    for r in results:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    doc = {
        "schema_version": "1.0.0",
        "generated_by": "scripts/medical/crosscheck_answer_keys.py",
        "disclaimer": "Автоматическая сверка ключей ответов с измерениями. Не является экспертной проверкой; ключи ответов не меняет.",
        "measurers": MEASURER_NAMES,
        "guard_validation": validation,
        "counts": dict(sorted(counts.items())),
        "checked_answers": len(results),
        "results": results,
    }
    return doc


def write_reports(doc: dict[str, Any], root: Path = ROOT) -> None:
    write_json(root / OUT_JSON_REL, doc)
    (root / OUT_MD_REL).parent.mkdir(parents=True, exist_ok=True)
    (root / OUT_MD_REL).write_text(render_markdown(doc), encoding="utf-8")
    print(f"crosscheck: {doc['checked_answers']} answers checked; " + ", ".join(f"{k} {v}" for k, v in doc["counts"].items()))


def contradicted_case_ids(doc: dict[str, Any]) -> set[str]:
    return {r["case_id"] for r in doc["results"] if r["status"] == "contradicted"}


PARAM_RU = {
    "heart_rate": ("ЧСС", "уд/мин"),
    "pr_interval": ("интервал PQ", "мс"),
    "qrs_duration": ("длительность QRS", "мс"),
    "qtc": ("корригированный QT", "мс"),
    "qrs_axis": ("электрическая ось QRS", "°"),
    "qrs_amplitude_limb": ("наибольшая амплитуда QRS в отведениях от конечностей", "мВ"),
    "qrs_amplitude_precordial": ("наибольшая амплитуда QRS в грудных отведениях", "мВ"),
}
OP_RU = {"<": "меньше", "<=": "не больше", ">": "больше", ">=": "не меньше"}


def review_note_sentences(doc: dict[str, Any], case_id: str, topic_names: dict[str, str]) -> list[str]:
    """Russian sentences for the case's review note: which answer the measurements contradict and how."""
    out = []
    for r in doc["results"]:
        if r["case_id"] != case_id or r["status"] != "contradicted":
            continue
        name, unit = PARAM_RU[r["parameter"]]
        t = r["threshold"]
        thr = t["value"] / 10.0 if t["unit"] == "mm" else t["value"]
        vals = ", ".join(f"{round(v):d}" if unit != "мВ" else f"{v:.2f}".replace(".", ",") for v in r["values"].values())
        thr_txt = f"{thr:g}".replace(".", ",")
        out.append(
            f"Автоматическая сверка (не экспертная проверка): ответ «{topic_names.get(r['taxonomy_id'], r['taxonomy_id'])}» "
            f"противоречит измерениям записи — {name} {vals} {unit} по {len(r['values'])} независимым измерителям, "
            f"а критерий темы требует значение {OP_RU.get(t['operator'], t['operator'])} {thr_txt} {unit}."
        )
    return out


def main() -> int:
    cases = read_json(ROOT / "medical" / "cases" / "cases.json")["cases"]
    write_reports(crosscheck_cases(cases))
    return 0


STATUS_RU = {
    "contradicted": "противоречие (≥ 2 измерителя)",
    "single_source": "расхождение по одному измерителю",
    "inconclusive": "измерители расходятся",
    "consistent": "согласуется",
    "not_measured": "нет измерений",
    "parameter_disabled": "параметр отключён",
}


def render_markdown(doc: dict[str, Any]) -> str:
    lines = [
        "# Автоматическая сверка ключей ответов",
        "",
        "> " + doc["disclaimer"] + " Пороги — из `medical/criteria/criteria.json` (со ссылками на утверждения),",
        "> защитные зазоры и правила — `medical/review/crosscheck_rules.json`. Генерирует `scripts/medical/crosscheck_answer_keys.py`.",
        "",
        "## Итог",
        "",
        f"Проверено правильных ответов: {doc['checked_answers']}.",
        "",
        "| Статус | Число |",
        "| --- | --- |",
    ]
    for k, v in doc["counts"].items():
        lines.append(f"| {STATUS_RU.get(k, k)} | {v} |")
    lines += ["", "## Точность измерителей", "", "| Параметр | Зазор | Пар сравнений | Медиана расхождения | 95-й перцентиль | Используется |", "| --- | --- | --- | --- | --- | --- |"]
    for p, v in doc["guard_validation"].items():
        lines.append(f"| {p} | {v['guard']} {v['unit']} | {v['pairwise_differences']} | {v['median_pairwise_difference']} | {v['p95_pairwise_difference']} | {'да' if v['enabled'] else 'нет'} |")
    flagged = [r for r in doc["results"] if r["status"] in ("contradicted", "single_source", "inconclusive")]
    lines += ["", "## Ответы для проверки экспертом", ""]
    if not flagged:
        lines.append("Нет.")
    else:
        lines += ["| Случай | Тема | Критерий | Порог | Измерения | Статус |", "| --- | --- | --- | --- | --- | --- |"]
        for r in flagged:
            t = r["threshold"]
            vals = "; ".join(f"{doc['measurers'].get(k, k)}: {v}" for k, v in r["values"].items())
            lines.append(f"| ЭКГ № {r['display_number']:03d} (`{r['case_id']}`) | {r['taxonomy_id']} | {r['criterion_id']} | "
                         f"{t['operator']} {t['value']} {t['unit']} (зазор {r['guard']}) | {vals} | {STATUS_RU[r['status']]} |")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    raise SystemExit(main())
