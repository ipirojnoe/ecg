#!/usr/bin/env python3
"""Import source annotations into normalized, time-resolved JSON.

- LUDB: manual P/QRS/T onsets, peaks, offsets per lead.
- QTDB: q1c manual P/QRS/T delineations (reference signal 0).
- MIT-BIH: beat and rhythm annotations from .atr.
- VFDB: rhythm-change aux_note annotations from .atr.
- PTB-XL / Chapman: labels only, no beat annotations (explicit empty artifact).

No automatic detectors or AI-generated annotations are added.
"""
from __future__ import annotations

import sys
import warnings
from bisect import bisect_left
from collections import Counter
from pathlib import Path
from typing import Any

import wfdb

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    DATASET_CACHE,
    MEDICAL,
    PUBLIC_DATA,
    ensure_dirs,
    prune_stale,
    read_json,
    sha256_bytes,
    sha256_file,
    write_json,
)

warnings.filterwarnings("ignore", category=DeprecationWarning)

SELECTION_PATH = MEDICAL / "datasets" / "selection.json"
RECORDS_DIR = MEDICAL / "datasets" / "records"
ANN_DIR = MEDICAL / "annotations"
PUB_ANN_DIR = PUBLIC_DATA / "ecg" / "annotations"
LUDB_LEAD_EXTS = ["i", "ii", "iii", "avr", "avl", "avf", "v1", "v2", "v3", "v4", "v5", "v6"]
BEAT_SYMBOLS = {
    "N": "Normal beat",
    "L": "Left bundle branch block beat",
    "R": "Right bundle branch block beat",
    "B": "Bundle branch block beat (unspecified)",
    "A": "Atrial premature beat",
    "a": "Aberrant atrial premature beat",
    "J": "Nodal (junctional) premature beat",
    "S": "Supraventricular premature beat",
    "V": "Premature ventricular contraction",
    "r": "R-on-T premature ventricular contraction",
    "F": "Fusion of ventricular and normal beat",
    "e": "Atrial escape beat",
    "j": "Nodal (junctional) escape beat",
    "E": "Ventricular escape beat",
    "/": "Paced beat",
    "f": "Fusion of paced and normal beat",
    "Q": "Unclassifiable beat",
    "?": "Beat not classified during learning",
    "n": "Supraventricular escape beat",
}


def _clean_aux(note: str | None) -> str:
    if not note:
        return ""
    return note.replace("\x00", "").strip()


