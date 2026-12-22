#!/usr/bin/env python3
"""Import selected raw WFDB records into immutable source metadata + raw ADC binaries.

This step uses the upstream `wfdb` package for decoding source files. It keeps
source ADC sample values (no filtering, resampling, scaling or lead reordering)
and records every provenance/diagnostic field needed by downstream steps.
"""
from __future__ import annotations

import ast
import csv
import re
import sys
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import wfdb

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    DATASET_CACHE,
    MEDICAL,
    PUBLIC_DATA,
    ROOT,
    canonical_json_bytes,
    clean_cell,
    ensure_dirs,
    lines,
    prune_stale,
    read_json,
    sha256_bytes,
    sha256_file,
    write_json,
)
from independent_wfdb import parse_header  # metadata parsing only; signal decoding stays with wfdb

SELECTION_PATH = MEDICAL / "datasets" / "selection.json"
MANIFEST_PATH = MEDICAL / "datasets" / "download_manifest.json"
REGISTRY_PATH = MEDICAL / "datasets" / "registry.json"
RECORDS_DIR = MEDICAL / "datasets" / "records"
SIGNAL_DIR = PUBLIC_DATA / "ecg" / "signals"


def _manifest_index() -> dict[str, dict[str, Any]]:
    manifest = read_json(MANIFEST_PATH)
    return {f"{e['dataset']}/{e['path']}": e for e in manifest["files"]}


def _source_files_fingerprint(files: list[dict[str, Any]]) -> str:
    compact = [{"path": f["path"], "sha256": f["sha256"]} for f in sorted(files, key=lambda x: x["path"])]
    return sha256_bytes(canonical_json_bytes(compact))


def _read_raw_record(record_path: Path) -> tuple[np.ndarray, Any]:
    rec = wfdb.rdrecord(str(record_path), physical=False)
    raw = np.asarray(rec.d_signal, dtype=np.int16)
    return raw, rec


def _common_metadata(
    ds_id: str,
    ds: dict[str, Any],
    registry_entry: dict[str, Any],
    rec_sel: dict[str, Any],
    manifest_idx: dict[str, dict[str, Any]],
    hea_rel: str,
) -> dict[str, Any]:
    files: list[dict[str, Any]] = []
    for rel in rec_sel["files"]:
        entry = manifest_idx[f"{ds_id}/{rel}"]
        files.append(
            {
                "path": rel,
                "url": entry["url"],
                "sha256": entry["sha256"],
                "size_bytes": entry["size_bytes"],
            }
        )
    return {
        "schema_version": "1.0.0",
        "ecg_id": rec_sel["ecg_id"],
        "dataset_id": ds_id,
        "dataset_title": ds["title"],
        "dataset_version": ds["version"],
        "dataset_url": registry_entry["url"],
        "dataset_doi": registry_entry["doi"],
        "license": registry_entry["license"],
        "license_url": registry_entry["license_url"],
        "original_id": rec_sel["original_id"],
        "source_record_path": hea_rel[:-4] if hea_rel.endswith(".hea") else hea_rel,
        "source_url": ds["base_url"] + hea_rel,
        "original_files": files,
        "original_files_fingerprint_sha256": _source_files_fingerprint(files),
    }


def _parse_ludb_labels(ludb_csv: Path, original_id: str) -> tuple[dict[str, Any], dict[str, Any]]:
    df = pd.read_csv(ludb_csv, dtype=str, keep_default_na=False)
    rows = df[df["ID"].str.strip() == str(original_id)]
    if len(rows) != 1:
        raise ValueError(f"LUDB row missing/duplicate for ID {original_id}")
    row = rows.iloc[0]
    labels = {
        "rhythms": lines(clean_cell(row.get("Rhythms"))),
        "axis": lines(clean_cell(row.get("Electric axis of the heart"))),
        "conduction": lines(clean_cell(row.get("Conduction abnormalities"))),
        "extrasystoles": lines(clean_cell(row.get("Extrasystolies"))),
        "hypertrophies": lines(clean_cell(row.get("Hypertrophies"))),
        "pacing": lines(clean_cell(row.get("Cardiac pacing"))),
        "ischemia": lines(clean_cell(row.get("Ischemia"))),
        "repolarization": lines(clean_cell(row.get("Non-specific repolarization abnormalities"))),
        "other": lines(clean_cell(row.get("Other states"))),
    }
    metadata = {
        "age": clean_cell(row.get("Age")),
        "sex": clean_cell(row.get("Sex")),
        "patient_id": f"ludb-{original_id}",
    }
    return labels, metadata


