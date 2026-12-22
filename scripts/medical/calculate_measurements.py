#!/usr/bin/env python3
"""Calculate independent reference measurements from manual annotations + signal.

The frontend calculation engine is never used as a source of expected values.
Intervals come from manual reference annotation boundaries (LUDB, QTDB) and
amplitudes are computed from the published raw ADC signal calibrated through
source header gain/baseline. MIT-BIH provides annotated beat RR intervals only.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    MEDICAL,
    PUBLIC_DATA,
    REFERENCE_DIR,
    ensure_dirs,
    prune_stale,
    read_json,
    write_json,
)

RECORDS_DIR = MEDICAL / "datasets" / "records"
ANN_DIR = MEDICAL / "annotations"
MEAS_DIR = MEDICAL / "measurements"
INTERVAL_TOLERANCE_MS = 20.0
AMPLITUDE_TOLERANCE_MV = 0.06
# Heart rate: at least three cycles; for 30-minute records the 10 s shown around the case focus.
MIN_HEART_RATE_CYCLES = 3
HEART_RATE_WINDOW_S = 10.0
TOLERANCE_EXPLANATION = (
    "Interval tolerance 20 ms: source boundary resolution <= 4 ms (250 Hz) or 2 ms (500 Hz), "
    "manual annotation uncertainty, and integer-pixel click rounding on the standard 25 mm/s, "
    "4 px/mm display (2 px * 10 ms/px). Amplitude tolerance 0.06 mV: 2 px at 10 mm/mV "
    "(0.025 mV/px each) plus ADC quantization. Tolerances are fixed a priori and not tuned per test."
)


def _load_physical(ecg_id: str, meta: dict[str, Any]) -> np.ndarray:
    raw = np.fromfile(PUBLIC_DATA / "ecg" / meta["signal"]["file"], dtype="<i2")
    raw = raw.reshape(meta["n_samples"], meta["n_leads"])
    gain = np.asarray(meta["calibration"]["gain_per_mv"], dtype=np.float64)
    baseline = np.asarray(meta["calibration"]["baseline"], dtype=np.float64)
    physical = (raw.astype(np.float64) - baseline.reshape(1, -1)) / gain.reshape(1, -1)
    if not np.all(np.isfinite(physical)):
        raise ValueError(f"Non-finite physical values in {ecg_id}")
    return physical


def _wave(beat: dict[str, Any], name: str) -> dict[str, Any] | None:
    if name == "qrs":
        return beat.get("qrs")
    return beat.get(name)


def _measure_wave_beat(
    beat: dict[str, Any],
    prev_beat: dict[str, Any] | None,
    lead_index: int,
    physical: np.ndarray,
    fs: float,
) -> dict[str, Any]:
    qrs = _wave(beat, "qrs")
    p = _wave(beat, "p")
    t = _wave(beat, "t")
    out: dict[str, Any] = {
        "lead": beat["lead"],
        "beat_index": beat["beat_index"],
        "samples": {
            "p_onset": p.get("onset_sample") if p else None,
            "p_peak": p.get("peak_sample") if p else None,
            "p_offset": p.get("offset_sample") if p else None,
            "qrs_onset": qrs.get("onset_sample"),
            "r_peak": qrs.get("peak_sample"),
            "qrs_offset": qrs.get("offset_sample"),
            "t_onset": t.get("onset_sample") if t else None,
            "t_peak": t.get("peak_sample") if t else None,
            "t_offset": t.get("offset_sample") if t else None,
        },
        "times_ms": {
            "p_onset": p.get("onset_ms") if p else None,
            "p_peak": p.get("peak_ms") if p else None,
            "p_offset": p.get("offset_ms") if p else None,
            "qrs_onset": qrs.get("onset_ms"),
            "r_peak": qrs.get("peak_ms"),
            "qrs_offset": qrs.get("offset_ms"),
            "t_onset": t.get("onset_ms") if t else None,
            "t_peak": t.get("peak_ms") if t else None,
            "t_offset": t.get("offset_ms") if t else None,
        },
        "rr_ms": None,
        "rr_source": None,
        "pr_ms": None,
        "qrs_ms": None,
        "qt_ms": None,
        "qtc_bazett_ms": None,
        "qtc_fridericia_ms": None,
        "r_amplitude_mv": None,
        "p_amplitude_mv": None,
    }
    rr_ref = beat.get("rr_reference")
    if rr_ref and rr_ref.get("rr_ms"):
        out["rr_ms"] = float(rr_ref["rr_ms"])
        out["rr_source"] = rr_ref["source"]
    elif prev_beat and prev_beat.get("qrs"):
        prev_r = prev_beat["qrs"]["peak_sample"]
        rr_ms = (qrs["peak_sample"] - prev_r) * 1000.0 / fs
        if rr_ms > 0:
            out["rr_ms"] = round(rr_ms, 3)
            out["rr_source"] = "consecutive manual annotation R peaks in the same lead"
    if p:
        pr_ms = (qrs["onset_sample"] - p["onset_sample"]) * 1000.0 / fs
        if pr_ms > 0:
            out["pr_ms"] = round(pr_ms, 3)
    qrs_ms = (qrs["offset_sample"] - qrs["onset_sample"]) * 1000.0 / fs
    if qrs_ms > 0:
        out["qrs_ms"] = round(qrs_ms, 3)
    if t:
        qt_ms = (t["offset_sample"] - qrs["onset_sample"]) * 1000.0 / fs
        if qt_ms > 0:
            out["qt_ms"] = round(qt_ms, 3)
            if out["rr_ms"]:
                rr_s = out["rr_ms"] / 1000.0
                out["qtc_bazett_ms"] = round(qt_ms / math.sqrt(rr_s), 3)
                out["qtc_fridericia_ms"] = round(qt_ms / (rr_s ** (1.0 / 3.0)), 3)
    # Technical amplitude references relative to QRS onset baseline.
    raw_col = physical[:, lead_index]
    r_val = float(raw_col[qrs["peak_sample"]])
    onset_val = float(raw_col[qrs["onset_sample"]])
    out["r_amplitude_mv"] = round(r_val - onset_val, 4)
    if p:
        out["p_amplitude_mv"] = round(
            float(raw_col[p["peak_sample"]]) - float(raw_col[p["onset_sample"]]), 4
        )
    return out


def _recommended_for_wave_beats(
    ecg_id: str, measurements: list[dict[str, Any]], lead: str
) -> dict[str, Any] | None:
    candidates = [m for m in measurements if m["lead"] == lead]
    if not candidates:
        return None

    def completeness(m: dict[str, Any]) -> int:
        keys = ["rr_ms", "pr_ms", "qrs_ms", "qt_ms", "r_amplitude_mv"]
        return sum(1 for k in keys if m.get(k) is not None)

    def score(m: dict[str, Any]) -> tuple:
        # Prefer complete measurements and beats away from recording edges.
        return (
            -completeness(m),
            abs(m["beat_index"] - 4),
            m["beat_index"],
        )

    best = sorted(candidates, key=score)[0]
    fields = {
        k: best[k]
        for k in ["rr_ms", "pr_ms", "qrs_ms", "qt_ms", "qtc_bazett_ms", "qtc_fridericia_ms", "r_amplitude_mv"]
        if best.get(k) is not None
    }
    return {
        "ecg_id": ecg_id,
        "lead": lead,
        "beat_index": best["beat_index"],
        "samples": best["samples"],
        "times_ms": best["times_ms"],
        "values": fields,
        "available_fields": sorted(fields.keys()),
    }


def _heart_rate(rr_rows: list[dict[str, Any]], lead: str) -> dict[str, Any] | None:
    """Mean heart rate 60000 / mean RR over at least three annotated cycles (plan section 7.3)."""
    values = [float(r["rr_ms"]) for r in rr_rows]
    if len(values) < MIN_HEART_RATE_CYCLES:
        return None
    mean_rr = sum(values) / len(values)
    return {
        "lead": lead,
        "value_bpm": round(60000.0 / mean_rr, 1),
        "mean_rr_ms": round(mean_rr, 3),
        "n_cycles": len(values),
        "rr_spread": round((max(values) - min(values)) / mean_rr, 3),
    }


def _mitbih_window(rows: list[dict[str, Any]], recommended: dict[str, Any], fs: float) -> list[dict[str, Any]]:
    """RR intervals that lie completely inside the 10 s around the reference RR interval of the case."""
    centre = (recommended["start_sample"] + recommended["end_sample"]) / 2.0
    half = HEART_RATE_WINDOW_S / 2.0 * fs
    return [r for r in rows if r["start_sample"] >= centre - half and r["end_sample"] <= centre + half]


def _measure_ludb_or_qtdb(meta: dict[str, Any], ann: dict[str, Any]) -> dict[str, Any]:
    ecg_id = meta["ecg_id"]
    physical = _load_physical(ecg_id, meta)
    fs = float(meta["sampling_frequency_hz"])
    leads = meta["leads"]
    beats_by_lead: dict[str, list[dict[str, Any]]] = {}
    for b in ann.get("beats", []):
        beats_by_lead.setdefault(b["lead"], []).append(b)
    all_measurements: list[dict[str, Any]] = []
    for lead, beats in sorted(beats_by_lead.items()):
        if lead not in leads:
            raise ValueError(f"{ecg_id}: annotation lead {lead} missing from signal leads")
        lead_index = leads.index(lead)
        beats_sorted = sorted(beats, key=lambda x: x["beat_index"])
        for i, beat in enumerate(beats_sorted):
            prev_beat = beats_sorted[i - 1] if i > 0 else None
            m = _measure_wave_beat(beat, prev_beat, lead_index, physical, fs)
            # Only publish rows with at least one valid measurement; keep invalid detected by absence.
            if any(m[k] is not None for k in ["rr_ms", "pr_ms", "qrs_ms", "qt_ms", "r_amplitude_mv"]):
                all_measurements.append(m)
    # Choose reference lead: LUDB lead II when available; QTDB annotation lead.
    preferred_lead = None
    for candidate in ["ii", "II", leads[0]]:
        if candidate in beats_by_lead:
            preferred_lead = candidate
            break
    recommended = _recommended_for_wave_beats(ecg_id, all_measurements, preferred_lead) if preferred_lead else None
    rr_rows = [m for m in all_measurements if m["lead"] == preferred_lead and m["rr_ms"]]
    return {
        "schema_version": "1.0.0",
        "ecg_id": ecg_id,
        "dataset_id": meta["dataset_id"],
        "available": True,
        "source_annotation_file": f"medical/annotations/{ecg_id}.json",
        "method": "deterministic derivation from manual reference annotation samples and published raw signal",
        "formulas": {
            "rr_ms": "(current R peak sample - previous R peak sample) * 1000 / fs",
            "pr_ms": "(QRS onset sample - P onset sample) * 1000 / fs",
            "qrs_ms": "(QRS offset sample - QRS onset sample) * 1000 / fs",
            "qt_ms": "(T offset sample - QRS onset sample) * 1000 / fs",
            "qtc_bazett_ms": "QT / sqrt(RR_previous_in_seconds)",
            "qtc_fridericia_ms": "QT / cbrt(RR_previous_in_seconds)",
            "r_amplitude_mv": "physical_mV(R peak) - physical_mV(QRS onset) in same lead",
            "heart_rate": "60000 / mean RR of all annotated cycles of the preferred lead (at least 3)",
        },
        "tolerance": {
            "interval_ms": INTERVAL_TOLERANCE_MS,
            "amplitude_mv": AMPLITUDE_TOLERANCE_MV,
            "justification": TOLERANCE_EXPLANATION,
        },
        "preferred_lead": preferred_lead,
        "recommended": recommended,
        "heart_rate": _heart_rate(rr_rows, preferred_lead) if preferred_lead else None,
        "beats": all_measurements,
        "limitations": [
            "Reference intervals are measured from manual source annotations, not automatic diagnosis rules.",
            "Only annotated waves/leads are present; QT is not corrected when U-wave fusion is ambiguous and QTc is informational.",
            "R-wave amplitude is a technical peak-to-QRS-onset measure, not a diagnostic voltage criterion by itself.",
        ],
        "verification_status": "source_verified",
    }


def _measure_mitbih(meta: dict[str, Any], ann: dict[str, Any]) -> dict[str, Any]:
    ecg_id = meta["ecg_id"]
    fs = float(meta["sampling_frequency_hz"])
    beats = [b for b in ann.get("beats", []) if b.get("lead") is None]
    rows: list[dict[str, Any]] = []
    for i in range(1, len(beats)):
        a, b = beats[i - 1], beats[i]
        rr_ms = (b["sample"] - a["sample"]) * 1000.0 / fs
        if rr_ms <= 0:
            continue
        rows.append(
            {
                "lead": meta["leads"][0],
                "beat_index": i,
                "start_sample": a["sample"],
                "end_sample": b["sample"],
                "rr_ms": round(rr_ms, 3),
                "hr_bpm": round(60000.0 / rr_ms, 3),
                "start_symbol": a["symbol"],
                "end_symbol": b["symbol"],
            }
        )
    # Pick a normal-to-normal RR near the middle of the strip when possible.
    preferred = [r for r in rows if r["start_symbol"] == "N" and r["end_symbol"] == "N"] or rows
    mid = len(preferred) // 2
    recommended = preferred[mid] if preferred else None
    return {
        "schema_version": "1.0.0",
        "ecg_id": ecg_id,
        "dataset_id": meta["dataset_id"],
        "available": True,
        "source_annotation_file": f"medical/annotations/{ecg_id}.json",
        "method": "RR reference derived from consecutive MIT-BIH .atr beat annotation samples",
        "formulas": {
            "rr_ms": "(next annotated beat sample - current annotated beat sample) * 1000 / fs",
            "hr_bpm": "60000 / rr_ms",
            "heart_rate": "60000 / mean RR of the cycles inside 10 s around the recommended RR interval (at least 3)",
        },
        "tolerance": {
            "interval_ms": INTERVAL_TOLERANCE_MS,
            "amplitude_mv": AMPLITUDE_TOLERANCE_MV,
            "justification": TOLERANCE_EXPLANATION,
        },
        "preferred_lead": meta["leads"][0],
        "recommended": recommended,
        "heart_rate": _heart_rate(_mitbih_window(rows, recommended, fs), meta["leads"][0]) if recommended else None,
        "beats": rows,
        "limitations": [
            "Only beat annotations are available; P/QRS/T durations and amplitudes have no source reference delineation for this record.",
            "RR intervals include beats annotated as non-normal unless filtered by symbol; case tasks identify the exact beat indices/labels.",
        ],
        "verification_status": "source_verified",
    }


def main() -> int:
    ensure_dirs()
    MEAS_DIR.mkdir(parents=True, exist_ok=True)
    REFERENCE_DIR.mkdir(parents=True, exist_ok=True)
    all_reference: dict[str, Any] = {}
    for record_path in sorted(RECORDS_DIR.glob("*.json")):
        meta = read_json(record_path)
        ecg_id = meta["ecg_id"]
        ann_path = ANN_DIR / f"{ecg_id}.json"
        ann = read_json(ann_path) if ann_path.exists() else {"beats": [], "available": False}
        if meta["dataset_id"] in {"ludb", "qtdb"} and ann.get("available"):
            doc = _measure_ludb_or_qtdb(meta, ann)
        elif meta["dataset_id"] == "mit-bih-arrhythmia" and ann.get("available"):
            doc = _measure_mitbih(meta, ann)
        else:
            doc = {
                "schema_version": "1.0.0",
                "ecg_id": ecg_id,
                "dataset_id": meta["dataset_id"],
                "available": False,
                "reason": "No beat-level reference annotations are provided by this dataset; no medical measurements are invented.",
                "source_annotation_file": None,
                "method": None,
                "formulas": {},
                "tolerance": {"interval_ms": INTERVAL_TOLERANCE_MS, "amplitude_mv": AMPLITUDE_TOLERANCE_MV, "justification": TOLERANCE_EXPLANATION},
                "preferred_lead": None,
                "recommended": None,
                "heart_rate": None,
                "beats": [],
                "limitations": ["No reference interval/amplitude values available for automated comparison."],
                "verification_status": "source_verified_no_measurements_available",
            }
        write_json(MEAS_DIR / f"{ecg_id}.json", doc)
        all_reference[ecg_id] = {
            "dataset_id": meta["dataset_id"],
            "available": doc["available"],
            "tolerance": doc["tolerance"],
            "recommended": doc.get("recommended"),
            "source_annotation_file": doc.get("source_annotation_file"),
            "limitations": doc.get("limitations", []),
            "reason": doc.get("reason"),
        }
        print(f"measurements {ecg_id}: {len(doc.get('beats', []))} beats, recommended={'yes' if doc.get('recommended') else 'no'}")
    prune_stale(MEAS_DIR, "*.json", all_reference)
    write_json(
        REFERENCE_DIR / "reference_measurements.json",
        {
            "schema_version": "1.0.0",
            "note": "Independent reference measurements generated by scripts/medical/calculate_measurements.py from source manual annotations and raw ADC signals; never from frontend code.",
            "records": all_reference,
        },
    )
    print(f"Wrote measurements for {len(all_reference)} records")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