def _parse_wave_groups(
    ann: wfdb.Annotation, fs: float
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Parse LUDB/QTDB style '(' <peak marker> ')' groups into wave objects.

    Some source LUDB annotation files contain a few malformed parenthesis
    groupings (e.g. peak before '(' or an empty '()' pair). Such groups are
    not guessed or repaired: they are recorded in `anomalies` and excluded from
    normalized wave markers/measurements so that no boundary is fabricated.
    """
    groups: list[dict[str, Any]] = []
    anomalies: list[dict[str, Any]] = []
    samples = [int(x) for x in ann.sample]
    symbols = list(ann.symbol)
    i = 0
    while i < len(samples):
        if symbols[i] != "(":
            if symbols[i] in {"p", "N", "t", "u", ")"}:
                anomalies.append({"index": i, "sample": samples[i], "symbols": symbols[i], "reason": "marker outside balanced wave group"})
            i += 1
            continue
        start = i
        j = start + 1
        peaks: list[int] = []
        nested = False
        while j < len(symbols) and symbols[j] != ")":
            if symbols[j] == "(":
                nested = True
            if symbols[j] in {"p", "N", "t", "u"}:
                peaks.append(j)
            j += 1
        if j >= len(symbols) or symbols[j] != ")":
            anomalies.append({"index": start, "sample": samples[start], "symbols": symbols[start], "reason": "unterminated wave group"})
            break
        if nested or len(peaks) != 1:
            anomalies.append(
                {
                    "index": start,
                    "sample": samples[start],
                    "symbols": "".join(symbols[start : j + 1]),
                    "reason": "nested or empty/multi-peak wave group",
                }
            )
            i = j + 1
            continue
        peak_idx = peaks[0]
        marker = symbols[peak_idx]
        wave = {"p": "P", "N": "QRS", "t": "T", "u": "U"}[marker]
        onset_sample = samples[start]
        peak_sample = samples[peak_idx]
        offset_sample = samples[j]
        if not (0 <= onset_sample <= peak_sample <= offset_sample):
            anomalies.append(
                {
                    "index": start,
                    "sample": samples[start],
                    "symbols": "".join(symbols[start : j + 1]),
                    "reason": "non-monotonic or out-of-range group",
                }
            )
            i = j + 1
            continue
        groups.append(
            {
                "wave": wave,
                "onset_sample": onset_sample,
                "peak_sample": peak_sample,
                "offset_sample": offset_sample,
                "onset_ms": round(onset_sample * 1000.0 / fs, 6),
                "peak_ms": round(peak_sample * 1000.0 / fs, 6),
                "offset_ms": round(offset_sample * 1000.0 / fs, 6),
            }
        )
        i = j + 1
    groups.sort(key=lambda g: (g["onset_sample"], g["offset_sample"], g["wave"]))
    return groups, anomalies


def _parse_qtdb_groups(ann: wfdb.Annotation, fs: float) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Parse QTDB q1c annotations where ann.num identifies wave type.

    q1c format per beat: '(' p ')' '(' N ')' t ')' where num=0 marks P
    onset/offset, num=1 marks QRS onset/offset, and num=2 marks T offset.
    T onset is not present in q1c and is left None rather than invented.
    """
    samples = [int(x) for x in ann.sample]
    symbols = list(ann.symbol)
    nums = [int(x) for x in getattr(ann, "num", [0] * len(samples))]
    groups: list[dict[str, Any]] = []
    anomalies: list[dict[str, Any]] = []
    # Collect boundary markers by wave index from num.
    opens: dict[int, list[int]] = {0: [], 1: []}
    closes: dict[int, list[int]] = {0: [], 1: [], 2: []}
    for idx, (sym, num) in enumerate(zip(symbols, nums)):
        if sym == "(" and num in opens:
            opens[num].append(samples[idx])
        elif sym == ")" and num in closes:
            closes[num].append(samples[idx])
    peaks = [(samples[i], symbols[i]) for i in range(len(samples)) if symbols[i] in {"p", "N", "t"}]
    used_offsets: set[tuple[int, int]] = set()
    for peak_idx, (peak_sample, marker) in enumerate(peaks):
        wave = {"p": "P", "N": "QRS", "t": "T"}[marker]
        if wave == "P":
            onsets = [s for s in opens[0] if s <= peak_sample]
            offsets = [s for s in closes[0] if s >= peak_sample]
            onset = onsets[-1] if onsets else None
            offset = offsets[0] if offsets else None
        elif wave == "QRS":
            onsets = [s for s in opens[1] if s <= peak_sample]
            offsets = [s for s in closes[1] if s >= peak_sample]
            onset = onsets[-1] if onsets else None
            offset = offsets[0] if offsets else None
        else:
            onset = None  # T onset is not annotated in q1c
            offsets = [s for s in closes[2] if s >= peak_sample]
            offset = offsets[0] if offsets else None
        if peak_sample < 0 or peak_sample >= ann.sample.max() + 1:
            anomalies.append({"sample": peak_sample, "symbol": marker, "reason": "out of range"})
            continue
        groups.append(
            {
                "wave": wave,
                "onset_sample": onset,
                "peak_sample": peak_sample,
                "offset_sample": offset,
                "onset_ms": round(onset * 1000.0 / fs, 6) if onset is not None else None,
                "peak_ms": round(peak_sample * 1000.0 / fs, 6),
                "offset_ms": round(offset * 1000.0 / fs, 6) if offset is not None else None,
            }
        )
    groups.sort(key=lambda g: (g["peak_sample"], g["wave"]))
    return groups, anomalies


def _build_lead_beats(
    ecg_id: str,
    lead: str,
    groups: list[dict[str, Any]],
    fs: float,
    n_samples: int,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    for g in groups:
        marks = [g.get("onset_sample"), g.get("peak_sample"), g.get("offset_sample")]
        for v in marks:
            if v is not None and not (0 <= v < n_samples):
                raise ValueError(f"{ecg_id}/{lead}: annotation outside record bounds")
        known = [v for v in marks if v is not None]
        if known != sorted(known):
            raise ValueError(f"{ecg_id}/{lead}: non-monotonic annotation group")
    qrs_groups = [g for g in groups if g["wave"] == "QRS" and g.get("onset_sample") is not None and g.get("offset_sample") is not None]
    p_groups = [g for g in groups if g["wave"] == "P" and g.get("onset_sample") is not None and g.get("offset_sample") is not None]
    t_groups = [g for g in groups if g["wave"] == "T" and g.get("offset_sample") is not None]
    beats: list[dict[str, Any]] = []
    events: list[dict[str, Any]] = []
    for idx, qrs in enumerate(qrs_groups):
        prev_qrs_offset = qrs_groups[idx - 1]["offset_sample"] if idx > 0 else -1
        next_qrs_onset = qrs_groups[idx + 1]["onset_sample"] if idx + 1 < len(qrs_groups) else n_samples
        preceding_p = [
            p
            for p in p_groups
            if p["offset_sample"] <= qrs["onset_sample"]
            and p["onset_sample"] >= max(0, prev_qrs_offset)
        ]
        p = preceding_p[-1] if preceding_p else None
        following_t = [
            t
            for t in t_groups
            if t["peak_sample"] >= qrs["offset_sample"] and t["peak_sample"] < next_qrs_onset
        ]
        t = following_t[0] if following_t else None
        beat: dict[str, Any] = {
            "lead": lead,
            "beat_index": idx,
            "qrs": qrs,
            "p": p,
            "t": t,
            "r_peak_sample": qrs["peak_sample"],
            "r_peak_time_ms": qrs["peak_ms"],
        }
        beats.append(beat)
        for wave_name in ("P", "QRS", "T"):
            g = {"P": p, "QRS": qrs, "T": t}[wave_name]
            if g is None:
                continue
            for kind, sample_key, time_key in (
                ("onset", "onset_sample", "onset_ms"),
                ("peak", "peak_sample", "peak_ms"),
                ("offset", "offset_sample", "offset_ms"),
            ):
                if g.get(sample_key) is None:
                    continue
                events.append(
                    {
                        "lead": lead,
                        "beat_index": idx,
                        "wave": wave_name,
                        "kind": kind,
                        "sample": g[sample_key],
                        "time_ms": g[time_key],
                        "marker": {"P": "p", "QRS": "N", "T": "t"}[wave_name],
                    }
                )
    events.sort(key=lambda e: (e["sample"], e["beat_index"], e["wave"], e["kind"]))
    return beats, events


def _import_ludb(ecg_id: str, ds_cache: Path, original_id: str, meta: dict[str, Any]) -> dict[str, Any]:
    record_path = ds_cache / "data" / original_id
    fs = float(meta["sampling_frequency_hz"])
    n_samples = int(meta["n_samples"])
    beats: list[dict[str, Any]] = []
    events: list[dict[str, Any]] = []
    lead_counts: dict[str, int] = {}
    annotation_files = {}
    anomalies_by_lead: dict[str, list[dict[str, Any]]] = {}
    for lead in LUDB_LEAD_EXTS:
        ann_path = ds_cache / "data" / f"{original_id}.{lead}"
        if not ann_path.exists():
            raise FileNotFoundError(ann_path)
        annotation_files[f"data/{original_id}.{lead}"] = sha256_file(ann_path)
        ann = wfdb.rdann(str(record_path), lead)
        groups, anomalies = _parse_wave_groups(ann, fs)
        if anomalies:
            anomalies_by_lead[lead] = anomalies
        lead_beats, lead_events = _build_lead_beats(ecg_id, lead, groups, fs, n_samples)
        beats.extend(lead_beats)
        events.extend(lead_events)
        lead_counts[lead] = len(lead_beats)
    events.sort(key=lambda e: (e["lead"], e["sample"], e["beat_index"], e["wave"], e["kind"]))
    return {
        "schema_version": "1.0.0",
        "ecg_id": ecg_id,
        "dataset_id": "ludb",
        "available": True,
        "annotation_source": "LUDB manual delineation files (.i ... .v6), one annotator per lead",
        "annotator": "certified cardiologists, independent manual inspection per lead (per LUDB documentation)",
        "reference_time_axis": "samples at source sampling frequency; time_ms = sample * 1000 / fs",
        "sampling_frequency_hz": fs,
        "n_samples": n_samples,
        "lead_scope": "per_lead",
        "events": events,
        "beats": beats,
        "rhythm_annotations": [],
        "summary": {
            "beat_count_by_lead": lead_counts,
            "event_count": len(events),
            "annotation_file_sha256s": annotation_files,
        },
        "quality_notes": {
            "malformed_groups_skipped_by_lead": anomalies_by_lead,
            "skipped_group_count": sum(len(v) for v in anomalies_by_lead.values()),
            "policy": "Malformed source parenthesis groups are reported and skipped; boundaries are never guessed or repaired.",
        },
        "limits": [
            "Manual boundaries are independent per lead and can differ between leads.",
            "Only supplied annotated waves are represented; no automatic detection or U-wave annotation is added.",
            "A small number of malformed source groups (if reported in quality_notes) are excluded rather than repaired.",
        ],
        "verification_status": "source_verified",
    }


def _import_qtdb(ecg_id: str, ds_cache: Path, original_id: str, meta: dict[str, Any]) -> dict[str, Any]:
    record_path = ds_cache / original_id
    fs = float(meta["sampling_frequency_hz"])
    n_samples = int(meta["n_samples"])
    q1c_path = ds_cache / f"{original_id}.q1c"
    atr_path = ds_cache / f"{original_id}.atr"
    ann = wfdb.rdann(str(record_path), "q1c")
    groups, anomalies = _parse_qtdb_groups(ann, fs)
    lead = meta["leads"][0]
    beats, events = _build_lead_beats(ecg_id, lead, groups, fs, n_samples)
    atr = wfdb.rdann(str(record_path), "atr")
    atr_counts = Counter(atr.symbol)
    atr_beat_samples = sorted(
        int(s) for s, sym in zip(atr.sample, atr.symbol) if str(sym) in BEAT_SYMBOLS
    )
    for beat in beats:
        qrs_peak = beat["qrs"]["peak_sample"]
        if not atr_beat_samples:
            continue
        pos = bisect_left(atr_beat_samples, qrs_peak)
        candidates = [i for i in (pos - 1, pos) if 0 <= i < len(atr_beat_samples)]
        best_i = min(candidates, key=lambda i: abs(atr_beat_samples[i] - qrs_peak))
        if abs(atr_beat_samples[best_i] - qrs_peak) <= 50 and best_i > 0:
            rr_ms = (atr_beat_samples[best_i] - atr_beat_samples[best_i - 1]) * 1000.0 / fs
            beat["rr_reference"] = {
                "rr_ms": round(rr_ms, 3),
                "source": "nearest consecutive qtdb .atr beat annotations around the q1c annotated beat",
                "atr_previous_sample": atr_beat_samples[best_i - 1],
                "atr_current_sample": atr_beat_samples[best_i],
                "q1c_qrs_peak_sample": qrs_peak,
            }
        else:
            beat["rr_reference"] = None
    return {
        "schema_version": "1.0.0",
        "ecg_id": ecg_id,
        "dataset_id": "qtdb",
        "available": True,
        "annotation_source": "QTDB q1c manual reference boundaries (annotator 1, second pass)",
        "annotator": "annotator 1, second-pass manual P/QRS/T delineation",
        "reference_time_axis": "samples at 250 Hz; time_ms = sample * 1000 / fs",
        "sampling_frequency_hz": fs,
        "n_samples": n_samples,
        "lead_scope": f"reference_lead_0:{lead}",
        "events": events,
        "beats": beats,
        "rhythm_annotations": [],
        "summary": {
            "beat_count_by_lead": {lead: len(beats)},
            "event_count": len(events),
            "atr_symbol_counts": dict(sorted(atr_counts.items())),
            "annotation_file_sha256s": {
                f"{original_id}.q1c": sha256_file(q1c_path),
                f"{original_id}.atr": sha256_file(atr_path),
            },
        },
        "quality_notes": {
            "malformed_groups_skipped": anomalies,
            "skipped_group_count": len(anomalies),
            "policy": "Malformed source parenthesis groups are reported and skipped; boundaries are never guessed or repaired.",
        },
        "limits": [
            "QTDB annotations are record-level manual reference boundaries; the app displays them on signal 0 only and does not claim per-lead simultaneous boundaries for signal 1.",
            "Not every beat has all waves annotated; missing P/T waves are left absent rather than inferred.",
        ],
        "verification_status": "source_verified",
    }


def _import_mitbih(ecg_id: str, ds_cache: Path, original_id: str, meta: dict[str, Any]) -> dict[str, Any]:
    record_path = ds_cache / original_id
    fs = float(meta["sampling_frequency_hz"])
    n_samples = int(meta["n_samples"])
    ann = wfdb.rdann(str(record_path), "atr")
    events = []
    beats = []
    symbol_counts = Counter()
    for sample, symbol, subtype, chan, num, aux in zip(
        ann.sample, ann.symbol, ann.subtype, ann.chan, ann.num, ann.aux_note
    ):
        sample_i = int(sample)
        if not (0 <= sample_i < n_samples):
            raise ValueError(f"{ecg_id}: annotation sample outside record: {sample_i}")
        symbol = str(symbol)
        symbol_counts[symbol] += 1
        is_beat = symbol in BEAT_SYMBOLS
        ev = {
            "sample": sample_i,
            "time_ms": round(sample_i * 1000.0 / fs, 6),
            "symbol": symbol,
            "kind": "beat" if is_beat else "rhythm_or_comment",
            "description": BEAT_SYMBOLS.get(symbol, "Non-beat WFDB annotation"),
            "subtype": int(subtype),
            "chan": int(chan),
            "num": int(num),
            "aux_note": _clean_aux(str(aux)) if aux is not None else "",
        }
        events.append(ev)
        if is_beat:
            beats.append(
                {
                    "beat_index": len(beats),
                    "lead": None,
                    "beat_scope": "record_level_beat_annotation",
                    "sample": sample_i,
                    "time_ms": ev["time_ms"],
                    "symbol": symbol,
                    "description": ev["description"],
                }
            )
    events.sort(key=lambda e: (e["sample"], e["symbol"]))
    rhythm_events = [
        ev for ev in events
        if ev["symbol"] == "+" and (ev.get("aux_note") or "").strip().startswith("(")
    ]
    rhythm_annotations = []
    for i, ev in enumerate(rhythm_events):
        end_sample = rhythm_events[i + 1]["sample"] if i + 1 < len(rhythm_events) else n_samples
        label = (ev.get("aux_note") or "").strip().strip("()").strip()
        seg_beats = [b["sample"] for b in beats if ev["sample"] <= b["sample"] < end_sample]
        rate = None
        if len(seg_beats) >= 3:
            rr = [(seg_beats[j] - seg_beats[j - 1]) / fs for j in range(1, len(seg_beats))]
            rr_sorted = sorted(rr)
            median_rr = rr_sorted[len(rr_sorted) // 2]
            if median_rr > 0:
                rate = round(60.0 / median_rr, 3)
        rhythm_annotations.append(
            {
                "start_sample": ev["sample"],
                "end_sample": end_sample,
                "start_ms": ev["time_ms"],
                "end_ms": round(end_sample * 1000.0 / fs, 6),
                "rhythm_label": label,
                "aux_note_raw": ev.get("aux_note", ""),
                "beat_count": len(seg_beats),
                "median_rate_bpm": rate,
                "rate_method": "median adjacent annotated-beat RR within segment" if rate is not None else None,
            }
        )
    return {
        "schema_version": "1.0.0",
        "ecg_id": ecg_id,
        "dataset_id": "mit-bih-arrhythmia",
        "available": True,
        "annotation_source": "MIT-BIH .atr reference beat annotations",
        "annotator": "MIT-BIH reference annotations as distributed on PhysioNet",
        "reference_time_axis": "WFDB samples at 360 Hz; time_ms = sample * 1000 / fs",
        "sampling_frequency_hz": fs,
        "n_samples": n_samples,
        "lead_scope": "record_level",
        "events": events,
        "beats": beats,
        "rhythm_annotations": rhythm_annotations,
        "rhythm_labels_present": sorted({seg["rhythm_label"] for seg in rhythm_annotations}),
        "summary": {
            "beat_count": len(beats),
            "event_count": len(events),
            "rhythm_segment_count": len(rhythm_annotations),
            "symbol_counts": dict(sorted(symbol_counts.items())),
            "annotation_file_sha256s": {f"{original_id}.atr": sha256_file(ds_cache / f"{original_id}.atr")},
        },
        "limits": [
            "MIT-BIH beat symbols encode beat annotations, not an overall clinical diagnosis; no mono/polymorphic PVC subtype is inferred.",
            "Beat annotations are record-level and displayed on both channels without claiming separate per-channel detection.",
        ],
        "verification_status": "source_verified",
        "beat_symbols_present": sorted(BEAT_SYMBOLS[s] for s in symbol_counts if s in BEAT_SYMBOLS),
        "beat_symbol_counts": {s: int(symbol_counts.get(s, 0)) for s in BEAT_SYMBOLS if symbol_counts.get(s)},
    }


def _import_vfdb(ecg_id: str, ds_cache: Path, original_id: str, meta: dict[str, Any]) -> dict[str, Any]:
    record_path = ds_cache / original_id
    fs = float(meta["sampling_frequency_hz"])
    n_samples = int(meta["n_samples"])
    ann = wfdb.rdann(str(record_path), "atr")
    events = []
    for sample, symbol, aux in zip(ann.sample, ann.symbol, ann.aux_note):
        sample_i = int(sample)
        if not (0 <= sample_i < n_samples):
            raise ValueError(f"{ecg_id}: rhythm annotation outside record: {sample_i}")
        aux_clean = _clean_aux(str(aux) if aux is not None else "")
        label = aux_clean.strip("()").strip()
        events.append(
            {
                "sample": sample_i,
                "time_ms": round(sample_i * 1000.0 / fs, 6),
                "symbol": str(symbol),
                "rhythm_label": label,
                "aux_note_raw": aux_clean,
            }
        )
    events.sort(key=lambda e: e["sample"])
    segments = []
    for i, ev in enumerate(events):
        end_sample = events[i + 1]["sample"] if i + 1 < len(events) else n_samples
        segments.append(
            {
                "start_sample": ev["sample"],
                "end_sample": end_sample,
                "start_ms": ev["time_ms"],
                "end_ms": round(end_sample * 1000.0 / fs, 6),
                "rhythm_label": ev["rhythm_label"],
            }
        )
    labels = sorted({e["rhythm_label"] for e in events})
    return {
        "schema_version": "1.0.0",
        "ecg_id": ecg_id,
        "dataset_id": "vfdb",
        "available": True,
        "annotation_source": "VFDB .atr rhythm-change annotations (aux_note)",
        "annotator": "VFDB reference rhythm annotations as distributed on PhysioNet",
        "reference_time_axis": "WFDB samples at 250 Hz; time_ms = sample * 1000 / fs",
        "sampling_frequency_hz": fs,
        "n_samples": n_samples,
        "lead_scope": "record_level",
        "events": events,
        "beats": [],
        "rhythm_annotations": segments,
        "summary": {
            "rhythm_labels": labels,
            "event_count": len(events),
            "segment_count": len(segments),
            "annotation_file_sha256s": {f"{original_id}.atr": sha256_file(ds_cache / f"{original_id}.atr")},
        },
        "limits": [
            "NOISE and N labels are preserved as source rhythm states; only explicit VF/VT labels are mapped to diagnosis topics.",
            "The prefix before the first rhythm annotation is unannotated and is not assigned a label.",
        ],
        "verification_status": "source_verified",
        "rhythm_labels_present": labels,
    }


def _empty_annotation(ecg_id: str, dataset_id: str) -> dict[str, Any]:
    return {
        "schema_version": "1.0.0",
        "ecg_id": ecg_id,
        "dataset_id": dataset_id,
        "available": False,
        "annotation_source": "none: dataset provides labels only, no beat-level annotations",
        "annotator": None,
        "sampling_frequency_hz": None,
        "n_samples": None,
        "lead_scope": None,
        "events": [],
        "beats": [],
        "rhythm_annotations": [],
        "summary": {"event_count": 0, "beat_count": 0},
        "limits": ["No reference interval or waveform-marker measurements are available for this record."],
        "verification_status": "source_verified_no_annotations_provided",
    }


def main() -> int:
    ensure_dirs()
    ANN_DIR.mkdir(parents=True, exist_ok=True)
    PUB_ANN_DIR.mkdir(parents=True, exist_ok=True)
    selection = read_json(SELECTION_PATH)
    ds_cache = DATASET_CACHE
    count = 0
    for ds_id, ds in selection["datasets"].items():
        for rec_sel in ds["records"]:
            ecg_id = rec_sel["ecg_id"]
            meta = read_json(RECORDS_DIR / f"{ecg_id}.json")
            original_id = rec_sel["original_id"]
            if ds_id == "ludb":
                ann_doc = _import_ludb(ecg_id, ds_cache / "ludb", original_id, meta)
            elif ds_id == "qtdb":
                ann_doc = _import_qtdb(ecg_id, ds_cache / "qtdb", original_id, meta)
            elif ds_id == "mit-bih-arrhythmia":
                ann_doc = _import_mitbih(ecg_id, ds_cache / "mit-bih-arrhythmia", original_id, meta)
            elif ds_id == "vfdb":
                ann_doc = _import_vfdb(ecg_id, ds_cache / "vfdb", original_id, meta)
            else:
                ann_doc = _empty_annotation(ecg_id, ds_id)

            ann_doc["source_files"] = meta.get("annotation_files", [])
            out_path = ANN_DIR / f"{ecg_id}.json"
            write_json(out_path, ann_doc)
            pub_doc = {
                k: v
                for k, v in ann_doc.items()
                if k not in {"summary"} or k == "summary"
            }
            write_json(PUB_ANN_DIR / f"{ecg_id}.json", pub_doc)

            # Update record-level annotation summary and raw annotation-derived labels.
            meta["annotation_summary"] = {
                "available": ann_doc["available"],
                "annotation_file": f"annotations/{ecg_id}.json",
                "annotation_source": ann_doc["annotation_source"],
                "event_count": len(ann_doc.get("events", [])),
                "beat_count": len(ann_doc.get("beats", [])),
                "beat_symbols_present": ann_doc.get("beat_symbols_present", []),
                "beat_symbol_counts": ann_doc.get("beat_symbol_counts", {}),
                "rhythm_labels_present": ann_doc.get("rhythm_labels_present", []),
            }
            if ds_id == "mit-bih-arrhythmia":
                meta["labels"] = {
                    "annotation_source": "MIT-BIH .atr beat and rhythm annotations (reference annotations)",
                    "beat_symbols": ann_doc.get("beat_symbols_present", []),
                    "beat_symbol_counts": ann_doc.get("beat_symbol_counts", {}),
                    "rhythm_labels": ann_doc.get("rhythm_labels_present", []),
                    "rhythm_segments": ann_doc.get("rhythm_annotations", []),
                }
            elif ds_id == "vfdb":
                meta["labels"] = {
                    "annotation_source": "VFDB .atr rhythm-change annotations",
                    "rhythm_labels": ann_doc.get("rhythm_labels_present", []),
                }
            write_json(RECORDS_DIR / f"{ecg_id}.json", meta)
            count += 1
            print(f"annotations {ecg_id}: events={len(ann_doc.get('events', []))} beats={len(ann_doc.get('beats', []))}", flush=True)
    selected = {r["ecg_id"] for ds in selection["datasets"].values() for r in ds["records"]}
    prune_stale(ANN_DIR, "*.json", selected)
    prune_stale(PUB_ANN_DIR, "*.json", selected)
    print(f"Imported annotations for {count} records")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
