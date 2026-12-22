#!/usr/bin/env python3
"""Publish browser-facing ECG metadata and verify published binary checksums.

Signals are already raw little-endian int16 interleaved samples from
import_datasets.py. This step does not alter signal data; it verifies the
binary checksum/length and writes deterministic public metadata/index files.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    MEDICAL,
    PUBLIC_DATA,
    ensure_dirs,
    prune_stale,
    read_json,
    sha256_bytes,
    sha256_file,
    write_json,
)

RECORDS_DIR = MEDICAL / "datasets" / "records"
PUB_ECG = PUBLIC_DATA / "ecg"
PUB_RECORDS = PUB_ECG / "records"


def browser_record(meta: dict) -> dict:
    return {
        "schema_version": "1.0.0",
        "ecg_id": meta["ecg_id"],
        "dataset_id": meta["dataset_id"],
        "dataset_title": meta["dataset_title"],
        "dataset_version": meta["dataset_version"],
        "dataset_url": meta["dataset_url"],
        "dataset_doi": meta["dataset_doi"],
        "original_id": meta["original_id"],
        "source_url": meta["source_url"],
        "original_files_fingerprint_sha256": meta["original_files_fingerprint_sha256"],
        "prepared_signal_sha256": meta["prepared_signal"]["sha256"],
        "prepared_files_fingerprint_sha256": meta["prepared_files_fingerprint_sha256"],
        "sampling_frequency_hz": meta["sampling_frequency_hz"],
        "duration_seconds": meta["duration_seconds"],
        "n_samples": meta["n_samples"],
        "n_leads": meta["n_leads"],
        "leads": meta["leads"],
        "units": meta["units"],
        "calibration": meta["calibration"],
        "source_format": meta["source_format"],
        "signal": meta["signal"],
        "labels": meta["labels"],
        "normalized_diagnoses": meta.get("normalized_diagnoses", []),
        "unmapped_raw_labels": meta.get("unmapped_raw_labels", []),
        "metadata": meta["metadata"],
        "segments": meta.get("segments"),
        "transforms": meta["transforms"],
        "annotation_files": meta.get("annotation_files", []),
        "license": meta["license"],
        "license_url": meta["license_url"],
        "verification_status": meta["verification_status"],
        "expert_review_status": meta["expert_review_status"],
        "publish_permission": meta["publish_permission"],
    }


def main() -> int:
    ensure_dirs()
    PUB_RECORDS.mkdir(parents=True, exist_ok=True)
    files = sorted(RECORDS_DIR.glob("*.json"))
    if not files:
        raise SystemExit("No imported medical records found; run import_datasets.py first")
    index_records = []
    for path in files:
        meta = read_json(path)
        ecg_id = meta["ecg_id"]
        bin_path = PUBLIC_DATA / "ecg" / meta["signal"]["file"]
        if not bin_path.exists():
            raise SystemExit(f"Missing published binary for {ecg_id}: {bin_path}")
        actual_sha = sha256_file(bin_path)
        if actual_sha != meta["prepared_signal"]["sha256"]:
            raise SystemExit(f"Prepared binary checksum mismatch for {ecg_id}")
        expected_bytes = meta["n_samples"] * meta["n_leads"] * 2
        if bin_path.stat().st_size != expected_bytes:
            raise SystemExit(f"Prepared binary size mismatch for {ecg_id}")
        # Validate every published sample is finite int16 (implicitly true for int16)
        # and preserve explicit NaN/Inf check in validators on physical values.
        pub = browser_record(meta)
        write_json(PUB_RECORDS / f"{ecg_id}.json", pub)
        index_records.append(
            {
                "ecg_id": ecg_id,
                "dataset_id": meta["dataset_id"],
                "dataset_version": meta["dataset_version"],
                "original_id": meta["original_id"],
                "title": f"{meta['dataset_id']} #{meta['original_id']}",
                "n_leads": meta["n_leads"],
                "leads": meta["leads"],
                "sampling_frequency_hz": meta["sampling_frequency_hz"],
                "duration_seconds": meta["duration_seconds"],
                "n_samples": meta["n_samples"],
                "has_annotations": bool(meta.get("annotation_files")),
                "source_format": meta["source_format"],
                "license": meta["license"],
                "prepared_signal_sha256": meta["prepared_signal"]["sha256"],
                "record_path": f"records/{ecg_id}.json",
                "signal_path": meta["signal"]["file"],
            }
        )
    index = {
        "schema_version": "1.0.0",
        "signal_format": {
            "encoding": "int16_le",
            "layout": "sample_major_interleaved",
            "scale_formula": "mV = (raw_adc - baseline) / gain_per_mv",
            "byte_order": "little",
        },
        "records": index_records,
    }
    prune_stale(PUB_RECORDS, "*.json", {p.stem for p in files})
    write_json(PUB_ECG / "index.json", index)
    report = {
        "schema_version": "1.0.0",
        "record_count": len(index_records),
        "index_sha256": sha256_bytes((PUB_ECG / "index.json").read_bytes()),
        "total_signal_bytes": sum(r["n_samples"] * r["n_leads"] * 2 for r in index_records),
        "datasets": sorted({r["dataset_id"] for r in index_records}),
    }
    write_json(MEDICAL / "datasets" / "normalization_report.json", report)
    print(f"Published {len(index_records)} ECG metadata files; {report['total_signal_bytes'] / 1024 / 1024:.2f} MiB signals")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