def _parse_ptbxl_labels(ptb_csv: Path, original_id: str) -> tuple[dict[str, Any], dict[str, Any]]:
    df = pd.read_csv(ptb_csv, dtype=str, keep_default_na=False)
    rows = df[df["ecg_id"].str.strip() == str(original_id)]
    if len(rows) != 1:
        raise ValueError(f"PTB-XL row missing/duplicate for ecg_id {original_id}")
    row = rows.iloc[0]
    try:
        scp_codes = ast.literal_eval(row["scp_codes"])
    except Exception as exc:
        raise ValueError(f"Invalid scp_codes for PTB-XL {original_id}: {exc}") from exc
    labels = {
        "scp_codes": scp_codes,
        "report": clean_cell(row.get("report")),
        "heart_axis": clean_cell(row.get("heart_axis")),
        "infarction_stadium1": clean_cell(row.get("infarction_stadium1")),
        "infarction_stadium2": clean_cell(row.get("infarction_stadium2")),
        "validated_by_human": clean_cell(row.get("validated_by_human")),
        "second_opinion": clean_cell(row.get("second_opinion")),
        "initial_autogenerated_report": clean_cell(row.get("initial_autogenerated_report")),
        "extra_beats": clean_cell(row.get("extra_beats")),
        "pacemaker": clean_cell(row.get("pacemaker")),
    }
    metadata = {
        "age": clean_cell(row.get("age")),
        "sex": clean_cell(row.get("sex")),
        "height": clean_cell(row.get("height")),
        "weight": clean_cell(row.get("weight")),
        "patient_id": str(int(float(row["patient_id"]))) if clean_cell(row.get("patient_id")) else f"ptbxl-{original_id}",
        "recording_date": clean_cell(row.get("recording_date")),
        "baseline_drift": clean_cell(row.get("baseline_drift")),
        "static_noise": clean_cell(row.get("static_noise")),
        "burst_noise": clean_cell(row.get("burst_noise")),
        "electrodes_problems": clean_cell(row.get("electrodes_problems")),
    }
    return labels, metadata


def _parse_chapman_labels(head_text: str, names_path: Path) -> tuple[dict[str, Any], dict[str, Any]]:
    """Header #Dx codes with names from medical/mappings/chapman_snomed_names.json.

    The dataset's ConditionNames_SNOMED-CT.csv lists only 63 acronyms and repeats some codes under several
    acronyms; the names file covers every code present in the dataset (an unknown code fails the import).
    """
    comments: dict[str, str] = {}
    for line in head_text.splitlines():
        if line.startswith("#") and ":" in line:
            k, v = line[1:].split(":", 1)
            comments[k.strip().lower()] = v.strip()
    code_map = {c["code"]: {"code": c["code"], "acronym": c["acronym"], "name": c["name"]} for c in read_json(names_path)["codes"]}
    codes = [c.strip() for c in comments.get("dx", "").split(",") if c.strip()]
    unknown = [c for c in codes if c not in code_map]
    if unknown:
        raise RuntimeError(f"Chapman SNOMED codes without a name in {names_path.name}: {unknown}")
    conditions = [code_map[c] for c in codes]
    labels = {"snomed_codes": codes, "conditions": conditions}
    metadata = {
        "age": clean_cell(comments.get("age")),
        "sex": clean_cell(comments.get("sex")),
        "rx": clean_cell(comments.get("rx")),
        "hx": clean_cell(comments.get("hx")),
        "sx": clean_cell(comments.get("sx")),
        "patient_id": None,  # filled from original_id in main(); dataset has no separate patient identifier
    }
    return labels, metadata


def _load_ptbxlplus_12sl(path: Path) -> dict[str, dict[str, Any]]:
    """Load auxiliary Marquette 12SL statements indexed by PTB-XL ecg_id."""
    out: dict[str, dict[str, Any]] = {}
    if not path.exists():
        raise FileNotFoundError(f"PTB-XL+ 12SL statements missing: {path}")
    with path.open(encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            eid = clean_cell(row.get("ecg_id"))
            if not eid:
                continue
            try:
                statements = ast.literal_eval(row.get("statements", "[]"))
                statements_ext = ast.literal_eval(row.get("statements_ext", "[]"))
            except Exception as exc:
                raise ValueError(f"Invalid PTB-XL+ 12SL row for ecg_id {eid}: {exc}") from exc
            out[eid] = {
                "source": "PTB-XL+ v1.0.1 labels/12sl_statements.csv (Marquette 12SL automatic statements, not physician labels)",
                "statements": [str(x) for x in statements],
                "statements_ext": [str(x) for x in statements_ext],
            }
    return out


# Rhythm codes in ECG Fragment Database file names: <source record>_<letter>_<code>_<time>s_frag.
FRAGMENT_CATEGORIES = {
    "VTTdP": "Torsades de pointes (VTTdP special-form polymorphic VT/VF fragments)",
    "VF": "Ventricular fibrillation (VF fragments of category 1_Dangerous_VFL_VF)",
    "VTHR": "Ventricular tachycardia, high rate (VTHR fragments of category 3_Threatening_VT)",
}
FRAGMENT_NAME = re.compile(r"^[^_/]+_[A-Za-z]_(?P<code>[A-Za-z]+)_[0-9_]+s_frag\.hea$")


def _parse_fragment_labels(ds_id: str, rec_sel: dict[str, Any], head_text: str) -> tuple[dict[str, Any], dict[str, Any]]:
    folder = rec_sel["files"][0].split("/")[0]
    filename = Path(rec_sel["files"][0]).name
    match = FRAGMENT_NAME.match(filename)
    code = match.group("code") if match else None
    if code not in FRAGMENT_CATEGORIES:
        raise ValueError(f"ECG fragment {filename}: rhythm code {code!r} has no documented category")
    labels = {
        "annotation_source": "Source dataset folder/filename category label; no beat annotations",
        "folder": folder,
        "filename": filename,
        "diagnosis_labels": [FRAGMENT_CATEGORIES[code]],
        "source_label_codes": [code],
    }
    metadata = {
        "header_comments": [line.lstrip("#").strip() for line in head_text.splitlines() if line.startswith("#")],
        "patient_id": None,
    }
    return labels, metadata


def main() -> int:
    ensure_dirs()
    RECORDS_DIR.mkdir(parents=True, exist_ok=True)
    SIGNAL_DIR.mkdir(parents=True, exist_ok=True)
    selection = read_json(SELECTION_PATH)
    registry = {d["id"]: d for d in read_json(REGISTRY_PATH)["datasets"]}
    manifest_idx = _manifest_index()

    # Load shared metadata tables once.
    ludb_csv = DATASET_CACHE / "ludb" / "ludb.csv"
    ptb_csv = DATASET_CACHE / "ptb-xl" / "ptbxl_database.csv"
    # Fail closed: every selected dataset-level file must exist in cache and match the locked manifest.
    for ds_id, ds in selection["datasets"].items():
        for rel in ds.get("dataset_files", []):
            key = f"{ds_id}/{rel}"
            entry = manifest_idx.get(key)
            if not entry:
                raise ValueError(f"Selected dataset file missing from download manifest: {key}")
            cached_file = DATASET_CACHE / ds_id / rel
            if not cached_file.exists():
                raise FileNotFoundError(f"Selected dataset file missing from cache: {cached_file}")
            if sha256_file(cached_file) != entry["sha256"]:
                raise ValueError(f"Selected dataset file checksum mismatch: {key}")
    ptbxlplus_csv = DATASET_CACHE / "ptb-xl-plus" / "labels" / "12sl_statements.csv"
    ptbxlplus_12sl = _load_ptbxlplus_12sl(ptbxlplus_csv) if "ptb-xl-plus" in selection["datasets"] else {}

    count = 0
    for ds_id, ds in selection["datasets"].items():
        reg = registry[ds_id]
        for rec_sel in ds["records"]:
            ecg_id = rec_sel["ecg_id"]
            hea_rel = next(f for f in rec_sel["files"] if f.endswith(".hea"))
            record_path = DATASET_CACHE / ds_id / hea_rel[:-4]
            header_path = DATASET_CACHE / ds_id / hea_rel
            with header_path.open(encoding="utf-8", errors="replace") as fh:
                head_text = fh.read()
            ind_header = parse_header(header_path)
            raw, rec = _read_raw_record(record_path)
            if raw.ndim != 2 or raw.shape[0] != ind_header.n_samples:
                raise ValueError(f"Unexpected raw shape for {ecg_id}: {raw.shape}")
            if raw.shape[1] != ind_header.n_sig:
                raise ValueError(f"Channel count mismatch for {ecg_id}")
            if header_path.stat().st_size > 10**8:
                raise ValueError(f"Unexpectedly large header for {ecg_id}")

            meta = _common_metadata(ds_id, ds, reg, rec_sel, manifest_idx, hea_rel)
            meta.update(
                {
                    "sampling_frequency_hz": float(rec.fs),
                    "n_samples": int(raw.shape[0]),
                    "n_leads": int(raw.shape[1]),
                    "leads": [str(x) for x in rec.sig_name],
                    "units": [str(x) for x in rec.units],
                    "calibration": {
                        "gain_per_mv": [float(x) for x in rec.adc_gain],
                        "baseline": [float(x) for x in rec.baseline],
                        "adc_zero": [int(x) for x in rec.adc_zero],
                        "adc_resolution": [int(x) for x in rec.adc_res],
                    },
                    "source_format": (
                        ind_header.signals[0].fmt
                        + (f"+{ind_header.signals[0].byte_offset}" if ind_header.signals[0].byte_offset else "")
                    ),
                    "source_header_comments": list(ind_header.comments),
                    "duration_seconds": raw.shape[0] / float(rec.fs),
                    "signal": {
                        "file": f"signals/{ecg_id}.bin",
                        "format": "int16_le",
                        "layout": "sample_major_interleaved",
                        "raw_adc": True,
                        "scale_formula": "mV = (raw_adc - baseline) / gain_per_mv",
                        "n_samples": int(raw.shape[0]),
                        "n_leads": int(raw.shape[1]),
                    },
                    "segments": _extract_segments(ds_id, head_text),
                    "transforms": [
                        f"decoded WFDB format {ind_header.signals[0].fmt} into int16 raw ADC values with wfdb",
                        "preserved lead order, sample order, polarity and raw ADC scaling",
                        "no resampling, no filtering, no interpolation, no synthetic leads",
                    ],
                    "annotation_files": _annotation_files(ds_id, rec_sel),
                    "verification_status": "source_verified",
                    "expert_review_status": "not_expert_reviewed",
                    "publish_permission": "allowed_by_dataset_license",
                }
            )

            if ds_id == "ludb":
                labels, metadata = _parse_ludb_labels(ludb_csv, rec_sel["original_id"])
            elif ds_id == "ptb-xl":
                labels, metadata = _parse_ptbxl_labels(ptb_csv, rec_sel["original_id"])
                aux = ptbxlplus_12sl.get(str(rec_sel["original_id"]))
                if aux is not None:
                    labels["ptbxlplus_12sl"] = aux
            elif ds_id == "chapman":
                labels, metadata = _parse_chapman_labels(head_text, MEDICAL / "mappings" / "chapman_snomed_names.json")
            elif ds_id == "mit-bih-arrhythmia":
                labels = {
                    "annotation_source": "atr beat annotations; summary populated by import_annotations.py",
                    "beat_symbols": [],
                }
                metadata = {"header_comments": list(ind_header.comments), "patient_id": f"mitbih-{rec_sel['original_id']}"}
            elif ds_id == "vfdb":
                labels = {
                    "annotation_source": "atr rhythm-change annotations; summary populated by import_annotations.py",
                    "rhythm_labels": [],
                }
                metadata = {"header_comments": list(ind_header.comments), "patient_id": f"vfdb-{rec_sel['original_id']}"}
            elif ds_id == "qtdb":
                labels = {
                    "diagnosis_labels": None,
                    "annotation_source": "q1c manual P/QRS/T delineation + atr beat annotations",
                }
                metadata = {"header_comments": list(ind_header.comments), "patient_id": f"qtdb-{rec_sel['original_id']}"}
            elif ds_id == "ecg-fragment-dangerous-arrhythmia":
                labels, metadata = _parse_fragment_labels(ds_id, rec_sel, head_text)
            else:
                raise ValueError(f"No label parser for dataset {ds_id}")

            if ds_id == "chapman":
                metadata["patient_id"] = f"chapman-{rec_sel['original_id']}"
            meta["labels"] = labels
            meta["metadata"] = metadata

            binary = raw.astype("<i2", copy=False).tobytes(order="C")
            out_bin = SIGNAL_DIR / f"{ecg_id}.bin"
            if out_bin.exists() and out_bin.read_bytes() != binary:
                # deterministic overwrite is fine; report checksum in metadata
                pass
            out_bin.write_bytes(binary)
            meta["prepared_signal"] = {
                "file": f"data/ecg/signals/{ecg_id}.bin",
                "format": "int16_le",
                "layout": "sample_major_interleaved",
                "sha256": sha256_bytes(binary),
                "size_bytes": len(binary),
            }
            meta["prepared_files_fingerprint_sha256"] = sha256_bytes(
                canonical_json_bytes(
                    {
                        "signal_sha256": meta["prepared_signal"]["sha256"],
                        "n_samples": meta["n_samples"],
                        "n_leads": meta["n_leads"],
                        "leads": meta["leads"],
                    }
                )
            )
            write_json(RECORDS_DIR / f"{ecg_id}.json", meta)
            count += 1
            print(f"imported {ecg_id}: {raw.shape[0]}x{raw.shape[1]} @ {rec.fs} Hz, {len(binary)} bytes", flush=True)

    selected = {r["ecg_id"] for ds in selection["datasets"].values() for r in ds["records"]}
    prune_stale(RECORDS_DIR, "*.json", selected)
    prune_stale(SIGNAL_DIR, "*.bin", selected)
    print(f"Imported {count} records")
    return 0


def _annotation_files(ds_id: str, rec_sel: dict[str, Any]) -> list[str]:
    out = []
    for rel in rec_sel["files"]:
        suffix = Path(rel).suffix.lower()
        if suffix in {".atr", ".q1c"} or (ds_id == "ludb" and suffix[1:] in {
            "i", "ii", "iii", "avr", "avl", "avf", "v1", "v2", "v3", "v4", "v5", "v6"
        }):
            out.append(rel)
    return out


def _extract_segments(ds_id: str, head_text: str) -> list[dict[str, Any]] | None:
    # QTDB may contain multiple 5-minute segments; preserve statement if present.
    if ds_id == "qtdb":
        segments = [line for line in head_text.splitlines() if line.startswith("#")]
        return [{"type": "source_header_comment", "text": line.lstrip("#").strip()} for line in segments]
    return None


if __name__ == "__main__":
    raise SystemExit(main())
