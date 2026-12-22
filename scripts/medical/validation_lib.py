"""Core validation functions used by scripts/medical/validate_*.py and pytest.

All validators are fail-closed: missing artifacts or unverifiable references are errors.
They accept an explicit repository root so negative fixture tests can mutate a copy.
"""
from __future__ import annotations

import json
import math
import re
from bisect import bisect_left
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import numpy as np
import wfdb

from common import (
    ROOT,
    canonical_json_bytes,
    normalize_text,
    read_json,
    sanitize_browser_value,
    sha256_bytes,
    sha256_file,
    sample_to_time_ms,
)
from answer_key_rules import NULL_OPTION_ID, answer_key_findings, expected_review_state, unwaived
from build_protocol import ProtocolBuilder
from clinical_context import build_clinical_context
from independent_wfdb import decode_signal, parse_header
from models import EXPERT_REVIEW_KEYS, ExpertReview

ALLOWED_DATASET_LICENSES = {"CC-BY-4.0", "ODC-By-1.0"}
DOI_RE = re.compile(r"^10\.\d{4,9}/\S+$")
URL_RE = re.compile(r"^https?://\S+$")
BEAT_SYMBOLS = {"N", "L", "R", "B", "A", "a", "J", "S", "V", "r", "F", "e", "j", "E", "/", "f", "Q", "?"}


def _result(validator: str, errors: list[str], counts: dict[str, Any] | None = None, **extra) -> dict[str, Any]:
    return {"validator": validator, "passed": not errors, "errors": errors, **({"counts": counts} if counts is not None else {}), **extra}


def _canonical_fp(value: Any) -> str:
    return sha256_bytes(canonical_json_bytes(value))


def _record_paths(root: Path) -> list[Path]:
    return sorted((root / "medical" / "datasets" / "records").glob("*.json"))


def _load_records(root: Path) -> dict[str, dict[str, Any]]:
    return {p.stem: read_json(p) for p in _record_paths(root)}


def _orphan_errors(root: Path, rel_dir: str, pattern: str, expected_stems: set[str]) -> list[str]:
    """Generated per-record/per-module files must be exactly the current set: a stale file left by a
    removed or replaced record would otherwise survive every rebuild and be published."""
    stems = {p.stem for p in (root / rel_dir).glob(pattern)}
    extra, missing = sorted(stems - expected_stems), sorted(expected_stems - stems)
    out = []
    if extra:
        out.append(f"{rel_dir}: stale generated files without a current record/module {extra[:5]} (rebuild with build_all.py)")
    if missing:
        out.append(f"{rel_dir}: generated files missing {missing[:5]}")
    return out


def expert_review_errors(reviews: list[Any]) -> list[str]:
    """Entries of medical/review/expert_reviews.json that break the contract (models.ExpertReview)."""
    out = []
    for i, entry in enumerate(reviews):
        try:
            ExpertReview.model_validate(entry)
        except Exception as exc:
            out.append(f"expert_reviews.json entry {i}: {str(exc).splitlines()[0]} ({exc})"[:400])
    return out


def approved_review_ids(reviews: list[Any]) -> dict[str, set[str]]:
    """Object ids per key (case_id/topic_id/object_id) with a valid physician entry whose verdict is approved.

    A rejected or changes_requested review, or a malformed entry, never permits expert_reviewed.
    """
    out: dict[str, set[str]] = {k: set() for k in EXPERT_REVIEW_KEYS}
    for entry in reviews:
        try:
            review = ExpertReview.model_validate(entry)
        except Exception:
            continue
        if review.verdict == "approved":
            for key in EXPERT_REVIEW_KEYS:
                if getattr(review, key) is not None:
                    out[key].add(getattr(review, key))
    return out


def _cache_text(root: Path, source: dict[str, Any]) -> str:
    return normalize_text((root / source["local_cache_path"]).read_text(encoding="utf-8"))


def validate_sources(root: Path = ROOT) -> dict[str, Any]:
    errors: list[str] = []
    cat_path = root / "medical" / "sources" / "catalog.json"
    reg_path = root / "medical" / "sources" / "sources.json"
    claims_path = root / "medical" / "evidence" / "claims.json"
    if not all(p.exists() for p in [cat_path, reg_path, claims_path]):
        return _result("sources", ["Missing catalog/sources/claims artifact"])
    catalog = read_json(cat_path)
    registry = read_json(reg_path)
    claims_doc = read_json(claims_path)
    cat_ids = [s["id"] for s in catalog["sources"]]
    reg_sources = {s["id"]: s for s in registry["sources"]}
    if len(cat_ids) != len(set(cat_ids)):
        errors.append("Duplicate source id in catalog")
    if set(cat_ids) != set(reg_sources):
        errors.append(f"Catalog/source registry id mismatch: missing={sorted(set(cat_ids)-set(reg_sources))[:5]} extra={sorted(set(reg_sources)-set(cat_ids))[:5]}")
    text_cache: dict[str, str] = {}
    for sid, src in reg_sources.items():
        for field in ["id", "type", "title", "url", "retrieval_url", "license", "content_sha256", "raw_sha256", "local_cache_path", "access_date", "verification_status", "expert_review_status"]:
            if not src.get(field):
                errors.append(f"Source {sid}: missing {field}")
        if not URL_RE.match(str(src.get("url", ""))):
            errors.append(f"Source {sid}: invalid URL syntax")
        if not URL_RE.match(str(src.get("retrieval_url", ""))):
            errors.append(f"Source {sid}: invalid retrieval URL syntax")
        if src.get("doi") and not DOI_RE.match(str(src["doi"])):
            errors.append(f"Source {sid}: invalid DOI syntax {src['doi']}")
        if src.get("pmid") and not str(src["pmid"]).isdigit():
            errors.append(f"Source {sid}: invalid PMID {src['pmid']}")
        if "physician" in str(src.get("verification_status", "")).lower() or src.get("expert_review_status") not in {"not_expert_reviewed", "requires_medical_review"}:
            errors.append(f"Source {sid}: expert review status overclaim")
        cache_path = root / src["local_cache_path"]
        if not cache_path.exists():
            errors.append(f"Source {sid}: cache file missing {src['local_cache_path']}")
            continue
        text = normalize_text(cache_path.read_text(encoding="utf-8"))
        text_cache[sid] = text
        if sha256_bytes(text.encode("utf-8")) != src["content_sha256"]:
            errors.append(f"Source {sid}: normalized text checksum mismatch")
        # Raw cache should also be present and verified (download_sources runs first).
        raw_candidates = sorted((root / ".cache" / "sources" / "raw").glob(f"{sid}.*"))
        if not raw_candidates:
            errors.append(f"Source {sid}: raw source cache missing")
        else:
            raw_hashes = {sha256_file(p) for p in raw_candidates}
            if src["raw_sha256"] not in raw_hashes:
                errors.append(f"Source {sid}: raw cache checksum mismatch")
    claims = claims_doc.get("claims", [])
    claim_ids = [c["claim_id"] for c in claims]
    if len(claim_ids) != len(set(claim_ids)):
        errors.append("Duplicate claim_id in claims.json")
    for c in claims:
        cid = c.get("claim_id", "?")
        for field in ["claim_id", "source_id", "document_title", "url", "locator", "quote", "local_source_checksum_sha256", "license", "verification_status", "retrieved_date", "expert_review_status"]:
            if not c.get(field):
                errors.append(f"Claim {cid}: missing {field}")
        src = reg_sources.get(c.get("source_id"))
        if not src:
            errors.append(f"Claim {cid}: unknown source_id {c.get('source_id')}")
            continue
        if c.get("local_source_checksum_sha256") != src.get("content_sha256"):
            errors.append(f"Claim {cid}: source checksum mismatch")
        quote = c.get("quote", "")
        if not (10 <= len(quote) <= 1200):
            errors.append(f"Claim {cid}: quote length out of allowed short-quote bounds")
        if not c.get("applicability_limits"):
            errors.append(f"Claim {cid}: applicability_limits missing")
        if c.get("verification_status") != "source_verified_by_automation":
            errors.append(f"Claim {cid}: verification_status must be source_verified_by_automation")
        if c.get("expert_review_status") != "not_expert_reviewed":
            errors.append(f"Claim {cid}: expert_review_status must not overclaim")
        text = text_cache.get(c["source_id"])
        if text is not None and normalize_text(quote) not in text:
            errors.append(f"Claim {cid}: quote not found in cached source text ({c['source_id']})")
        if c.get("locator") and len(str(c["locator"])) < 3:
            errors.append(f"Claim {cid}: locator too short")
        # Claim bibliographic/provenance fields must match the registered source record exactly.
        expected_provenance = {
            "document_title": src.get("title"),
            "url": src.get("url"),
            "doi": src.get("doi"),
            "pmid": src.get("pmid"),
            "license": src.get("license"),
            "retrieved_date": src.get("access_date"),
            "document_version": src.get("version") or src.get("date_modified") or src.get("year"),
            "publication_date": src.get("date_published") or src.get("year"),
        }
        for field, expected in expected_provenance.items():
            got = c.get(field)
            if got != expected:
                errors.append(f"Claim {cid}: {field} differs from source registry ({got!r} != {expected!r})")
    return _result("sources", errors, {"sources": len(reg_sources), "claims": len(claims)}, claims=len(claims))


def validate_signals(root: Path = ROOT) -> dict[str, Any]:
    errors: list[str] = []
    records = _load_records(root)
    selection = read_json(root / "medical" / "datasets" / "selection.json")
    manifest = read_json(root / "medical" / "datasets" / "download_manifest.json")
    manifest_idx = {f"{e['dataset']}/{e['path']}": e for e in manifest["files"]}
    selected_ids = {r["ecg_id"] for ds in selection["datasets"].values() for r in ds["records"]}
    # Selected dataset-level files (e.g. PTB-XL+ 12SL CSV, LUDB CSV) must be locked and present in cache.
    for ds_id, ds in selection["datasets"].items():
        for rel in ds.get("dataset_files", []):
            key = f"{ds_id}/{rel}"
            entry = manifest_idx.get(key)
            if not entry:
                errors.append(f"selection dataset file missing from download manifest: {key}")
                continue
            cached = root / ".cache" / "datasets" / ds_id / rel
            if not cached.exists():
                errors.append(f"selection dataset file missing from cache: {key}")
            elif sha256_file(cached) != entry["sha256"]:
                errors.append(f"selection dataset file checksum mismatch: {key}")
    if set(records) != selected_ids:
        errors.append(f"Record set mismatch: missing={sorted(selected_ids-set(records))[:5]} extra={sorted(set(records)-selected_ids)[:5]}")
    index_path = root / "public" / "data" / "ecg" / "index.json"
    if index_path.exists():
        index = read_json(index_path)
        index_ids = {r["ecg_id"] for r in index["records"]}
        if index_ids != set(records):
            errors.append(f"Public ECG index mismatch: missing={sorted(set(records)-index_ids)[:5]}")
        for entry in index["records"]:
            rec = records.get(entry["ecg_id"])
            if rec and (entry["prepared_signal_sha256"] != rec["prepared_signal"]["sha256"] or entry["n_samples"] != rec["n_samples"] or entry["leads"] != rec["leads"]):
                errors.append(f"Index entry mismatch for {entry['ecg_id']}")
    else:
        errors.append("Missing public/data/ecg/index.json")
    checked = 0
    total_samples = 0
    for ecg_id, rec in records.items():
        ds = rec["dataset_id"]
        # Original source files exist, are locked, and match record metadata.
        orig_files = rec.get("original_files", [])
        for f in orig_files:
            key = f"{ds}/{f['path']}"
            ment = manifest_idx.get(key)
            if not ment:
                errors.append(f"{ecg_id}: original file {key} missing from download manifest")
                continue
            if f["sha256"] != ment["sha256"] or f["url"] != ment["url"]:
                errors.append(f"{ecg_id}: original file metadata mismatch for {key}")
            cached = root / ".cache" / "datasets" / ds / f["path"]
            if not cached.exists():
                errors.append(f"{ecg_id}: source cache missing {key}")
                continue
            if sha256_file(cached) != f["sha256"]:
                errors.append(f"{ecg_id}: source cache checksum mismatch {key}")
        fp = _canonical_fp([{"path": f["path"], "sha256": f["sha256"]} for f in sorted(orig_files, key=lambda x: x["path"])])
        if fp != rec.get("original_files_fingerprint_sha256"):
            errors.append(f"{ecg_id}: original_files_fingerprint_sha256 mismatch")
        # Published binary checks.
        sig_path = root / "public" / "data" / "ecg" / rec["signal"]["file"]
        if not sig_path.exists():
            errors.append(f"{ecg_id}: published signal missing")
            continue
        binary = sig_path.read_bytes()
        expected_bytes = rec["n_samples"] * rec["n_leads"] * 2
        if len(binary) != expected_bytes:
            errors.append(f"{ecg_id}: published binary size {len(binary)} != {expected_bytes}")
            continue
        pub_sha = sha256_bytes(binary)
        if pub_sha != rec["prepared_signal"]["sha256"]:
            errors.append(f"{ecg_id}: published binary checksum mismatch")
        try:
            pub_arr = np.frombuffer(binary, dtype="<i2").reshape(rec["n_samples"], rec["n_leads"]).astype(np.int16, copy=True)
        except Exception as exc:
            errors.append(f"{ecg_id}: published binary cannot be decoded: {exc}")
            continue
        # Independent source decode: header parser + raw bytes (no wfdb/importer shared code).
        hea = next((f for f in orig_files if f["path"].endswith(".hea")), None)
        if not hea:
            errors.append(f"{ecg_id}: no .hea in original_files")
            continue
        hea_path = root / ".cache" / "datasets" / ds / hea["path"]
        try:
            ind_arr, hdr = decode_signal(hea_path)
        except Exception as exc:
            errors.append(f"{ecg_id}: independent WFDB decode failed: {exc}")
            continue
        if ind_arr.shape != pub_arr.shape:
            errors.append(f"{ecg_id}: independent decode shape {ind_arr.shape} != published {pub_arr.shape}")
            continue
        if not np.array_equal(ind_arr, pub_arr):
            diff = int(np.max(np.abs(ind_arr.astype(np.int32) - pub_arr.astype(np.int32))))
            errors.append(f"{ecg_id}: published raw ADC differs from independent source decode (max diff {diff})")
        if [s.name for s in hdr.signals] != rec["leads"]:
            errors.append(f"{ecg_id}: lead order/names differ from source header")
        if abs(hdr.fs - float(rec["sampling_frequency_hz"])) > 1e-9:
            errors.append(f"{ecg_id}: sampling frequency mismatch")
        if hdr.n_samples != rec["n_samples"]:
            errors.append(f"{ecg_id}: sample count mismatch")
        if abs(rec["duration_seconds"] - rec["n_samples"] / rec["sampling_frequency_hz"]) > 1e-9:
            errors.append(f"{ecg_id}: duration inconsistent with n_samples/fs")
        format_str = hdr.signals[0].fmt + (f"+{hdr.signals[0].byte_offset}" if hdr.signals[0].byte_offset else "")
        if format_str != rec["source_format"]:
            errors.append(f"{ecg_id}: source_format {rec['source_format']} != header {format_str}")
        cal = rec["calibration"]
        for i, spec in enumerate(hdr.signals):
            if abs(float(cal["gain_per_mv"][i]) - spec.gain) > 1e-6:
                errors.append(f"{ecg_id}: gain mismatch lead {i}")
            if abs(float(cal["baseline"][i]) - spec.baseline) > 1e-6:
                errors.append(f"{ecg_id}: baseline mismatch lead {i}")
            if rec["units"][i] != spec.units:
                errors.append(f"{ecg_id}: units mismatch lead {i}")
        # Physical finite check and calibration formula sanity.
        gain = np.asarray(cal["gain_per_mv"], dtype=np.float64)
        baseline = np.asarray(cal["baseline"], dtype=np.float64)
        if np.any(gain == 0) or not np.all(np.isfinite(gain)) or not np.all(np.isfinite(baseline)):
            errors.append(f"{ecg_id}: invalid calibration constants")
        else:
            physical = (pub_arr.astype(np.float64) - baseline.reshape(1, -1)) / gain.reshape(1, -1)
            if not np.all(np.isfinite(physical)):
                errors.append(f"{ecg_id}: non-finite physical signal values")
        expected_fp = _canonical_fp({"signal_sha256": pub_sha, "n_samples": rec["n_samples"], "n_leads": rec["n_leads"], "leads": rec["leads"]})
        if expected_fp != rec.get("prepared_files_fingerprint_sha256"):
            errors.append(f"{ecg_id}: prepared_files_fingerprint_sha256 mismatch")
        checked += 1
        total_samples += rec["n_samples"]
    errors.extend(_orphan_errors(root, "public/data/ecg/signals", "*.bin", set(records)))
    for ecg_id, rec in records.items():
        if rec.get("signal", {}).get("file") != f"signals/{ecg_id}.bin":
            errors.append(f"{ecg_id}: signal file must be signals/{ecg_id}.bin")
    return _result("signals", errors, {"records_checked": checked, "selected_records": len(selected_ids), "total_samples": total_samples})



def _ann_parse_wave_groups(ann, fs: float):
    groups, anomalies = [], []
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
        peaks = []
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
            anomalies.append({"index": start, "sample": samples[start], "symbols": "".join(symbols[start : j + 1]), "reason": "nested or empty/multi-peak wave group"})
            i = j + 1
            continue
        peak_idx = peaks[0]
        marker = symbols[peak_idx]
        wave = {"p": "P", "N": "QRS", "t": "T", "u": "U"}[marker]
        onset_sample, peak_sample, offset_sample = samples[start], samples[peak_idx], samples[j]
        if not (0 <= onset_sample <= peak_sample <= offset_sample):
            anomalies.append({"index": start, "sample": samples[start], "symbols": "".join(symbols[start : j + 1]), "reason": "non-monotonic or out-of-range group"})
            i = j + 1
            continue
        groups.append({
            "wave": wave, "onset_sample": onset_sample, "peak_sample": peak_sample, "offset_sample": offset_sample,
            "onset_ms": round(onset_sample * 1000.0 / fs, 6),
            "peak_ms": round(peak_sample * 1000.0 / fs, 6),
            "offset_ms": round(offset_sample * 1000.0 / fs, 6),
        })
        i = j + 1
    groups.sort(key=lambda g: (g["onset_sample"], g["offset_sample"], g["wave"]))
    return groups, anomalies


def _ann_parse_qtdb_groups(ann, fs: float):
    samples = [int(x) for x in ann.sample]
    symbols = list(ann.symbol)
    nums = [int(x) for x in getattr(ann, "num", [0] * len(samples))]
    groups, anomalies = [], []
    opens = {0: [], 1: []}
    closes = {0: [], 1: [], 2: []}
    for idx, (sym, num) in enumerate(zip(symbols, nums)):
        if sym == "(" and num in opens:
            opens[num].append(samples[idx])
        elif sym == ")" and num in closes:
            closes[num].append(samples[idx])
    peaks = [(samples[i], symbols[i]) for i in range(len(samples)) if symbols[i] in {"p", "N", "t"}]
    for peak_sample, marker in peaks:
        wave = {"p": "P", "N": "QRS", "t": "T"}[marker]
        if wave == "P":
            onset = ([s for s in opens[0] if s <= peak_sample] or [None])[-1]
            offset = ([s for s in closes[0] if s >= peak_sample] or [None])[0]
        elif wave == "QRS":
            onset = ([s for s in opens[1] if s <= peak_sample] or [None])[-1]
            offset = ([s for s in closes[1] if s >= peak_sample] or [None])[0]
        else:
            onset = None
            offset = ([s for s in closes[2] if s >= peak_sample] or [None])[0]
        if peak_sample < 0 or peak_sample >= ann.sample.max() + 1:
            anomalies.append({"sample": peak_sample, "symbol": marker, "reason": "out of range"})
            continue
        groups.append({
            "wave": wave, "onset_sample": onset, "peak_sample": peak_sample, "offset_sample": offset,
            "onset_ms": round(onset * 1000.0 / fs, 6) if onset is not None else None,
            "peak_ms": round(peak_sample * 1000.0 / fs, 6),
            "offset_ms": round(offset * 1000.0 / fs, 6) if offset is not None else None,
        })
    groups.sort(key=lambda g: (g["peak_sample"], g["wave"]))
    return groups, anomalies


def _ann_build_lead_beats(ecg_id: str, lead: str, groups: list[dict[str, Any]], fs: float, n_samples: int):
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
    beats, events = [], []
    for idx, qrs in enumerate(qrs_groups):
        prev_qrs_offset = qrs_groups[idx - 1]["offset_sample"] if idx > 0 else -1
        next_qrs_onset = qrs_groups[idx + 1]["onset_sample"] if idx + 1 < len(qrs_groups) else n_samples
        preceding_p = [p for p in p_groups if p["offset_sample"] <= qrs["onset_sample"] and p["onset_sample"] >= max(0, prev_qrs_offset)]
        p = preceding_p[-1] if preceding_p else None
        following_t = [t for t in t_groups if t["peak_sample"] >= qrs["offset_sample"] and t["peak_sample"] < next_qrs_onset]
        t = following_t[0] if following_t else None
        beats.append({
            "lead": lead, "beat_index": idx, "qrs": qrs, "p": p, "t": t,
            "r_peak_sample": qrs["peak_sample"], "r_peak_time_ms": qrs["peak_ms"],
        })
        for wave_name in ("P", "QRS", "T"):
            g = {"P": p, "QRS": qrs, "T": t}[wave_name]
            if g is None:
                continue
            for kind, sample_key, time_key in (("onset", "onset_sample", "onset_ms"), ("peak", "peak_sample", "peak_ms"), ("offset", "offset_sample", "offset_ms")):
                if g.get(sample_key) is None:
                    continue
                events.append({
                    "lead": lead, "beat_index": idx, "wave": wave_name, "kind": kind,
                    "sample": g[sample_key], "time_ms": g[time_key],
                    "marker": {"P": "p", "QRS": "N", "T": "t"}[wave_name],
                })
    events.sort(key=lambda e: (e["sample"], e["beat_index"], e["wave"], e["kind"]))
    return beats, events


def _ann_expected_ludb(root: Path, rec: dict[str, Any], ann: dict[str, Any]) -> tuple[list, list, dict, dict]:
    fs = float(rec["sampling_frequency_hz"])
    n_samples = int(rec["n_samples"])
    cache_dir = root / ".cache" / "datasets" / "ludb" / "data"
    lead_exts = ["i", "ii", "iii", "avr", "avl", "avf", "v1", "v2", "v3", "v4", "v5", "v6"]
    beats, events, anomalies = [], [], {}
    counts = {}
    for lead in lead_exts:
        src_ann = wfdb.rdann(str(cache_dir / rec["original_id"]), lead)
        groups, anomalies_lead = _ann_parse_wave_groups(src_ann, fs)
        if anomalies_lead:
            anomalies[lead] = anomalies_lead
        lb, le = _ann_build_lead_beats(rec["ecg_id"], lead, groups, fs, n_samples)
        beats.extend(lb)
        events.extend(le)
        counts[lead] = len(lb)
    events.sort(key=lambda e: (e["lead"], e["sample"], e["beat_index"], e["wave"], e["kind"]))
    summary = {k: ann.get("summary", {}).get(k) for k in ["beat_count_by_lead", "event_count", "annotation_file_sha256s"]}
    expected_summary = dict(summary)
    expected_summary["beat_count_by_lead"] = counts
    expected_summary["event_count"] = len(events)
    quality = {"malformed_groups_skipped_by_lead": anomalies, "skipped_group_count": sum(len(v) for v in anomalies.values()), "policy": ann.get("quality_notes", {}).get("policy")}
    return beats, events, expected_summary, quality


def _ann_expected_qtdb(root: Path, rec: dict[str, Any], ann: dict[str, Any]) -> tuple[list, list, dict, dict]:
    fs = float(rec["sampling_frequency_hz"])
    n_samples = int(rec["n_samples"])
    src_dir = root / ".cache" / "datasets" / "qtdb"
    original_id = rec["original_id"]
    src_ann = wfdb.rdann(str(src_dir / original_id), "q1c")
    groups, anomalies = _ann_parse_qtdb_groups(src_ann, fs)
    lead = rec["leads"][0]
    beats, events = _ann_build_lead_beats(rec["ecg_id"], lead, groups, fs, n_samples)
    atr = wfdb.rdann(str(src_dir / original_id), "atr")
    atr_counts = Counter(atr.symbol)
    atr_beat_samples = sorted(int(s) for s, sym in zip(atr.sample, atr.symbol) if str(sym) in BEAT_SYMBOLS)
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
    expected_summary = {
        "beat_count_by_lead": {lead: len(beats)},
        "event_count": len(events),
        "atr_symbol_counts": dict(sorted(atr_counts.items())),
        "annotation_file_sha256s": ann.get("summary", {}).get("annotation_file_sha256s", {}),
    }
    quality = {"malformed_groups_skipped": anomalies, "skipped_group_count": len(anomalies), "policy": ann.get("quality_notes", {}).get("policy")}
    return beats, events, expected_summary, quality


def _atr_aux(aux: Any) -> str:
    return str(aux).replace("\x00", "").strip() if aux is not None else ""


def _ann_expected_mitbih(root: Path, rec: dict[str, Any]) -> dict[str, Any]:
    """Every source-derived field of a MIT-BIH annotation document, recomputed from the cached .atr."""
    from import_annotations import BEAT_SYMBOLS as BEAT_DESCRIPTIONS  # static WFDB symbol table only

    fs = float(rec["sampling_frequency_hz"])
    n_samples = int(rec["n_samples"])
    src_dir = root / ".cache" / "datasets" / "mit-bih-arrhythmia"
    original_id = rec["original_id"]
    atr = wfdb.rdann(str(src_dir / original_id), "atr")
    events: list[dict[str, Any]] = []
    for sample, symbol, subtype, chan, num, aux in zip(atr.sample, atr.symbol, atr.subtype, atr.chan, atr.num, atr.aux_note):
        symbol = str(symbol)
        is_beat = symbol in BEAT_DESCRIPTIONS
        events.append({
            "sample": int(sample), "time_ms": round(int(sample) * 1000.0 / fs, 6), "symbol": symbol,
            "kind": "beat" if is_beat else "rhythm_or_comment",
            "description": BEAT_DESCRIPTIONS.get(symbol, "Non-beat WFDB annotation"),
            "subtype": int(subtype), "chan": int(chan), "num": int(num), "aux_note": _atr_aux(aux),
        })
    beats = [
        {"beat_index": i, "lead": None, "beat_scope": "record_level_beat_annotation", "sample": e["sample"],
         "time_ms": e["time_ms"], "symbol": e["symbol"], "description": e["description"]}
        for i, e in enumerate(e for e in events if e["kind"] == "beat")
    ]
    events.sort(key=lambda e: (e["sample"], e["symbol"]))
    starts = [e for e in events if e["symbol"] == "+" and e["aux_note"].startswith("(")]
    beat_samples = [b["sample"] for b in beats]
    segments = []
    for i, ev in enumerate(starts):
        end = starts[i + 1]["sample"] if i + 1 < len(starts) else n_samples
        inside = [x for x in beat_samples if ev["sample"] <= x < end]
        rate = None
        if len(inside) >= 3:
            rr = sorted((inside[j] - inside[j - 1]) / fs for j in range(1, len(inside)))
            if rr[len(rr) // 2] > 0:
                rate = round(60.0 / rr[len(rr) // 2], 3)
        segments.append({
            "start_sample": ev["sample"], "end_sample": end, "start_ms": ev["time_ms"],
            "end_ms": round(end * 1000.0 / fs, 6), "rhythm_label": ev["aux_note"].strip("()").strip(),
            "aux_note_raw": ev["aux_note"], "beat_count": len(inside), "median_rate_bpm": rate,
            "rate_method": "median adjacent annotated-beat RR within segment" if rate is not None else None,
        })
    symbol_counts = Counter(str(x) for x in atr.symbol)
    return {
        "available": True,
        "sampling_frequency_hz": fs,
        "n_samples": n_samples,
        "events": events,
        "beats": beats,
        "rhythm_annotations": segments,
        "rhythm_labels_present": sorted({seg["rhythm_label"] for seg in segments}),
        "summary": {
            "beat_count": len(beats),
            "event_count": len(events),
            "rhythm_segment_count": len(segments),
            "symbol_counts": dict(sorted(symbol_counts.items())),
            "annotation_file_sha256s": {f"{original_id}.atr": sha256_file(src_dir / f"{original_id}.atr")},
        },
        "beat_symbols_present": sorted(BEAT_DESCRIPTIONS[x] for x in symbol_counts if x in BEAT_DESCRIPTIONS),
        "beat_symbol_counts": {x: int(symbol_counts[x]) for x in BEAT_DESCRIPTIONS if symbol_counts.get(x)},
    }


def _ann_expected_vfdb(root: Path, rec: dict[str, Any]) -> dict[str, Any]:
    """Every source-derived field of a VFDB annotation document, recomputed from the cached .atr."""
    fs = float(rec["sampling_frequency_hz"])
    n_samples = int(rec["n_samples"])
    src_dir = root / ".cache" / "datasets" / "vfdb"
    original_id = rec["original_id"]
    atr = wfdb.rdann(str(src_dir / original_id), "atr")
    events = []
    for sample, symbol, aux in zip(atr.sample, atr.symbol, atr.aux_note):
        raw = _atr_aux(aux)
        events.append({"sample": int(sample), "time_ms": round(int(sample) * 1000.0 / fs, 6), "symbol": str(symbol),
                       "rhythm_label": raw.strip("()").strip(), "aux_note_raw": raw})
    events.sort(key=lambda e: e["sample"])
    segments = []
    for i, ev in enumerate(events):
        end = events[i + 1]["sample"] if i + 1 < len(events) else n_samples
        segments.append({"start_sample": ev["sample"], "end_sample": end, "start_ms": ev["time_ms"],
                         "end_ms": round(end * 1000.0 / fs, 6), "rhythm_label": ev["rhythm_label"]})
    labels = sorted({e["rhythm_label"] for e in events})
    return {
        "available": True,
        "sampling_frequency_hz": fs,
        "n_samples": n_samples,
        "events": events,
        "beats": [],
        "rhythm_annotations": segments,
        "rhythm_labels_present": labels,
        "summary": {
            "rhythm_labels": labels,
            "event_count": len(events),
            "segment_count": len(segments),
            "annotation_file_sha256s": {f"{original_id}.atr": sha256_file(src_dir / f"{original_id}.atr")},
        },
    }


LABELS_ONLY_ANNOTATION = {
    "available": False, "events": [], "beats": [], "rhythm_annotations": [],
    "summary": {"event_count": 0, "beat_count": 0},
}


def _expected_record_annotation_fields(ecg_id: str, ds: str, ann: dict[str, Any]) -> dict[str, Any]:
    """Record-level copies that import_annotations.py derives from the (validated) annotation document."""
    out: dict[str, Any] = {
        "annotation_summary": {
            "available": ann.get("available"),
            "annotation_file": f"annotations/{ecg_id}.json",
            "annotation_source": ann.get("annotation_source"),
            "event_count": len(ann.get("events", [])),
            "beat_count": len(ann.get("beats", [])),
            "beat_symbols_present": ann.get("beat_symbols_present", []),
            "beat_symbol_counts": ann.get("beat_symbol_counts", {}),
            "rhythm_labels_present": ann.get("rhythm_labels_present", []),
        }
    }
    if ds == "mit-bih-arrhythmia":
        out["labels"] = {
            "beat_symbols": ann.get("beat_symbols_present", []),
            "beat_symbol_counts": ann.get("beat_symbol_counts", {}),
            "rhythm_labels": ann.get("rhythm_labels_present", []),
            "rhythm_segments": ann.get("rhythm_annotations", []),
        }
    elif ds == "vfdb":
        out["labels"] = {"rhythm_labels": ann.get("rhythm_labels_present", [])}
    return out


def _source_derived_errors(ecg_id: str, label: str, ann: dict[str, Any], expected: dict[str, Any]) -> list[str]:
    return [
        f"{ecg_id}: {label} {key} differ from the source annotation parse"
        for key, value in expected.items()
        if canonical_json_bytes(ann.get(key)) != canonical_json_bytes(value)
    ]


def validate_annotations(root: Path = ROOT) -> dict[str, Any]:
    errors: list[str] = []
    records = _load_records(root)
    checked = 0
    for ecg_id, rec in records.items():
        ann_path = root / "medical" / "annotations" / f"{ecg_id}.json"
        pub_path = root / "public" / "data" / "ecg" / "annotations" / f"{ecg_id}.json"
        if not ann_path.exists() or not pub_path.exists():
            errors.append(f"{ecg_id}: annotation file missing in medical or public")
            continue
        ann = read_json(ann_path)
        pub_ann = read_json(pub_path)
        if canonical_json_bytes(ann) != canonical_json_bytes(pub_ann):
            errors.append(f"{ecg_id}: public annotation copy differs from medical annotation")
        if ann.get("ecg_id") != ecg_id or ann.get("dataset_id") != rec["dataset_id"]:
            errors.append(f"{ecg_id}: annotation id mismatch")
        fs = float(rec["sampling_frequency_hz"])
        n = int(rec["n_samples"])
        leads = set(rec["leads"])
        ds = rec["dataset_id"]
        for ev in ann.get("events", []):
            sample = ev.get("sample")
            tm = ev.get("time_ms")
            if not isinstance(sample, int) or not (0 <= sample < n):
                errors.append(f"{ecg_id}: event sample out of bounds {sample}")
            if tm is None or abs(float(tm) - sample_to_time_ms(sample, fs)) > 1e-3:
                errors.append(f"{ecg_id}: event time_ms inconsistent with sample/fs")
            if ev.get("lead") is not None and ev.get("lead") not in leads:
                errors.append(f"{ecg_id}: event references nonexistent lead {ev.get('lead')}")
        # Check beats and ordering.
        beat_keys = set()
        for b in ann.get("beats", []):
            if b.get("lead") is not None and b["lead"] not in leads:
                errors.append(f"{ecg_id}: beat references nonexistent lead {b['lead']}")
            key = (b.get("lead"), b.get("beat_index"))
            if key in beat_keys:
                errors.append(f"{ecg_id}: duplicate beat {key}")
            beat_keys.add(key)
            qrs = b.get("qrs")
            if qrs:
                marks = [qrs.get(k) for k in ["onset_sample", "peak_sample", "offset_sample"]]
                if any(m is None for m in marks):
                    errors.append(f"{ecg_id}: QRS missing boundary/peak")
                elif not (0 <= marks[0] <= marks[1] <= marks[2] < n):
                    errors.append(f"{ecg_id}: QRS samples out of order/bounds")
            for wave in ["p", "t"]:
                g = b.get(wave)
                if g:
                    for k in ["onset_sample", "peak_sample", "offset_sample"]:
                        if g.get(k) is not None and not (0 <= g[k] < n):
                            errors.append(f"{ecg_id}: {wave} sample out of bounds")
        # Per-lead sequential beat indices for wave annotations.
        if ds in {"ludb", "qtdb"}:
            by_lead: dict[str, list[int]] = defaultdict(list)
            for b in ann.get("beats", []):
                by_lead[b["lead"]].append(b["beat_index"])
            for lead, idxs in by_lead.items():
                if sorted(idxs) != list(range(len(idxs))):
                    errors.append(f"{ecg_id}/{lead}: beat_index not sequential 0..k-1")
            if not ann.get("available"):
                errors.append(f"{ecg_id}: manual annotation dataset marked unavailable")
        if ds == "ludb":
            cache_dir = root / ".cache" / "datasets" / "ludb" / "data"
            summary_hashes = ann.get("summary", {}).get("annotation_file_sha256s", {})
            lead_exts = ["i", "ii", "iii", "avr", "avl", "avf", "v1", "v2", "v3", "v4", "v5", "v6"]
            for lead in lead_exts:
                rel = f"data/{rec['original_id']}.{lead}"
                if rel not in summary_hashes:
                    errors.append(f"{ecg_id}: annotation checksum missing for {lead}")
                    continue
                src = cache_dir / f"{rec['original_id']}.{lead}"
                if not src.exists() or sha256_file(src) != summary_hashes[rel]:
                    errors.append(f"{ecg_id}: source annotation file checksum mismatch for {lead}")
                    continue
                src_ann = wfdb.rdann(str(cache_dir / rec["original_id"]), lead)
                src_samples = [int(x) for x in src_ann.sample]
                for anom in ann.get("quality_notes", {}).get("malformed_groups_skipped_by_lead", {}).get(lead, []):
                    if anom.get("sample") not in src_samples:
                        errors.append(f"{ecg_id}/{lead}: anomaly sample not in source")
            try:
                exp_beats, exp_events, exp_summary, exp_quality = _ann_expected_ludb(root, rec, ann)
            except Exception as exc:
                errors.append(f"{ecg_id}: LUDB source annotation parse failed: {exc}")
            else:
                if canonical_json_bytes(ann.get("beats")) != canonical_json_bytes(exp_beats):
                    errors.append(f"{ecg_id}: LUDB beats differ from complete source annotation parse (stored={len(ann.get('beats', []))}, expected={len(exp_beats)})")
                if canonical_json_bytes(ann.get("events")) != canonical_json_bytes(exp_events):
                    errors.append(f"{ecg_id}: LUDB events differ from complete source annotation parse (stored={len(ann.get('events', []))}, expected={len(exp_events)})")
                actual_summary = {k: ann.get("summary", {}).get(k) for k in ["beat_count_by_lead", "event_count", "annotation_file_sha256s"]}
                if canonical_json_bytes(actual_summary) != canonical_json_bytes(exp_summary):
                    errors.append(f"{ecg_id}: LUDB annotation summary counts/hashes differ from source parse")
                actual_quality = {k: ann.get("quality_notes", {}).get(k) for k in ["malformed_groups_skipped_by_lead", "skipped_group_count", "policy"]}
                if canonical_json_bytes(actual_quality) != canonical_json_bytes(exp_quality):
                    errors.append(f"{ecg_id}: LUDB quality_notes anomalies differ from source parse")
        elif ds == "qtdb":
            src_dir = root / ".cache" / "datasets" / "qtdb"
            summary_hashes = ann.get("summary", {}).get("annotation_file_sha256s", {})
            for rel in [f"{rec['original_id']}.q1c", f"{rec['original_id']}.atr"]:
                if rel not in summary_hashes or not (src_dir / rel).exists() or sha256_file(src_dir / rel) != summary_hashes[rel]:
                    errors.append(f"{ecg_id}: QTDB source annotation checksum mismatch {rel}")
            if ann.get("lead_scope") != f"reference_lead_0:{rec['leads'][0]}":
                errors.append(f"{ecg_id}: QTDB lead_scope mismatch")
            try:
                exp_beats, exp_events, exp_summary, exp_quality = _ann_expected_qtdb(root, rec, ann)
            except Exception as exc:
                errors.append(f"{ecg_id}: QTDB source annotation parse failed: {exc}")
            else:
                if canonical_json_bytes(ann.get("beats")) != canonical_json_bytes(exp_beats):
                    errors.append(f"{ecg_id}: QTDB beats/rr_reference differ from complete source q1c+.atr parse (stored={len(ann.get('beats', []))}, expected={len(exp_beats)})")
                if canonical_json_bytes(ann.get("events")) != canonical_json_bytes(exp_events):
                    errors.append(f"{ecg_id}: QTDB events differ from complete source q1c parse (stored={len(ann.get('events', []))}, expected={len(exp_events)})")
                actual_summary = {k: ann.get("summary", {}).get(k) for k in ["beat_count_by_lead", "event_count", "atr_symbol_counts", "annotation_file_sha256s"]}
                if canonical_json_bytes(actual_summary) != canonical_json_bytes(exp_summary):
                    errors.append(f"{ecg_id}: QTDB annotation summary counts/symbols/hashes differ from source parse")
                actual_quality = {k: ann.get("quality_notes", {}).get(k) for k in ["malformed_groups_skipped", "skipped_group_count", "policy"]}
                if canonical_json_bytes(actual_quality) != canonical_json_bytes(exp_quality):
                    errors.append(f"{ecg_id}: QTDB quality_notes anomalies differ from source parse")
        elif ds == "mit-bih-arrhythmia":
            src_dir = root / ".cache" / "datasets" / "mit-bih-arrhythmia"
            src_ann = wfdb.rdann(str(src_dir / rec["original_id"]), "atr")
            src_events = sorted(
                (int(s), str(sym), str(aux).replace("\x00", "").strip() if aux is not None else "")
                for s, sym, aux in zip(src_ann.sample, src_ann.symbol, src_ann.aux_note)
            )
            stored_events = sorted((e["sample"], e["symbol"], e.get("aux_note", "")) for e in ann["events"])
            if src_events != stored_events:
                errors.append(f"{ecg_id}: MIT-BIH events differ from source .atr")
            if len(ann.get("beats", [])) != sum(1 for e in ann["events"] if e.get("kind") == "beat"):
                errors.append(f"{ecg_id}: MIT-BIH beat count inconsistent")
            for b in ann.get("beats", []):
                if b.get("symbol") not in BEAT_SYMBOLS:
                    errors.append(f"{ecg_id}: unknown beat symbol {b.get('symbol')}")
            # Beats, rhythm segments, counts and summaries are derived fields: recompute all of them.
            try:
                errors.extend(_source_derived_errors(ecg_id, "MIT-BIH", ann, _ann_expected_mitbih(root, rec)))
            except Exception as exc:
                errors.append(f"{ecg_id}: MIT-BIH source annotation parse failed: {exc}")
        elif ds == "vfdb":
            src_dir = root / ".cache" / "datasets" / "vfdb"
            src_ann = wfdb.rdann(str(src_dir / rec["original_id"]), "atr")
            expected = [
                (int(s), str(sym), str(aux).replace("\x00", "").strip().strip("()"))
                for s, sym, aux in zip(src_ann.sample, src_ann.symbol, src_ann.aux_note)
            ]
            stored = [(e["sample"], e["symbol"], e["rhythm_label"]) for e in ann["events"]]
            if expected != stored:
                errors.append(f"{ecg_id}: VFDB events differ from source .atr")
            for seg in ann.get("rhythm_annotations", []):
                if not (0 <= seg["start_sample"] < seg["end_sample"] <= n):
                    errors.append(f"{ecg_id}: VFDB rhythm segment bounds invalid")
                if abs(seg["start_ms"] - seg["start_sample"] * 1000.0 / fs) > 1e-3 or abs(seg["end_ms"] - seg["end_sample"] * 1000.0 / fs) > 1e-3:
                    errors.append(f"{ecg_id}: VFDB segment time conversion mismatch")
                if seg["start_sample"] and seg["start_ms"] != round(seg["start_sample"] * 1000.0 / fs, 6):
                    errors.append(f"{ecg_id}: VFDB start time rounding mismatch")
            try:
                errors.extend(_source_derived_errors(ecg_id, "VFDB", ann, _ann_expected_vfdb(root, rec)))
            except Exception as exc:
                errors.append(f"{ecg_id}: VFDB source annotation parse failed: {exc}")
        elif ds in {"ptb-xl", "chapman", "ecg-fragment-dangerous-arrhythmia"}:
            if ann.get("events") or ann.get("beats") or ann.get("available"):
                errors.append(f"{ecg_id}: labels-only dataset must not synthesize annotations")
            for key, value in LABELS_ONLY_ANNOTATION.items():
                if canonical_json_bytes(ann.get(key)) != canonical_json_bytes(value):
                    errors.append(f"{ecg_id}: labels-only dataset must not synthesize annotations ({key} must be {value!r})")
            for key in ("rhythm_labels_present", "beat_symbols_present", "beat_symbol_counts"):
                if ann.get(key):
                    errors.append(f"{ecg_id}: labels-only dataset must not synthesize annotations ({key})")
        else:
            errors.append(f"{ecg_id}: no annotation validation rule for dataset {ds}")
        for key, value in _expected_record_annotation_fields(ecg_id, ds, ann).items():
            stored = rec.get(key) or {}
            if key == "labels":
                stored = {k: stored.get(k) for k in value}
            if canonical_json_bytes(stored) != canonical_json_bytes(value):
                errors.append(f"{ecg_id}: record {key} differs from the annotation document (rebuild with import_annotations.py)")
        checked += 1
    errors.extend(_orphan_errors(root, "medical/annotations", "*.json", set(records)))
    errors.extend(_orphan_errors(root, "public/data/ecg/annotations", "*.json", set(records)))
    return _result("annotations", errors, {"records_checked": checked})


def _recompute_wave_measurements(rec: dict[str, Any], ann: dict[str, Any], src_arr: np.ndarray) -> dict[tuple[str, int], dict[str, Any]]:
    fs = float(rec["sampling_frequency_hz"])
    leads = rec["leads"]
    cal = rec["calibration"]
    gain = np.asarray(cal["gain_per_mv"], dtype=np.float64)
    baseline = np.asarray(cal["baseline"], dtype=np.float64)
    physical = (src_arr.astype(np.float64) - baseline.reshape(1, -1)) / gain.reshape(1, -1)
    beats_by_lead: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for b in ann["beats"]:
        beats_by_lead[b["lead"]].append(b)
    out: dict[tuple[str, int], dict[str, Any]] = {}
    for lead, beats in beats_by_lead.items():
        beats = sorted(beats, key=lambda x: x["beat_index"])
        li = leads.index(lead)
        for i, b in enumerate(beats):
            qrs, p, t = b["qrs"], b.get("p"), b.get("t")
            rr = None
            rr_ref = b.get("rr_reference")
            if rr_ref and rr_ref.get("rr_ms"):
                rr = float(rr_ref["rr_ms"])
            elif i > 0:
                rr = (qrs["peak_sample"] - beats[i - 1]["qrs"]["peak_sample"]) * 1000.0 / fs
            pr = (qrs["onset_sample"] - p["onset_sample"]) * 1000.0 / fs if p and p.get("onset_sample") is not None else None
            qrs_ms = (qrs["offset_sample"] - qrs["onset_sample"]) * 1000.0 / fs
            qt = (t["offset_sample"] - qrs["onset_sample"]) * 1000.0 / fs if t and t.get("offset_sample") is not None else None
            qtc_b = qt / math.sqrt(rr / 1000.0) if qt and rr else None
            qtc_f = qt / ((rr / 1000.0) ** (1.0 / 3.0)) if qt and rr else None
            r_amp = float(physical[qrs["peak_sample"], li] - physical[qrs["onset_sample"], li])
            out[(lead, b["beat_index"])] = {
                "rr_ms": round(rr, 3) if rr is not None else None,
                "pr_ms": round(pr, 3) if pr is not None and pr > 0 else None,
                "qrs_ms": round(qrs_ms, 3) if qrs_ms > 0 else None,
                "qt_ms": round(qt, 3) if qt is not None and qt > 0 else None,
                "qtc_bazett_ms": round(qtc_b, 3) if qtc_b is not None else None,
                "qtc_fridericia_ms": round(qtc_f, 3) if qtc_f is not None else None,
                "r_amplitude_mv": round(r_amp, 4),
            }
    return out



def _compare_expected(errors: list[str], label: str, got: Any, exp: Any, tol: float = 0.01) -> None:
    if isinstance(exp, dict):
        if not isinstance(got, dict):
            errors.append(f"{label}: expected object got {type(got).__name__}")
            return
        if set(got.keys()) != set(exp.keys()):
            errors.append(f"{label}: key set mismatch expected={sorted(exp.keys())} got={sorted(got.keys())}")
        for k in exp:
            if k in got:
                _compare_expected(errors, f"{label}.{k}", got[k], exp[k], tol)
    elif isinstance(exp, list):
        if not isinstance(got, list) or len(got) != len(exp):
            errors.append(f"{label}: list length mismatch expected={len(exp) if isinstance(exp, list) else '?'} got={len(got) if isinstance(got, list) else '?'}")
            return
        for i, (g, e) in enumerate(zip(got, exp)):
            _compare_expected(errors, f"{label}[{i}]", g, e, tol)
    elif isinstance(exp, bool) or exp is None or isinstance(exp, str):
        if got != exp:
            errors.append(f"{label}: expected {exp!r} got {got!r}")
    elif isinstance(exp, (int, float)):
        if not isinstance(got, (int, float)) or isinstance(got, bool):
            errors.append(f"{label}: expected numeric {exp!r} got {got!r}")
        elif isinstance(exp, int) and isinstance(got, int):
            if got != exp:
                errors.append(f"{label}: expected {exp} got {got}")
        elif abs(float(got) - float(exp)) > tol:
            errors.append(f"{label}: expected {exp} got {got}")
    else:
        if got != exp:
            errors.append(f"{label}: expected {exp!r} got {got!r}")


def _expected_wave_measurements(root: Path, rec: dict[str, Any], ann: dict[str, Any], src_arr: np.ndarray) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    fs = float(rec["sampling_frequency_hz"])
    leads = rec["leads"]
    gain = np.asarray(rec["calibration"]["gain_per_mv"], dtype=np.float64)
    baseline = np.asarray(rec["calibration"]["baseline"], dtype=np.float64)
    physical = (src_arr.astype(np.float64) - baseline.reshape(1, -1)) / gain.reshape(1, -1)
    ds = rec["dataset_id"]
    atr_beat_samples: list[int] = []
    if ds == "qtdb":
        atr = wfdb.rdann(str(root / ".cache" / "datasets" / "qtdb" / rec["original_id"]), "atr")
        atr_beat_samples = sorted(int(s) for s, sym in zip(atr.sample, atr.symbol) if str(sym) in BEAT_SYMBOLS)
    beats_by_lead: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for b in ann.get("beats", []):
        beats_by_lead[b["lead"]].append(b)
    rows: list[dict[str, Any]] = []
    for lead, beats in sorted(beats_by_lead.items()):
        if lead not in leads:
            raise ValueError(f"{rec['ecg_id']}: annotation lead {lead} missing from signal leads")
        lead_index = leads.index(lead)
        beats_sorted = sorted(beats, key=lambda x: x["beat_index"])
        for i, beat in enumerate(beats_sorted):
            prev_beat = beats_sorted[i - 1] if i > 0 else None
            qrs, p_wave, t_wave = beat.get("qrs"), beat.get("p"), beat.get("t")
            rr = None
            rr_source = None
            if ds == "qtdb":
                qrs_peak = qrs["peak_sample"]
                if atr_beat_samples:
                    pos = bisect_left(atr_beat_samples, qrs_peak)
                    candidates = [idx for idx in (pos - 1, pos) if 0 <= idx < len(atr_beat_samples)]
                    best_i = min(candidates, key=lambda idx: abs(atr_beat_samples[idx] - qrs_peak))
                    if abs(atr_beat_samples[best_i] - qrs_peak) <= 50 and best_i > 0:
                        rr = (atr_beat_samples[best_i] - atr_beat_samples[best_i - 1]) * 1000.0 / fs
                        rr_source = "nearest consecutive qtdb .atr beat annotations around the q1c annotated beat"
            if rr is None and prev_beat and prev_beat.get("qrs"):
                rr_calc = (qrs["peak_sample"] - prev_beat["qrs"]["peak_sample"]) * 1000.0 / fs
                if rr_calc > 0:
                    rr = rr_calc
                    rr_source = "consecutive manual annotation R peaks in the same lead"
            row: dict[str, Any] = {
                "lead": lead,
                "beat_index": beat["beat_index"],
                "samples": {
                    "p_onset": p_wave.get("onset_sample") if p_wave else None,
                    "p_peak": p_wave.get("peak_sample") if p_wave else None,
                    "p_offset": p_wave.get("offset_sample") if p_wave else None,
                    "qrs_onset": qrs.get("onset_sample"),
                    "r_peak": qrs.get("peak_sample"),
                    "qrs_offset": qrs.get("offset_sample"),
                    "t_onset": t_wave.get("onset_sample") if t_wave else None,
                    "t_peak": t_wave.get("peak_sample") if t_wave else None,
                    "t_offset": t_wave.get("offset_sample") if t_wave else None,
                },
                "times_ms": {
                    "p_onset": p_wave.get("onset_ms") if p_wave else None,
                    "p_peak": p_wave.get("peak_ms") if p_wave else None,
                    "p_offset": p_wave.get("offset_ms") if p_wave else None,
                    "qrs_onset": qrs.get("onset_ms"),
                    "r_peak": qrs.get("peak_ms"),
                    "qrs_offset": qrs.get("offset_ms"),
                    "t_onset": t_wave.get("onset_ms") if t_wave else None,
                    "t_peak": t_wave.get("peak_ms") if t_wave else None,
                    "t_offset": t_wave.get("offset_ms") if t_wave else None,
                },
                "rr_ms": None, "rr_source": None, "pr_ms": None, "qrs_ms": None,
                "qt_ms": None, "qtc_bazett_ms": None, "qtc_fridericia_ms": None,
                "r_amplitude_mv": None, "p_amplitude_mv": None,
            }
            if rr is not None:
                row["rr_ms"] = round(rr, 3)
                row["rr_source"] = rr_source
            if p_wave:
                pr_ms = (qrs["onset_sample"] - p_wave["onset_sample"]) * 1000.0 / fs
                if pr_ms > 0:
                    row["pr_ms"] = round(pr_ms, 3)
            qrs_ms = (qrs["offset_sample"] - qrs["onset_sample"]) * 1000.0 / fs
            if qrs_ms > 0:
                row["qrs_ms"] = round(qrs_ms, 3)
            if t_wave:
                qt_ms = (t_wave["offset_sample"] - qrs["onset_sample"]) * 1000.0 / fs
                if qt_ms > 0:
                    row["qt_ms"] = round(qt_ms, 3)
                    if row["rr_ms"]:
                        rr_s = row["rr_ms"] / 1000.0
                        row["qtc_bazett_ms"] = round(qt_ms / math.sqrt(rr_s), 3)
                        row["qtc_fridericia_ms"] = round(qt_ms / (rr_s ** (1.0 / 3.0)), 3)
            raw_col = physical[:, lead_index]
            row["r_amplitude_mv"] = round(float(raw_col[qrs["peak_sample"]]) - float(raw_col[qrs["onset_sample"]]), 4)
            if p_wave:
                row["p_amplitude_mv"] = round(float(raw_col[p_wave["peak_sample"]]) - float(raw_col[p_wave["onset_sample"]]), 4)
            if any(row[k] is not None for k in ["rr_ms", "pr_ms", "qrs_ms", "qt_ms", "r_amplitude_mv"]):
                rows.append(row)
    preferred_lead = None
    for candidate in ["ii", "II", leads[0]]:
        if candidate in beats_by_lead:
            preferred_lead = candidate
            break
    recommended = None
    if preferred_lead:
        candidates = [m for m in rows if m["lead"] == preferred_lead]
        if candidates:
            keys = ["rr_ms", "pr_ms", "qrs_ms", "qt_ms", "r_amplitude_mv"]
            def score(m):
                completeness = sum(1 for k in keys if m.get(k) is not None)
                return (-completeness, abs(m["beat_index"] - 4), m["beat_index"])
            best = sorted(candidates, key=score)[0]
            fields = {k: best[k] for k in ["rr_ms", "pr_ms", "qrs_ms", "qt_ms", "qtc_bazett_ms", "qtc_fridericia_ms", "r_amplitude_mv"] if best.get(k) is not None}
            recommended = {
                "ecg_id": rec["ecg_id"], "lead": preferred_lead, "beat_index": best["beat_index"],
                "samples": best["samples"], "times_ms": best["times_ms"], "values": fields,
                "available_fields": sorted(fields.keys()),
            }
    return rows, recommended


def _expected_mitbih_measurements(rec: dict[str, Any], ann: dict[str, Any]) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    fs = float(rec["sampling_frequency_hz"])
    beats = [b for b in ann.get("beats", []) if b.get("lead") is None]
    rows = []
    for i in range(1, len(beats)):
        a, b = beats[i - 1], beats[i]
        rr_ms = (b["sample"] - a["sample"]) * 1000.0 / fs
        if rr_ms <= 0:
            continue
        rows.append({
            "lead": rec["leads"][0], "beat_index": i,
            "start_sample": a["sample"], "end_sample": b["sample"],
            "rr_ms": round(rr_ms, 3), "hr_bpm": round(60000.0 / rr_ms, 3),
            "start_symbol": a["symbol"], "end_symbol": b["symbol"],
        })
    preferred = [r for r in rows if r["start_symbol"] == "N" and r["end_symbol"] == "N"] or rows
    mid = len(preferred) // 2
    return rows, (preferred[mid] if preferred else None)


def _expected_heart_rate(rec: dict[str, Any], ann: dict[str, Any], exp_rows: list[dict[str, Any]], focus_rr: dict[str, Any] | None, lead: str | None) -> dict[str, float] | None:
    """Heart rate recomputed from the annotation itself: cycles between the first and the last R peak, not a mean of rows."""
    fs = float(rec["sampling_frequency_hz"])
    if rec["dataset_id"] == "mit-bih-arrhythmia":
        if focus_rr is None:
            return None
        centre = (focus_rr["start_sample"] + focus_rr["end_sample"]) / 2.0
        peaks = [b["sample"] for b in ann["beats"] if b.get("lead") is None and abs(b["sample"] - centre) <= 5.0 * fs]
    elif rec["dataset_id"] == "ludb":
        peaks = [b["qrs"]["peak_sample"] for b in ann["beats"] if b["lead"] == lead]
    else:  # qtdb: the annotated beats have their RR only in the .atr file, so the recomputed rows are used
        rr = [r["rr_ms"] for r in exp_rows if r["lead"] == lead and r["rr_ms"]]
        return {"value_bpm": 60000.0 * len(rr) / math.fsum(rr), "n_cycles": len(rr)} if len(rr) >= 3 else None
    cycles = len(peaks) - 1
    if cycles < 3:
        return None
    return {"value_bpm": 60.0 * fs * cycles / (max(peaks) - min(peaks)), "n_cycles": cycles}


def _qtc_errors(ecg_id: str, beats: list[dict[str, Any]]) -> list[str]:
    """QTc by both formulas, recomputed by raising RR to a power (independent of the generator's code path)."""
    out = []
    for b in beats:
        qt, rr = b.get("qt_ms"), b.get("rr_ms")
        for field, power in (("qtc_bazett_ms", 0.5), ("qtc_fridericia_ms", 1.0 / 3.0)):
            expected = qt * (1000.0 / rr) ** power if qt and rr else None
            actual = b.get(field)
            if (expected is None) != (actual is None) or (expected is not None and abs(expected - actual) > 0.01):
                out.append(f"{ecg_id}: {field} of {b.get('lead')} beat {b.get('beat_index')} is {actual}, expected {expected}")
    return out


def validate_measurements(root: Path = ROOT) -> dict[str, Any]:
    errors: list[str] = []
    records = _load_records(root)
    checked = 0
    available = 0
    for ecg_id, rec in records.items():
        mp = root / "medical" / "measurements" / f"{ecg_id}.json"
        if not mp.exists():
            errors.append(f"{ecg_id}: measurement file missing")
            continue
        meas = read_json(mp)
        if meas.get("ecg_id") != ecg_id:
            errors.append(f"{ecg_id}: measurement ecg_id mismatch")
        tol = meas.get("tolerance", {})
        if tol.get("interval_ms") != 20.0:
            errors.append(f"{ecg_id}: interval tolerance must be 20 ms (not inflated)")
        if tol.get("amplitude_mv") != 0.06:
            errors.append(f"{ecg_id}: amplitude tolerance must be 0.06 mV")
        if not tol.get("justification"):
            errors.append(f"{ecg_id}: tolerance justification missing")
        if not meas.get("limitations"):
            errors.append(f"{ecg_id}: measurement limitations missing")
        ds = rec["dataset_id"]
        if not meas.get("available"):
            if meas.get("beats") or meas.get("recommended") or meas.get("heart_rate"):
                errors.append(f"{ecg_id}: unavailable measurement has beats/recommended")
            if not meas.get("reason"):
                errors.append(f"{ecg_id}: unavailable measurement missing reason")
            checked += 1
            continue
        available += 1
        ann_path = root / "medical" / "annotations" / f"{ecg_id}.json"
        ann = read_json(ann_path)
        hea_rel = next(f["path"] for f in rec["original_files"] if f["path"].endswith(".hea"))
        hea_path = root / ".cache" / "datasets" / ds / hea_rel
        src_arr, hdr = decode_signal(hea_path)
        recomputed: dict[tuple[str, int], dict[str, Any]] = {}
        if ds in {"ludb", "qtdb"}:
            exp_rows, exp_recommended = _expected_wave_measurements(root, rec, ann, src_arr)
            if canonical_json_bytes(meas.get("beats")) == canonical_json_bytes(exp_rows):
                pass
            else:
                # Report detailed mismatches (raw rows without rounding/tolerance flexibility).
                if len(meas.get("beats", [])) != len(exp_rows):
                    errors.append(f"{ecg_id}: measurement row count {len(meas.get('beats', []))} != expected {len(exp_rows)}")
                else:
                    _compare_expected(errors, f"{ecg_id}.beats", meas.get("beats"), exp_rows)
            _compare_expected(errors, f"{ecg_id}.recommended", meas.get("recommended"), exp_recommended)
        elif ds == "mit-bih-arrhythmia":
            exp_rows, exp_recommended = _expected_mitbih_measurements(rec, ann)
            if canonical_json_bytes(meas.get("beats")) != canonical_json_bytes(exp_rows):
                if len(meas.get("beats", [])) != len(exp_rows):
                    errors.append(f"{ecg_id}: MIT-BIH measurement row count {len(meas.get('beats', []))} != expected {len(exp_rows)}")
                else:
                    _compare_expected(errors, f"{ecg_id}.beats", meas.get("beats"), exp_rows)
            _compare_expected(errors, f"{ecg_id}.recommended", meas.get("recommended"), exp_recommended)
        else:
            errors.append(f"{ecg_id}: measurement available for dataset without annotation reference {ds}")
            checked += 1
            continue
        if ds in {"ludb", "qtdb"}:
            errors.extend(_qtc_errors(ecg_id, meas.get("beats") or []))
        expected_rate = _expected_heart_rate(rec, ann, exp_rows, exp_recommended, meas.get("preferred_lead"))
        rate = meas.get("heart_rate")
        if (rate is None) != (expected_rate is None):
            errors.append(f"{ecg_id}: heart_rate {rate} != expected {expected_rate}")
        elif rate is not None and (
            abs(rate["value_bpm"] - expected_rate["value_bpm"]) > 0.051 or rate["n_cycles"] != expected_rate["n_cycles"] or rate["lead"] != meas.get("preferred_lead")
        ):
            errors.append(f"{ecg_id}: heart_rate {rate} != expected {expected_rate}")
        checked += 1
    ref_path = root / "tests" / "reference" / "reference_measurements.json"
    if not ref_path.exists():
        errors.append("tests/reference/reference_measurements.json missing")
    else:
        ref = read_json(ref_path)["records"]
        if set(ref) != set(records):
            errors.append("reference_measurements.json record set mismatch")
        for ecg_id, rec in records.items():
            mm = read_json(root / "medical" / "measurements" / f"{ecg_id}.json")
            r = ref.get(ecg_id, {})
            if r.get("available") != mm.get("available") or r.get("recommended") != mm.get("recommended") or r.get("tolerance") != mm.get("tolerance"):
                errors.append(f"{ecg_id}: tests/reference_measurements.json out of sync with medical measurements")
    errors.extend(_orphan_errors(root, "medical/measurements", "*.json", set(records)))
    return _result("measurements", errors, {"records_checked": checked, "records_with_measurements": available})


def _expected_focus(record: dict[str, Any], meas: dict[str, Any], ann: dict[str, Any]) -> dict[str, Any] | None:
    rec = meas.get("recommended")
    if rec:
        if record["dataset_id"] == "mit-bih-arrhythmia":
            mid = (rec["start_sample"] + rec["end_sample"]) / 2.0 / record["sampling_frequency_hz"] * 1000.0
            return {"time_ms": round(mid, 3), "lead": rec["lead"], "reason": "reference RR annotation"}
        times = rec.get("times_ms", {})
        t = times.get("r_peak")
        if t is not None:
            return {"time_ms": round(float(t), 3), "lead": rec["lead"], "reason": "reference annotation beat"}
    if record["dataset_id"] == "vfdb":
        for seg in ann.get("rhythm_annotations", []):
            if seg["rhythm_label"] in {"VF", "VT"}:
                return {"time_ms": round((seg["start_ms"] + seg["end_ms"]) / 2.0, 3), "lead": record["leads"][0], "reason": f"annotated {seg['rhythm_label']} segment"}
    return None


def validate_cases(root: Path = ROOT) -> dict[str, Any]:
    errors: list[str] = []
    records = _load_records(root)
    tax = {x["id"]: x for x in read_json(root / "medical" / "taxonomy" / "taxonomy.json")["items"]}
    criteria = {x["criterion_id"]: x for x in read_json(root / "medical" / "criteria" / "criteria.json")["criteria"]}
    claims = {x["claim_id"]: x for x in read_json(root / "medical" / "evidence" / "claims.json")["claims"]}
    sources = {x["id"] for x in read_json(root / "medical" / "sources" / "sources.json")["sources"]}
    cards = {x["taxonomy_id"]: x for x in read_json(root / "medical" / "knowledge" / "cards.json")["cards"]}
    index = read_json(root / "public" / "data" / "cases" / "index.json")
    rules_doc = read_json(root / "medical" / "mappings" / "diagnosis_mapping_rules.json")
    exclusions = read_json(root / "medical" / "mappings" / "excluded_labels.json")["exclusions"]
    exceptions = read_json(root / "medical" / "review" / "answer_key_exceptions.json")["exceptions"]
    crosscheck_path = root / "medical" / "review" / "answer_key_crosscheck.json"
    contradicted: set[str] = set()
    doubtful: dict[str, set[str]] = defaultdict(set)
    if not crosscheck_path.exists():
        errors.append("medical/review/answer_key_crosscheck.json missing: rebuild cases (build_clinical_cases.py)")
    else:
        crosscheck = read_json(crosscheck_path)
        contradicted = {r["case_id"] for r in crosscheck.get("results", []) if r.get("status") == "contradicted"}
        for r in crosscheck.get("results", []):
            if r.get("status") == "contradicted":
                doubtful[r["case_id"]].add(r["taxonomy_id"])
        if "не является экспертной проверкой" not in str(crosscheck.get("disclaimer", "")).lower():
            errors.append("answer_key_crosscheck.json must state that it is not an expert review")
    expert_reviews = read_json(root / "medical" / "review" / "expert_reviews.json")["reviews"]
    errors.extend(expert_review_errors(expert_reviews))
    reviewed_cases = approved_review_ids(expert_reviews)["case_id"]
    groups_doc = read_json(root / "medical" / "cases" / "canonical_groups.json")
    canonical = groups_doc["groups"]
    null_option = groups_doc["null_option"]
    non_answer = set(groups_doc["non_answer_topics"]["ids"])
    never_wrong = groups_doc["distractors"]["never_wrong_together"]["rules"]
    case_numbers = read_json(root / "medical" / "cases" / "case_numbers.json")["numbers"]
    if len(set(case_numbers.values())) != len(case_numbers):
        errors.append("medical/cases/case_numbers.json reuses a case number")
    metadata_terms = read_json(root / "medical" / "mappings" / "metadata_terms_ru.json")
    comment_translations = read_json(root / "medical" / "mappings" / "source_comments_ru.json")["comments"]
    protocol_options = read_json(root / "medical" / "cases" / "protocol_options.json")
    protocol_lists = protocol_options["lists"]
    protocol_builder = ProtocolBuilder(
        protocol_options,
        read_json(root / "medical" / "mappings" / "axis_categories.json"),
        read_json(root / "medical" / "mappings" / "12sl_statements_ru.json"),
    )
    for e in exceptions:
        if str(e.get("reviewer") or "").startswith("pending"):
            doubtful[e.get("case_id")].add(e.get("detail_contains"))
        for key in ("case_id", "rule", "detail_contains", "reason", "reviewer"):
            if not str(e.get(key) or "").strip():
                errors.append(f"answer_key_exceptions.json entry {e.get('case_id')}/{e.get('rule')}: empty {key}")
        if e.get("rule") not in {"R1", "R2", "R3", "R4", "R5", "AMBIGUOUS"}:
            errors.append(f"answer_key_exceptions.json entry {e.get('case_id')}: unknown rule {e.get('rule')}")
        if len(str(e.get("reason") or "")) < 40 or not re.search(r"[А-Яа-яЁё]", str(e.get("reason") or "")):
            errors.append(f"answer_key_exceptions.json entry {e.get('case_id')}/{e.get('rule')}: reason must be Russian, >= 40 characters (shown as review_note)")
    if len(index.get("cases", [])) != len({c.get("case_id") for c in index.get("cases", [])}):
        errors.append("Cases index contains duplicate case_id entries")
    index_by_id = {c["case_id"]: c for c in index.get("cases", [])}
    case_files = sorted((root / "public" / "data" / "cases").glob("case-*.json"))
    if len(case_files) != len(records):
        errors.append(f"Case count {len(case_files)} != record count {len(records)}")
    if index.get("case_count") != len(case_files):
        errors.append(f"Cases index case_count {index.get('case_count')} != case files {len(case_files)}")
    expected_index: dict[str, dict[str, Any]] = {}
    cases_src = read_json(root / "medical" / "cases" / "cases.json")
    src_by_id = {c["case_id"]: c for c in cases_src["cases"]}
    seen_cases = set()
    for p in case_files:
        case = read_json(p)
        cid = case.get("case_id")
        seen_cases.add(cid)
        if cid != p.stem:
            errors.append(f"Case file name mismatch {p.name} vs {cid}")
        if cid not in src_by_id or src_by_id[cid] != case:
            errors.append(f"{cid}: medical/cases/cases.json out of sync with public case")
        if cid not in index_by_id:
            errors.append(f"{cid}: missing from cases index")
        for field in ["case_id", "ecg_id", "title", "display_number", "dataset_id", "normalized_diagnoses", "raw_labels", "tasks", "criteria_ids", "claim_ids", "source_ids", "verification_status", "disclaimer", "limitations", "provenance", "patient_context", "clinical_context"]:
            if field not in case or case[field] is None:
                errors.append(f"{cid}: missing {field}")
        ecg_id = case.get("ecg_id")
        rec = records.get(ecg_id)
        if not rec:
            errors.append(f"{cid}: unknown ecg_id {ecg_id}")
            continue
        if case.get("dataset_id") != rec["dataset_id"] or case.get("dataset_version") != rec["dataset_version"]:
            errors.append(f"{cid}: dataset mismatch")
        if case.get("raw_labels") != rec["labels"]:
            errors.append(f"{cid}: raw labels not preserved verbatim")
        if case.get("normalized_diagnoses") != rec.get("normalized_diagnoses", []):
            errors.append(f"{cid}: normalized diagnoses differ from record mapping")
        if case.get("verification_status") == "expert_reviewed":
            errors.append(f"{cid}: expert review overclaim")
        state = case.get("expert_review_status")
        if state == "expert_reviewed":
            if cid not in reviewed_cases:
                errors.append(f"{cid}: expert_reviewed without an approved physician record (case_id, reviewer, date, verdict approved, notes) in medical/review/expert_reviews.json")
        elif state != expected_review_state(cid, exceptions, contradicted):
            errors.append(f"{cid}: expert_review_status {state!r} != {expected_review_state(cid, exceptions, contradicted)!r} (pending answer-key exceptions and cross-check contradictions make a case disputed)")
        if state == "disputed":
            note = str(case.get("review_note") or "")
            pending_reasons = sorted({e["reason"] for e in exceptions if e["case_id"] == cid and str(e.get("reviewer", "")).startswith("pending")})
            if len(note) < 40 or any(reason not in note for reason in pending_reasons):
                errors.append(f"{cid}: disputed case review_note must contain every pending exception reason")
        elif case.get("review_note") is not None:
            errors.append(f"{cid}: review_note is only allowed for disputed cases")
        number = case_numbers.get(cid)
        if number is None:
            errors.append(f"{cid}: no stable number in medical/cases/case_numbers.json")
        elif case.get("display_number") != number or case.get("title") != f"ЭКГ № {number:03d}":
            errors.append(f"{cid}: title/display_number must be «ЭКГ № {number:03d}» from case_numbers.json")
        if "образовательн" not in case.get("disclaimer", "").lower():
            errors.append(f"{cid}: educational disclaimer missing")
        allowed_context = {"age", "sex", "note", "patient_id"}
        patient_context = case.get("patient_context", {})
        if not isinstance(patient_context, dict) or set(patient_context.keys()) != allowed_context:
            errors.append(f"{cid}: patient_context must contain exactly {sorted(allowed_context)} (possible fabricated anamnesis)")
        meta = rec.get("metadata", {})
        try:
            expected_ctx = build_clinical_context(rec, metadata_terms, comment_translations)
        except ValueError as exc:
            errors.append(f"{cid}: clinical_context cannot be rebuilt from record metadata: {exc}")
            expected_ctx = None
        ctx = case.get("clinical_context") or {}
        if expected_ctx is not None and canonical_json_bytes(ctx) != canonical_json_bytes(expected_ctx):
            errors.append(f"{cid}: clinical_context differs from the record metadata (rebuild cases)")
        meta_text = normalize_text(" ".join(str(x) for x in meta.get("header_comments") or []) + " " + " ".join(f"{k}={v}" for k, v in meta.items() if isinstance(v, str)))
        for key in ("recording_notes", "medications", "source_comments"):
            for item in ctx.get(key) or []:
                original = normalize_text(str(item.get("original") or ""))
                if not original or original not in meta_text:
                    errors.append(f"{cid}: clinical_context.{key} original {item.get('original')!r} is not present in the record metadata (possible fabrication)")
        for field in ["age", "sex", "patient_id"]:
            if patient_context.get(field) != meta.get(field):
                errors.append(f"{cid}: patient_context.{field} differs from dataset record metadata ({patient_context.get(field)!r} != {meta.get(field)!r})")
        if patient_context.get("note") != "Только данные исходной записи, анамнеза нет.":
            errors.append(f"{cid}: patient_context.note is not the canonical non-anamnesis notice")
        expected_summary = {
            "n_leads": rec["n_leads"], "leads": rec["leads"],
            "sampling_frequency_hz": rec["sampling_frequency_hz"],
            "duration_seconds": rec["duration_seconds"],
            "n_samples": rec["n_samples"], "source_format": rec["source_format"],
        }
        if canonical_json_bytes(case.get("ecg_summary")) != canonical_json_bytes(expected_summary):
            errors.append(f"{cid}: ecg_summary differs from source record metadata")
        meas_path = root / "medical" / "measurements" / f"{ecg_id}.json"
        ann_path = root / "medical" / "annotations" / f"{ecg_id}.json"
        ann_doc = read_json(ann_path) if ann_path.exists() else {"rhythm_annotations": []}
        meas_doc = read_json(meas_path) if meas_path.exists() else {"recommended": None}
        errors.extend(protocol_errors(case, rec, meas_doc, protocol_lists, doubtful[cid]))
        # Every reference of the protocol (rhythm, axis, ST-T, intervals, rate, conclusion) is rebuilt from
        # the record labels, annotations and measurements; a changed correct option or file is a mismatch.
        try:
            expected_protocol = protocol_builder.build(rec, ann_doc, meas_doc, case, doubtful[cid])
            expected_statements = protocol_builder.machine_statements(rec)
        except Exception as exc:
            errors.append(f"{cid}: protocol cannot be rebuilt from the record: {exc}")
        else:
            if canonical_json_bytes(case.get("protocol")) != canonical_json_bytes(expected_protocol):
                errors.append(f"{cid}: protocol references differ from the ones rebuilt from record labels/annotations/measurements")
            if canonical_json_bytes(case.get("machine_statements")) != canonical_json_bytes(expected_statements):
                errors.append(f"{cid}: machine_statements differ from the 12SL statement of the record")
        expected_focus = _expected_focus(rec, meas_doc, ann_doc)
        if canonical_json_bytes(case.get("focus")) != canonical_json_bytes(expected_focus):
            errors.append(f"{cid}: focus differs from independent reference annotation/measurement focus ({case.get('focus')} != {expected_focus})")
        prov = case.get("provenance", {})
        if prov.get("source_url") != rec["source_url"] or prov.get("prepared_signal_sha256") != rec["prepared_signal"]["sha256"] or prov.get("original_files_fingerprint_sha256") != rec["original_files_fingerprint_sha256"]:
            errors.append(f"{cid}: provenance mismatch with source record")
        if not case["limitations"]:
            errors.append(f"{cid}: limitations missing")
        tasks = case.get("tasks", [])
        if not tasks:
            errors.append(f"{cid}: no tasks")
        if sum(int(t.get("weight", 0)) for t in tasks) != 100:
            errors.append(f"{cid}: task weights do not sum to 100")
        graded_fields = [f for s in (case.get("protocol") or {}).get("steps", []) for f in s["fields"] if f["graded"] and f["input"] != "task"]
        if case.get("max_score") != 100 + 10 * len(graded_fields) or case.get("passing_score") not in {60, 70, 75, 80}:
            errors.append(f"{cid}: invalid max/passing score")
        task_ids = set()
        task_criteria_all: set[str] = set()
        task_claims_all: set[str] = set()
        for t in tasks:
            tid = t.get("task_id")
            if not tid or tid in task_ids:
                errors.append(f"{cid}: missing/duplicate task_id {tid}")
            task_ids.add(tid)
            if not t.get("prompt") or not t.get("explanation"):
                errors.append(f"{cid} {tid}: missing prompt/explanation")
            if t.get("weight") is None or int(t["weight"]) <= 0:
                errors.append(f"{cid} {tid}: invalid weight")
            if not t.get("criteria_ids"):
                errors.append(f"{cid} {tid}: no linked criteria")
            if not t.get("claim_ids"):
                errors.append(f"{cid} {tid}: no linked claims")
            for c in t.get("criteria_ids", []):
                if c not in criteria:
                    errors.append(f"{cid} {tid}: unknown criterion {c}")
                task_criteria_all.add(c)
            for cl in t.get("claim_ids", []):
                if cl not in claims:
                    errors.append(f"{cid} {tid}: unknown claim {cl}")
                task_claims_all.add(cl)
            ttype = t.get("type")
            scoped = [(tid, t)] if ttype == "multi_select" else [(f"{tid}/{g.get('id')}", g) for g in t.get("groups") or []]
            for scope, holder in scoped:
                for o in holder.get("options") or []:
                    errors.extend(rationale_errors(f"{cid} {scope}.{o.get('id')}", o.get("rationale"), claims, rec))
            if ttype == "multi_select":
                opts = t.get("options", [])
                opt_ids = [o["id"] for o in opts]
                if len(opt_ids) != len(set(opt_ids)):
                    errors.append(f"{cid} {tid}: duplicate options")
                if any(not o.get("label") for o in opts):
                    errors.append(f"{cid} {tid}: empty option label")
                correct = t.get("correct_ids", [])
                if not correct or not set(correct) <= set(opt_ids):
                    errors.append(f"{cid} {tid}: correct_ids missing from options")
                if tid.endswith("-diagnosis"):
                    if sorted(correct) != sorted(nd["taxonomy_id"] for nd in case["normalized_diagnoses"] if nd["taxonomy_id"] not in non_answer):
                        errors.append(f"{cid}: diagnosis correct_ids mismatch")
                    if len(opts) < 4 or len(set(correct)) >= len(opts):
                        errors.append(f"{cid} {tid}: diagnostic multi_select needs >= 4 options and at least one wrong option")
                if tid.endswith("-annotations"):
                    expected = sorted(s for s, cnt in rec.get("labels", {}).get("beat_symbol_counts", {}).items() if cnt > 0)
                    if sorted(correct) != expected:
                        errors.append(f"{cid}: annotation correct_ids mismatch")
                if len(opts) < 1:
                    errors.append(f"{cid} {tid}: empty options")
                if t.get("scoring", {}).get("mode") != "partial_multi_select":
                    errors.append(f"{cid} {tid}: unexpected scoring mode")
            elif ttype == "grouped_select":
                groups = t.get("groups", [])
                if [g.get("id") for g in groups] != [g["id"] for g in canonical]:
                    errors.append(f"{cid} {tid}: groups must be the canonical set {[g['id'] for g in canonical]} in order")
                canonical_by_id = {g["id"]: g for g in canonical}
                flat = []
                for g in groups:
                    opts = g.get("options", [])
                    opt_ids = [o["id"] for o in opts]
                    spec = canonical_by_id.get(g.get("id"), {"sections": [], "label": None})
                    if g.get("label") != spec.get("label"):
                        errors.append(f"{cid} {tid}/{g.get('id')}: group label differs from canonical_groups.json")
                    if len(opt_ids) != len(set(opt_ids)):
                        errors.append(f"{cid} {tid}/{g.get('id')}: duplicate options")
                    if len(opts) < 4 or null_option["id"] not in opt_ids:
                        errors.append(f"{cid} {tid}/{g.get('id')}: group needs >= 4 options including the null option")
                    correct = g.get("correct_ids", [])
                    if not correct or not set(correct) <= set(opt_ids):
                        errors.append(f"{cid} {tid}/{g.get('id')}: correct_ids invalid")
                    if null_option["id"] in correct and len(correct) != 1:
                        errors.append(f"{cid} {tid}/{g.get('id')}: null option cannot be combined with findings")
                    for o in opts:
                        if o["id"] == null_option["id"]:
                            continue
                        if o["id"] not in tax:
                            errors.append(f"{cid} {tid}: unknown taxonomy id {o['id']}")
                        elif tax[o["id"]]["section"] not in spec["sections"]:
                            errors.append(f"{cid} {tid}/{g.get('id')}: option from a section outside the group {o['id']}")
                    flat.extend(c for c in correct if c != null_option["id"])
                expected = sorted(nd["taxonomy_id"] for nd in case["normalized_diagnoses"] if nd["taxonomy_id"] not in non_answer)
                if sorted(flat) != expected:
                    errors.append(f"{cid}: grouped correct_ids mismatch")
                if t.get("scoring", {}).get("mode") != "weighted_grouped_partial":
                    errors.append(f"{cid} {tid}: unexpected grouped scoring mode")
            elif ttype == "numeric":
                ans = t.get("answer", {})
                val = ans.get("value")
                if not isinstance(val, (int, float)) or not math.isfinite(val):
                    errors.append(f"{cid} {tid}: invalid numeric answer")
                if ans.get("unit") != "ms" or ans.get("tolerance") != 20.0 or ans.get("tolerance_type") != "absolute":
                    errors.append(f"{cid} {tid}: invalid numeric answer metadata/tolerance")
                if t.get("scoring", {}).get("mode") != "numeric_within_tolerance":
                    errors.append(f"{cid} {tid}: unexpected numeric scoring mode")
                meas = read_json(root / "medical" / "measurements" / f"{ecg_id}.json")
                if not meas.get("available"):
                    errors.append(f"{cid} {tid}: numeric task on record without reference measurements")
                else:
                    if rec["dataset_id"] == "mit-bih-arrhythmia":
                        ref = meas.get("recommended")
                        if not ref or abs(float(ans["value"]) - float(ref["rr_ms"])) > 0.01:
                            errors.append(f"{cid} {tid}: numeric answer does not match MIT-BIH reference RR")
                    else:
                        ref = t.get("reference", {})
                        field = ref.get("field")
                        found = [b for b in meas["beats"] if b["lead"] == ref.get("lead") and b["beat_index"] == ref.get("beat_index")]
                        if not field or not found or found[0].get(field) is None:
                            errors.append(f"{cid} {tid}: reference beat/field missing")
                        elif abs(float(ans["value"]) - float(found[0][field])) > 0.01:
                            errors.append(f"{cid} {tid}: numeric answer {ans['value']} != reference {found[0][field]}")
                        if ref.get("samples") != found[0].get("samples"):
                            errors.append(f"{cid} {tid}: reference samples mismatch")
                stated = f"{val:.1f}".removesuffix(".0").replace(".", ",")
                if f"= {stated} мс" not in t.get("explanation", ""):
                    errors.append(f"{cid} {tid}: explanation does not state numeric reference")
            else:
                errors.append(f"{cid} {tid}: unknown task type {ttype}")
            # Correct answer must not be an option in a different form? checked above.
        key_topics = {nd["taxonomy_id"] for nd in case["normalized_diagnoses"] if nd["taxonomy_id"] not in non_answer}
        not_wrong = {x for r in never_wrong if set(r["when_all"]) <= key_topics for x in r["not_wrong"]}
        findings = answer_key_findings(case, rec, rules_doc, exclusions, non_answer, not_wrong)
        for message in unwaived(cid, findings, exceptions):
            errors.append(f"{cid}: answer key {message}")
        for e in exceptions:
            if e["case_id"] == cid and e["rule"] == "AMBIGUOUS" and e["detail_contains"] not in key_topics:
                errors.append(f"{cid}: AMBIGUOUS exception names {e['detail_contains']}, which is not a correct answer of the case")
        if set(case["criteria_ids"]) != task_criteria_all:
            errors.append(f"{cid}: case criteria_ids differ from union of task criteria")
        if set(case["claim_ids"]) != task_claims_all:
            errors.append(f"{cid}: case claim_ids differ from union of task claims")
        expected_sources = {claims[c]["source_id"] for c in task_claims_all}
        if set(case["source_ids"]) != expected_sources:
            errors.append(f"{cid}: case source_ids differ from claim sources")
        for s in case["source_ids"]:
            if s not in sources:
                errors.append(f"{cid}: unknown source_id {s}")
        for nd in case["normalized_diagnoses"]:
            if nd["taxonomy_id"] not in tax:
                errors.append(f"{cid}: normalized diagnosis not in taxonomy")
        # Source-traceability for each normalized diagnosis: must have card with claim or explicit draft limitation.
        draft_topics = [nd["taxonomy_id"] for nd in case["normalized_diagnoses"] if cards.get(nd["taxonomy_id"], {}).get("verification_status") == "draft"]
        if draft_topics and not any("draft" in lim for lim in case["limitations"]):
            errors.append(f"{cid}: case includes draft topics {draft_topics} without draft limitation disclosure")
        expected_index[cid] = {
            "case_id": cid,
            "ecg_id": ecg_id,
            "title": case["title"],
            "display_number": case.get("display_number"),
            "expert_review_status": case.get("expert_review_status"),
            "dataset_id": rec["dataset_id"],
            "dataset_version": rec["dataset_version"],
            "difficulty": case["difficulty"],
            "sections": sorted({tax[nd["taxonomy_id"]]["section"] for nd in case["normalized_diagnoses"]}),
            "section_titles": sorted({tax[nd["taxonomy_id"]]["section_title"] for nd in case["normalized_diagnoses"]}),
            "has_measurements": bool(meas_doc.get("available")),
            "has_annotations": bool(ann_doc.get("available")),
            "task_types": sorted({t["type"] for t in tasks}),
            "n_tasks": len(tasks),
            "focus": case.get("focus"),
            "n_leads": rec["n_leads"],
            "duration_seconds": rec["duration_seconds"],
            "sampling_frequency_hz": rec["sampling_frequency_hz"],
            "normalized_taxonomy_ids": sorted({nd["taxonomy_id"] for nd in case["normalized_diagnoses"]}),
            "case_path": f"cases/{cid}.json",
        }
    if set(index_by_id) != set(expected_index):
        errors.append(f"Cases index id set mismatch: missing={sorted(set(expected_index)-set(index_by_id))[:5]} extra={sorted(set(index_by_id)-set(expected_index))[:5]}")
    for cid, exp_entry in expected_index.items():
        if cid in index_by_id and canonical_json_bytes(index_by_id[cid]) != canonical_json_bytes(exp_entry):
            errors.append(f"{cid}: cases index metadata out of sync with case file")
    if set(records) != {c.get("ecg_id") for c in [read_json(p) for p in case_files]}:
        errors.append("Not every record has exactly one case")
    # medical/cases/cases.json is the canonical case set: exactly the published cases, no ghosts.
    src_ids = [c.get("case_id") for c in cases_src.get("cases", [])]
    if len(src_ids) != len(set(src_ids)):
        errors.append("medical/cases/cases.json contains duplicate case_id entries")
    if set(src_ids) != seen_cases:
        errors.append(f"medical/cases/cases.json case set differs from public cases: extra={sorted(set(src_ids) - seen_cases)[:5]} missing={sorted(seen_cases - set(src_ids))[:5]}")
    if cases_src.get("case_count") != len(src_ids):
        errors.append(f"medical/cases/cases.json case_count {cases_src.get('case_count')} != entries {len(src_ids)}")
    return _result("cases", errors, {"cases_checked": len(case_files), "tasks": sum(len(read_json(p)["tasks"]) for p in case_files)})


def validate_licenses(root: Path = ROOT) -> dict[str, Any]:
    errors: list[str] = []
    registry = read_json(root / "medical" / "datasets" / "registry.json")
    ds_reg = {d["id"]: d for d in registry["datasets"]}
    for d in registry["datasets"]:
        if d["license"] not in ALLOWED_DATASET_LICENSES:
            errors.append(f"Dataset {d['id']}: license {d['license']} not in allowlist")
        if not d.get("license_url") or not d.get("url"):
            errors.append(f"Dataset {d['id']}: missing license/source URL")
    for p in _record_paths(root):
        rec = read_json(p)
        reg = ds_reg.get(rec["dataset_id"])
        if not reg:
            errors.append(f"{rec['ecg_id']}: dataset not in registry")
            continue
        if rec["license"] != reg["license"] or rec.get("license_url") != reg["license_url"]:
            errors.append(f"{rec['ecg_id']}: license mismatch with dataset registry")
        if rec.get("publish_permission") != "allowed_by_dataset_license":
            errors.append(f"{rec['ecg_id']}: publish permission not allowed/cleared")
    sources = read_json(root / "medical" / "sources" / "sources.json")["sources"]
    for s in sources:
        if not s.get("license") or not s.get("license_url"):
            errors.append(f"Source {s['id']}: license/attribution info missing")
        if s.get("expert_review_status") != "not_expert_reviewed":
            errors.append(f"Source {s['id']}: expert review overclaim")
    claims = read_json(root / "medical" / "evidence" / "claims.json")["claims"]
    for c in claims:
        if len(c["quote"]) > 1200:
            errors.append(f"Claim {c['claim_id']}: quote too long for short-quote policy")
    gitignore = (root / ".gitignore")
    if not gitignore.exists() or ".cache/" not in gitignore.read_text():
        errors.append(".gitignore must exclude .cache/ (full third-party source/dataset cache)")
    # No full third-party documents accidentally committed in repository content.
    forbidden_dirs = {".cache", "node_modules", ".venv", "dist", "tmp", ".git", ".stryker-tmp", "playwright-report", "test-results"}
    for dirpath, dirnames, filenames in __import__("os").walk(root):
        dirnames[:] = [d for d in dirnames if d not in forbidden_dirs]
        for fn in filenames:
            if fn.lower().endswith((".pdf", ".epub", ".docx")):
                errors.append(f"Copyrighted/full document artifact found in repo content: {Path(dirpath, fn).relative_to(root)}")
    for required in ["LICENSE", "LICENSE-CONTENT.md", "NOTICE.md", "MEDICAL_REVIEW_REQUIRED.md"]:
        if not (root / required).exists():
            errors.append(f"Required licensing/review document missing: {required}")
    return _result("licenses", errors, {"datasets": len(registry["datasets"]), "sources": len(sources), "claims": len(claims)})


def detect_duplicates(root: Path = ROOT) -> dict[str, Any]:
    errors: list[str] = []
    records = {p.stem: read_json(p) for p in _record_paths(root)}
    by_dataset = defaultdict(list)
    by_orig_fp = defaultdict(list)
    by_prepared = defaultdict(list)
    by_patient = defaultdict(list)
    for ecg_id, rec in records.items():
        by_dataset[(rec["dataset_id"], rec["original_id"])].append(ecg_id)
        by_orig_fp[rec["original_files_fingerprint_sha256"]].append(ecg_id)
        by_prepared[rec["prepared_signal"]["sha256"]].append(ecg_id)
        pid = (rec["dataset_id"], rec.get("metadata", {}).get("patient_id"))
        if pid[1]:
            by_patient[pid].append(ecg_id)
    for key, ids in by_dataset.items():
        if len(ids) > 1:
            errors.append(f"Duplicate dataset/original_id {key}: {ids}")
    for key, ids in by_orig_fp.items():
        if len(ids) > 1:
            errors.append(f"Duplicate source file fingerprint: {ids}")
    for key, ids in by_prepared.items():
        if len(ids) > 1:
            errors.append(f"Duplicate prepared signal checksum: {ids}")
    repeated_patients = {f"{k[0]}:{k[1]}": v for k, v in by_patient.items() if len(v) > 1}
    return _result("duplicates", errors, {"records_checked": len(records), "repeated_patient_groups": len(repeated_patients)}, repeated_patients=repeated_patients)


def check_coverage(root: Path = ROOT) -> dict[str, Any]:
    """Build coverage matrix and missing-material reports; returns errors/results."""
    from coverage_report import build_coverage  # local module

    return build_coverage(root)


def _threshold_in_text(value: float | int, unit: str, text: str) -> bool:
    def present(num: float | int) -> bool:
        candidates = []
        if float(num).is_integer():
            candidates += [str(int(num)), f"{int(num)}"]
        else:
            candidates += [f"{num:g}", f"{float(num):.1f}", str(num)]
        candidates += [cand.replace(".", ",") for cand in candidates if "." in cand]
        for cand in candidates:
            # number must not be embedded in a longer number
            if re.search(rf"(?<![\d.])(?<!\d,){re.escape(cand)}(?![\d.])(?!,\d)", text):
                return True
        return False

    if present(value):
        return True
    # Unit-aware conversions used by source wording (e.g. 3000 ms ↔ "3 seconds").
    if unit == "ms" and float(value) >= 1000 and present(float(value) / 1000):
        return True
    if unit in {"s", "seconds"} and present(float(value) * 1000):
        return True
    if unit == "mm" and present(float(value) * 0.1):  # mm ↔ mV at 10 mm/mV
        return True
    if unit == "mV" and present(float(value) * 10):
        return True
    return False


# Labels that contain digits but state no value: leads (V1, V1–V6, V5/V6, V4R) and letter-bound digits (QRS2, T3).
_LEAD_RE = re.compile(r"\bV\d{1,2}R?(?:\s*[-–—/,]\s*V?\d{1,2}R?(?![\d.:%]))*", re.IGNORECASE)
_S1Q3T3_RE = re.compile(r"\bS\s?(?:1|I)\s?Q\s?(?:3|III)\s?T\s?(?:3|III)\b", re.IGNORECASE)
_REFERENCE_RE = re.compile(r"\[\d+(?:\s*[,–-]\s*\d+)*\]")
_RATIO_RE = re.compile(r"(?<![\d.,:])(\d+)\s?:\s?(\d+)(?!\d|:\d)")
_NUMBER_RE = re.compile(r"(?<![^\W\d_])(?<!\d)(?<!\d[.,])\d+(?:[.,]\d+)?(?!\d)")
_YEAR_RE = re.compile(r"(?:19|20)\d\d")
# "one" is left out on purpose: it is too common in prose to count as evidence for the value 1.
_NUMBER_WORDS = {
    "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10, "twelve": 12,
    "два": 2, "две": 2, "двух": 2, "три": 3, "трех": 3, "трёх": 3, "четыре": 4, "четырех": 4, "четырёх": 4,
    "пять": 5, "пяти": 5, "шесть": 6, "шести": 6, "десять": 10, "десяти": 10, "двенадцать": 12, "двенадцати": 12,
}


def _numeric_facts(text: str) -> tuple[set[str], list[str]]:
    """Split prose into named patterns/ratios ("S1Q3T3", "2:1") and plain numbers ("0.5").

    Lead names and bracketed reference numbers are not values and are dropped.
    """
    text = _REFERENCE_RE.sub(" ", normalize_text(text))
    composite: set[str] = set()
    if _S1Q3T3_RE.search(text):
        composite.add("S1Q3T3")
        text = _S1Q3T3_RE.sub(" ", text)
    text = _LEAD_RE.sub(" ", text)
    composite |= {f"{a}:{b}" for a, b in _RATIO_RE.findall(text)}
    text = _RATIO_RE.sub(" ", text)
    return composite, [f"{float(m.group().replace(',', '.')):g}" for m in _NUMBER_RE.finditer(text)]


PROTOCOL_INTERVALS = {"pq_ms": "pr_ms", "qrs_ms": "qrs_ms", "qt_ms": "qt_ms", "qtc_bazett_ms": "qtc_bazett_ms", "qtc_fridericia_ms": "qtc_fridericia_ms"}


def protocol_errors(case: dict[str, Any], rec: dict[str, Any], meas: dict[str, Any], lists: dict[str, Any], doubtful: set[str]) -> list[str]:
    """Protocol references against the record itself (decision D-06); shape rules are in models.py."""
    cid = case["case_id"]
    out: list[str] = []
    values = {f: (meas.get("recommended") or {}).get("values", {}).get(k) for f, k in PROTOCOL_INTERVALS.items()}
    values["hr_bpm"] = (meas.get("heart_rate") or {}).get("value_bpm")
    topics = {nd["taxonomy_id"] for nd in case["normalized_diagnoses"]}
    for step in (case.get("protocol") or {}).get("steps", []):
        for field in step["fields"]:
            where, ref = f"{cid} protocol/{field['field_id']}", field.get("reference") or {}
            task = next((t for t in case["tasks"] if t["task_id"] == field.get("task_ref")), None)
            if field["input"] == "task" and task is None:
                out.append(f"{where}: task_ref is not a task of the case")
            if field["input"] == "task" and task and (task.get("answer") or {}).get("value") != ref.get("value"):
                out.append(f"{where}: reference differs from the answer of the task")
            if field["input"] == "select" and field.get("options_ref") not in lists:
                out.append(f"{where}: unknown options_ref {field.get('options_ref')}")
                continue
            if not field["graded"]:
                if ref:
                    out.append(f"{where}: a self-check field has a reference")
                continue
            if "annotation_file" in ref and ref["annotation_file"] != f"medical/annotations/{rec['ecg_id']}.json":
                out.append(f"{where}: annotation_file {ref['annotation_file']!r} is not the annotation of record {rec['ecg_id']}")
            if ref.get("source") == "manual_annotation" and field["input"] == "select" and (
                field["field_id"] != "rhythm" or rec["dataset_id"] not in {"mit-bih-arrhythmia", "vfdb"}
            ):
                out.append(f"{where}: only the rhythm of a record with rhythm annotations has a manual-annotation option")
            if rec["dataset_id"] == "ecg-fragment-dangerous-arrhythmia":
                out.append(f"{where}: the fragment label is a folder category, not a physician label")
            if field["field_id"] in values:
                tolerance = 5.0 if field["field_id"] == "hr_bpm" else 20.0
                if ref.get("source") != "manual_annotation" or values.get(field["field_id"]) is None or ref["value"] != values[field["field_id"]]:
                    out.append(f"{where}: value {ref.get('value')} is not the annotated {values.get(field['field_id'])}")
                if ref.get("tolerance") != tolerance:
                    out.append(f"{where}: tolerance must be {tolerance}")
            if field["input"] == "select":
                options = {o["id"]: o for o in lists[field["options_ref"]]["options"]}
                correct = ref.get("correct_ids") or []
                if len(correct) != 1 or correct[0] not in options:
                    out.append(f"{where}: needs exactly one correct option of the list, got {correct}")
                    continue
                linked = set(options[correct[0]].get("taxonomy_ids") or [])
                if field["options_ref"] == "protocol_rhythms" and ref["source"] == "physician_label" and not linked & topics:
                    out.append(f"{where}: {correct[0]} is not a label of the record")
                if linked & doubtful:
                    out.append(f"{where}: graded although the topic is disputed")
    statements = rec.get("labels", {}).get("ptbxlplus_12sl")
    if bool(statements) != bool(case.get("machine_statements")):
        out.append(f"{cid}: machine_statements must be present exactly for records with a 12SL statement")
    return out


def rationale_errors(where: str, rationale: dict[str, Any] | None, claims: dict[str, dict[str, Any]], rec: dict[str, Any]) -> list[str]:
    """An option rationale cites known claims, and every number in it comes from them or from the beat counts of the record."""
    if not rationale:
        return [f"{where}: option has no rationale"]
    linked = [claims[c] for c in rationale.get("claim_ids", []) if c in claims]
    out = [f"{where}: unknown claim {c} in the rationale" for c in rationale.get("claim_ids", []) if c not in claims]
    text = str(rationale.get("text", ""))
    counts = {str(n) for n in (rec.get("labels", {}).get("beat_symbol_counts") or {}).values()}
    stated = re.search(r"таких комплексов: (\d+)\.", text)
    if stated:
        if stated.group(1) not in counts:
            out.append(f"{where}: beat count {stated.group(1)} is not in the record annotation")
        text = text.replace(stated.group(0), "")
    return out + [f"{where}: number {n} of the rationale is not in its claim quotations" for n in unsupported_numbers(text, linked)]


def unsupported_numbers(text: str, claims: list[dict[str, Any]], topic_name: str = "") -> list[str]:
    """Numbers of a text that no quotation of its own claims contains (guards against invented thresholds).

    Besides the quotation itself, a ratio may come from the topic name ("АВ-проведение 1:1") and a year may be
    the publication year of a cited document. Only the presence of a number is checked, not its sign or unit.
    """
    quoted_composite, _ = _numeric_facts(topic_name)
    quoted_numbers: set[str] = set()
    years: set[str] = set()
    for claim in claims:
        composite, numbers = _numeric_facts(str(claim.get("quote", "")))
        quoted_composite |= composite
        quoted_numbers |= set(numbers)
        words = re.findall(r"[^\W\d_]+", str(claim.get("quote", "")).lower())
        quoted_numbers |= {str(_NUMBER_WORDS[w]) for w in words if w in _NUMBER_WORDS}
        years |= set(_YEAR_RE.findall(f"{claim.get('source_id', '')} {claim.get('publication_date', '')}"))
    composite, numbers = _numeric_facts(text)
    missing = sorted(composite - quoted_composite)
    missing += [n for n in dict.fromkeys(numbers) if n not in quoted_numbers and n not in years]
    return missing


def validate_knowledge(root: Path = ROOT) -> dict[str, Any]:
    """Validate knowledge cards, criteria, mappings and threshold traceability."""
    errors: list[str] = []
    med = root / "medical"
    tax_items = read_json(med / "taxonomy" / "taxonomy.json")["items"]
    tax_ids = {t["id"] for t in tax_items}
    topic_names = {f"Card {t['id']}": t["name_ru"] for t in tax_items}
    cards_doc = read_json(med / "knowledge" / "cards.json")
    cards = cards_doc["cards"]
    criteria_doc = read_json(med / "criteria" / "criteria.json")
    criteria = criteria_doc["criteria"]
    claims = {c["claim_id"]: c for c in read_json(med / "evidence" / "claims.json")["claims"]}
    sources = {s["id"] for s in read_json(med / "sources" / "sources.json")["sources"]}
    records = _load_records(root)
    case_ids = {p.stem for p in (root / "public" / "data" / "cases").glob("case-*.json")}

    if len(cards) != len(tax_items):
        errors.append(f"Card count {len(cards)} != taxonomy count {len(tax_items)}")
    card_ids = [c["taxonomy_id"] for c in cards]
    if len(card_ids) != len(set(card_ids)):
        errors.append("Duplicate knowledge card taxonomy_id")
    if set(card_ids) != tax_ids:
        errors.append("Knowledge cards do not cover taxonomy exactly")

    def check_block(block: dict[str, Any] | None, where: str, card_status: str) -> None:
        if block is None:
            return
        if not block.get("text"):
            errors.append(f"{where}: empty text block")
        if card_status != "draft" and not block.get("claim_ids"):
            errors.append(f"{where}: sourced card text block lacks claim_ids")
        for cid in block.get("claim_ids", []):
            if cid not in claims:
                errors.append(f"{where}: unknown claim_id {cid}")
        for linked_topic in block.get("taxonomy_ids") or []:
            if linked_topic not in tax_ids:
                errors.append(f"{where}: unknown taxonomy_id {linked_topic}")
            if f"Card {linked_topic}." in f"{where}.":
                errors.append(f"{where}: links the topic to itself")
        linked = [claims[cid] for cid in block.get("claim_ids", []) if cid in claims]
        for number in unsupported_numbers(str(block.get("text", "")), linked, topic_names.get(where.split(".")[0], "")):
            errors.append(f"{where}: number {number} in card prose not found in linked claim quotations")

    for card in cards:
        tid = card["taxonomy_id"]
        if tid not in tax_ids:
            errors.append(f"Card {tid}: not in taxonomy")
        for cid in card.get("claim_ids", []):
            if cid not in claims:
                errors.append(f"Card {tid}: unknown claim {cid}")
        for sid in card.get("source_ids", []):
            if sid not in sources:
                errors.append(f"Card {tid}: unknown source {sid}")
        expected_sources = sorted({claims[c]["source_id"] for c in card.get("claim_ids", []) if c in claims})
        if card.get("source_ids") != expected_sources:
            errors.append(f"Card {tid}: source_ids do not match claim sources")
        for cid in card.get("quantitative_criteria", []):
            if cid not in {c["criterion_id"] for c in criteria}:
                errors.append(f"Card {tid}: unknown criterion {cid}")
        for case_id in card.get("related_cases", []):
            if case_id not in case_ids:
                errors.append(f"Card {tid}: related case {case_id} missing")
        if card.get("expert_review_status") != "not_expert_reviewed":
            errors.append(f"Card {tid}: expert review overclaim")
        if card.get("verification_status") == "draft":
            if card.get("claim_ids"):
                errors.append(f"Card {tid}: draft card must not invent claim links")
            if card.get("definition") is not None:
                errors.append(f"Card {tid}: draft card must not contain fabricated definition")
        else:
            if not card.get("claim_ids"):
                errors.append(f"Card {tid}: sourced card has no claims")
            for field in ["definition", "mechanism", "clinical_significance"]:
                check_block(card.get(field), f"Card {tid}.{field}", card["verification_status"])
            for field in ["mandatory_features", "additional_features", "recognition_algorithm", "differential_diagnosis", "common_mistakes", "criteria_limitations"]:
                for i, block in enumerate(card.get(field, [])):
                    check_block(block, f"Card {tid}.{field}[{i}]", card["verification_status"])
            if card.get("definition") is None:
                errors.append(f"Card {tid}: sourced card lacks definition")

    criterion_ids = [c["criterion_id"] for c in criteria]
    if len(criterion_ids) != len(set(criterion_ids)):
        errors.append("Duplicate criterion_id")
    for crit in criteria:
        cid = crit["criterion_id"]
        for tid in crit.get("taxonomy_ids", []):
            if tid not in tax_ids:
                errors.append(f"Criterion {cid}: unknown taxonomy id {tid}")
        for cl in crit.get("claim_ids", []):
            if cl not in claims:
                errors.append(f"Criterion {cid}: unknown claim {cl}")
        expected_sources = sorted({claims[cl]["source_id"] for cl in crit.get("claim_ids", []) if cl in claims})
        if crit.get("source_ids") != expected_sources:
            errors.append(f"Criterion {cid}: source_ids mismatch")
        for cl in crit.get("claim_ids", []):
            if cl not in claims:
                errors.append(f"Criterion {cid}: missing medical source claim {cl}")
        numeric_threshold = crit.get("threshold")
        numeric_high = crit.get("threshold_high")
        variants = crit.get("variants") or []
        claim_texts = " ".join(normalize_text(claims[cl]["quote"]) for cl in crit.get("claim_ids", []) if cl in claims)
        if isinstance(numeric_threshold, (int, float)):
            if not claim_texts:
                errors.append(f"Criterion {cid}: numeric threshold has no source claims")
            elif not _threshold_in_text(numeric_threshold, str(crit.get("unit", "")), claim_texts):
                errors.append(f"Criterion {cid}: threshold {numeric_threshold} {crit.get('unit')} not traceable to claim quotations")
            if not str(crit.get("unit", "")).strip():
                errors.append(f"Criterion {cid}: numeric criterion has empty unit")
        if isinstance(numeric_high, (int, float)):
            if not claim_texts or not _threshold_in_text(numeric_high, str(crit.get("unit", "")), claim_texts):
                errors.append(f"Criterion {cid}: threshold_high {numeric_high} {crit.get('unit')} not traceable to claim quotations")
            if not str(crit.get("unit", "")).strip():
                errors.append(f"Criterion {cid}: numeric threshold_high has empty unit")
        for v in variants:
            if not isinstance(v, dict):
                errors.append(f"Criterion {cid}: invalid variant")
                continue
            variant_claim = v.get("claim_id")
            if not variant_claim or variant_claim not in claims:
                errors.append(f"Criterion {cid}: variant missing valid claim_id ({variant_claim!r})")
                continue
            v_quote = normalize_text(claims[variant_claim]["quote"])
            v_unit = str(v.get("unit", crit.get("unit", "")))
            if isinstance(v.get("threshold"), (int, float)):
                if not _threshold_in_text(v["threshold"], v_unit, v_quote):
                    errors.append(f"Criterion {cid}: variant threshold {v['threshold']} not found in claim {variant_claim}")
                if not v_unit.strip():
                    errors.append(f"Criterion {cid}: variant numeric threshold has empty unit")
            if isinstance(v.get("threshold_high"), (int, float)):
                if not _threshold_in_text(v["threshold_high"], v_unit, v_quote):
                    errors.append(f"Criterion {cid}: variant threshold_high {v['threshold_high']} not found in claim {variant_claim}")
                if not v_unit.strip():
                    errors.append(f"Criterion {cid}: variant numeric threshold_high has empty unit")
            if v.get("operator") is not None and str(v.get("operator")).strip() not in {">", ">=", "<", "<=", "=", "between"}:
                errors.append(f"Criterion {cid}: variant operator invalid {v.get('operator')!r}")

    mapping_doc = read_json(med / "mappings" / "diagnosis_mapping_rules.json")
    rules = {r["id"]: r for r in mapping_doc["rules"]}
    if len(rules) != len(mapping_doc["rules"]):
        errors.append("Duplicate mapping rule id")
    seen_keys: set[tuple[str, str, str]] = set()
    for rid, r in rules.items():
        key = (r["dataset_id"], r["source_field"], r["source_value"])
        if key in seen_keys:
            errors.append(f"Mapping rule {rid}: duplicate source key {key}")
        seen_keys.add(key)
        for tid in r.get("taxonomy_ids", []):
            if tid not in tax_ids:
                errors.append(f"Mapping rule {rid}: unknown taxonomy id {tid}")
    for ecg_id, rec in records.items():
        for nd in rec.get("normalized_diagnoses", []):
            if nd.get("mapping_rule_id") not in rules:
                errors.append(f"{ecg_id}: normalized diagnosis references unknown mapping rule {nd.get('mapping_rule_id')}")
            if nd.get("taxonomy_id") not in tax_ids:
                errors.append(f"{ecg_id}: normalized diagnosis unknown taxonomy id {nd.get('taxonomy_id')}")
            if nd.get("expert_review_status") != "not_expert_reviewed":
                errors.append(f"{ecg_id}: normalized diagnosis expert review overclaim")
    errors.extend(validate_glossary(root, tax_items, cards))
    return _result("knowledge", errors, {"cards": len(cards), "criteria": len(criteria), "mapping_rules": len(rules)})


def validate_glossary(root: Path, tax_items: list[dict[str, Any]], cards: list[dict[str, Any]]) -> list[str]:
    """T2.1: the terminology dictionary is complete and applied to topic names (fail closed)."""
    errors: list[str] = []
    path = root / "medical" / "glossary" / "terms_ru.json"
    if not path.exists():
        return ["medical/glossary/terms_ru.json missing"]
    glossary = read_json(path)
    ids = [t.get("id") for t in glossary.get("terms", [])]
    if len(ids) != len(set(ids)):
        errors.append("terms_ru.json: duplicate term id")
    for term in glossary.get("terms", []):
        for key in ("preferred", "forbidden", "source", "expert_review_status"):
            if not term.get(key):
                errors.append(f"terms_ru.json {term.get('id')}: empty {key}")
        if term.get("expert_review_status") == "expert_reviewed":
            errors.append(f"terms_ru.json {term.get('id')}: expert_reviewed cannot be set by the pipeline")
    spec_path = root / "acceptance" / "spec" / "terminology.json"
    rules = read_json(spec_path)["forbidden_terms"] if spec_path.exists() else []
    linked = {rid for term in glossary.get("terms", []) for rid in term.get("acceptance_rule_ids", [])}
    for rule in rules:
        if rule["id"] not in linked:
            errors.append(f"terms_ru.json: acceptance rule {rule['id']} has no dictionary term")
    by_id = {t["id"]: t for t in tax_items}
    by_section = {t["section"]: t["section_title"] for t in tax_items}
    for r in glossary.get("taxonomy_renames", []):
        target = r.get("target", "")
        current = by_section.get(target.removeprefix("section ")) if target.startswith("section ") else (by_id.get(target) or {}).get(r.get("field"))
        if current != r.get("current_wording"):
            errors.append(f"terms_ru.json rename {target}: taxonomy has {current!r}, expected {r.get('current_wording')!r}")
    calques = [(rule["id"], re.compile(rule["pattern"], 0 if rule.get("case_sensitive") else re.IGNORECASE))
               for rule in rules if not rule.get("strip_parenthesized")]
    names = [(f"taxonomy {t['id']}", t["name_ru"]) for t in tax_items] + [(f"taxonomy {t['id']} section", t["section_title"]) for t in tax_items]
    names += [(f"card {c['taxonomy_id']}", c.get("name_ru", "")) for c in cards]
    for where, text in names:
        for rule_id, rx in calques:
            if rx.search(text or ""):
                errors.append(f"{where}: forbidden term [{rule_id}] in {text!r} (see medical/glossary/terms_ru.json)")
    return errors

def lesson_number_errors(module: dict[str, Any], claims: dict[str, dict[str, Any]]) -> list[str]:
    """Every number of a lesson text must come from the quotations of its own claims.

    An explanation may also repeat the numbers of its question (the situation and the wrong options);
    a correct option may repeat only those of the prompt, so an invented threshold cannot be the right answer.
    """
    mid = module.get("module_id", "?")
    errors: list[str] = []

    def check(where: str, text: str, claim_ids: list[str], own: str = "") -> None:
        cited = [claims[c] for c in claim_ids if c in claims] + [{"quote": own}]
        errors.extend(f"{where}: number {n} is not in its claim quotations" for n in unsupported_numbers(text, cited))

    for si, sec in enumerate(module.get("theory", [])):
        for pi, par in enumerate(sec.get("paragraphs", [])):
            check(f"{mid}.theory[{si}].paragraphs[{pi}]", str(par.get("text", "")), par.get("claim_ids", []))
    for ei, ex in enumerate(module.get("examples", [])):
        check(f"{mid}.examples[{ei}]", str(ex.get("caption", "")), ex.get("claim_ids", []))
    for q in module.get("quiz", []):
        where = f"{mid}/{q.get('question_id', '?')}"
        prompt = str(q.get("prompt", ""))
        correct = [str(o.get("text", "")) for o in q.get("options", []) if o.get("id") in q.get("correct_ids", [])]
        wrong = [str(o.get("text", "")) for o in q.get("options", []) if o.get("id") not in q.get("correct_ids", [])]
        check(f"{where} correct options", " ; ".join(correct), q.get("claim_ids", []), prompt)
        check(f"{where} explanation", str(q.get("explanation", "")), q.get("claim_ids", []), " ; ".join([prompt, *wrong]))
    review = module.get("error_review", {})
    check(f"{mid}.error_review", str(review.get("text", "")), review.get("claim_ids", []))
    return errors


def validate_curriculum(root: Path = ROOT) -> dict[str, Any]:
    errors: list[str] = []
    med = root / "medical"
    cur_path = med / "lessons" / "curriculum.json"
    if not cur_path.exists():
        return _result("curriculum", ["medical/lessons/curriculum.json missing"])
    curriculum = read_json(cur_path)
    public_lessons_path = root / "public" / "data" / "lessons" / "curriculum.json"
    public_medical_path = root / "public" / "data" / "medical" / "curriculum.json"
    if not public_lessons_path.exists():
        errors.append("public/data/lessons/curriculum.json missing")
    elif canonical_json_bytes(sanitize_browser_value(curriculum)) != canonical_json_bytes(read_json(public_lessons_path)):
        errors.append("public/data/lessons/curriculum.json differs from sanitized canonical curriculum")
    if not public_medical_path.exists():
        errors.append("public/data/medical/curriculum.json missing")
    elif canonical_json_bytes(sanitize_browser_value(curriculum)) != canonical_json_bytes(read_json(public_medical_path)):
        errors.append("public/data/medical/curriculum.json differs from sanitized canonical curriculum")
    claims = {c["claim_id"]: c for c in read_json(med / "evidence" / "claims.json")["claims"]}
    criteria = {c["criterion_id"] for c in read_json(med / "criteria" / "criteria.json")["criteria"]}
    cases = {p.stem for p in (root / "public" / "data" / "cases").glob("case-*.json")}
    modules = curriculum.get("modules", [])
    if curriculum.get("module_count") != len(modules):
        errors.append(f"curriculum module_count {curriculum.get('module_count')} != modules {len(modules)}")
    levels = {x.get("level") for x in curriculum.get("levels", [])}
    if levels != {1, 2, 3, 4, 5}:
        errors.append(f"curriculum levels must be 1..5, got {sorted(levels)}")
    seen_modules: set[str] = set()
    for m in modules:
        mid = m.get("module_id", "?")
        if mid in seen_modules:
            errors.append(f"duplicate module_id {mid}")
        seen_modules.add(mid)
        for field in ["module_id", "title", "summary", "theory", "examples", "practice_case_ids", "quiz", "error_review", "criteria_ids", "claim_ids"]:
            if field not in m:
                errors.append(f"{mid}: missing field {field}")
        if m.get("level") not in levels:
            errors.append(f"{mid}: invalid level {m.get('level')}")
        referenced_claims: set[str] = set()
        referenced_quiz_criteria: set[str] = set()
        question_ids: set[str] = set()
        for mi, sec in enumerate(m.get("theory", [])):
            if not sec.get("heading") or not sec.get("paragraphs"):
                errors.append(f"{mid}.theory[{mi}]: missing heading/paragraphs")
            for pi, par in enumerate(sec.get("paragraphs", [])):
                if not str(par.get("text", "")).strip():
                    errors.append(f"{mid}.theory[{mi}].paragraphs[{pi}]: empty text")
                if not par.get("claim_ids"):
                    errors.append(f"{mid}.theory[{mi}].paragraphs[{pi}]: no claim_ids")
                for cid in par.get("claim_ids", []):
                    if cid not in claims:
                        errors.append(f"{mid}.theory[{mi}].paragraphs[{pi}]: unknown claim {cid}")
                    referenced_claims.add(cid)
        for ei, ex in enumerate(m.get("examples", [])):
            if ex.get("case_id") not in cases:
                errors.append(f"{mid}.examples[{ei}]: missing case {ex.get('case_id')}")
            if not str(ex.get("caption", "")).strip() or not ex.get("claim_ids"):
                errors.append(f"{mid}.examples[{ei}]: missing caption/claim_ids")
            for cid in ex.get("claim_ids", []):
                if cid not in claims:
                    errors.append(f"{mid}.examples[{ei}]: unknown claim {cid}")
                referenced_claims.add(cid)
        for pid in m.get("practice_case_ids", []):
            if pid not in cases:
                errors.append(f"{mid}: missing practice case {pid}")
        for qi, qq in enumerate(m.get("quiz", [])):
            qid = qq.get("question_id", "?")
            if qid in question_ids:
                errors.append(f"{mid}: duplicate question_id {qid}")
            question_ids.add(qid)
            opts = qq.get("options", [])
            opt_ids = [o.get("id") for o in opts]
            if not opts or len(opt_ids) != len(set(opt_ids)) or any(not str(o.get("text", "")).strip() or not o.get("id") for o in opts):
                errors.append(f"{mid}/{qid}: invalid/duplicate/empty options")
            correct = qq.get("correct_ids", [])
            if not correct or not set(correct) <= set(opt_ids):
                errors.append(f"{mid}/{qid}: correct_ids invalid or empty")
            if qq.get("type") == "single_choice" and len(correct) != 1:
                errors.append(f"{mid}/{qid}: single_choice must have exactly one correct id")
            if qq.get("type") == "multi_choice" and len(correct) < 1:
                errors.append(f"{mid}/{qid}: multi_choice needs at least one correct id")
            if not str(qq.get("prompt", "")).strip() or not str(qq.get("explanation", "")).strip():
                errors.append(f"{mid}/{qid}: missing prompt/explanation")
            if not qq.get("claim_ids"):
                errors.append(f"{mid}/{qid}: no claim_ids")
            for cid in qq.get("claim_ids", []):
                if cid not in claims:
                    errors.append(f"{mid}/{qid}: unknown claim {cid}")
                referenced_claims.add(cid)
            if not qq.get("criteria_ids"):
                errors.append(f"{mid}/{qid}: no criteria_ids")
            for cid in qq.get("criteria_ids", []):
                if cid not in criteria:
                    errors.append(f"{mid}/{qid}: unknown criterion {cid}")
                referenced_quiz_criteria.add(cid)
        er = m.get("error_review", {})
        if not str(er.get("text", "")).strip() or not er.get("claim_ids"):
            errors.append(f"{mid}: error_review missing text/claim_ids")
        for cid in er.get("claim_ids", []):
            if cid not in claims:
                errors.append(f"{mid}: error_review unknown claim {cid}")
            referenced_claims.add(cid)
        module_claims = m.get("claim_ids", [])
        if len(module_claims) != len(set(module_claims)) or set(module_claims) != referenced_claims:
            errors.append(f"{mid}: module claim_ids do not equal union of theory/example/quiz/error_review claims")
        for cid in module_claims:
            if cid not in claims:
                errors.append(f"{mid}: module unknown claim {cid}")
        module_criteria = m.get("criteria_ids", [])
        if len(module_criteria) != len(set(module_criteria)):
            errors.append(f"{mid}: duplicate module criteria_ids")
        for cid in module_criteria:
            if cid not in criteria:
                errors.append(f"{mid}: unknown criterion {cid}")
        if not referenced_quiz_criteria <= set(module_criteria):
            errors.append(f"{mid}: module criteria_ids omits quiz criteria {sorted(referenced_quiz_criteria - set(module_criteria))}")
        errors.extend(lesson_number_errors(m, claims))
    errors.extend(_orphan_errors(root, "medical/lessons/markdown", "*.md", {str(m.get("module_id")) for m in modules}))
    return _result("curriculum", errors, {"modules": len(modules), "quiz_questions": sum(len(m.get("quiz", [])) for m in modules), "levels": len(levels)})


def _expected_browser_record(meta: dict[str, Any]) -> dict[str, Any]:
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


def validate_public_sync(root: Path = ROOT) -> dict[str, Any]:
    errors: list[str] = []
    med = root / "medical"
    med_pub = root / "public" / "data" / "medical"
    pairs = [
        (med / "taxonomy" / "taxonomy.json", med_pub / "taxonomy.json"),
        (med / "knowledge" / "cards.json", med_pub / "cards.json"),
        (med / "criteria" / "criteria.json", med_pub / "criteria.json"),
        (med / "evidence" / "claims.json", med_pub / "claims.json"),
        (med / "sources" / "sources.json", med_pub / "sources.json"),
        (med / "lessons" / "curriculum.json", med_pub / "curriculum.json"),
        (med / "lessons" / "curriculum.json", root / "public" / "data" / "lessons" / "curriculum.json"),
    ]
    checked = 0
    for canonical, public in pairs:
        if not canonical.exists():
            errors.append(f"canonical file missing: {canonical.relative_to(root)}")
            continue
        if not public.exists():
            errors.append(f"public copy missing: {public.relative_to(root)}")
            continue
        expected = sanitize_browser_value(read_json(canonical))
        actual = read_json(public)
        if canonical_json_bytes(expected) != canonical_json_bytes(actual):
            errors.append(f"public copy differs from sanitized canonical source: {public.relative_to(root)}")
        checked += 1
    # The browser gets only the labels of the protocol answer lists, without the rules of the references.
    lists = read_json(med / "cases" / "protocol_options.json")["lists"]
    public_lists = read_json(med_pub / "protocol_options.json")["lists"] if (med_pub / "protocol_options.json").exists() else {}
    labels = {name: (x["label"], [(o["id"], o["label"]) for o in x["options"]]) for name, x in lists.items()}
    if labels != {name: (x["label"], [(o["id"], o["label"]) for o in x["options"]]) for name, x in public_lists.items()}:
        errors.append("public protocol_options.json differs from medical/cases/protocol_options.json")
    checked += 1
    # Public claims must independently match the checksum/quote cache once equality to canonical is established above.
    if (med_pub / "claims.json").exists():
        public_claims = read_json(med_pub / "claims.json").get("claims", [])
        registry = {s["id"]: s for s in read_json(med / "sources" / "sources.json")["sources"]}
        for c in public_claims:
            src = registry.get(c.get("source_id"))
            if not src:
                errors.append(f"public claim {c.get('claim_id')}: unknown source")
                continue
            if c.get("local_source_checksum_sha256") != src.get("content_sha256"):
                errors.append(f"public claim {c.get('claim_id')}: checksum mismatch vs source registry")
            if c.get("url") != src.get("url") or c.get("license") != src.get("license"):
                errors.append(f"public claim {c.get('claim_id')}: URL/license differs from source registry")
            cache = root / src["local_cache_path"]
            if not cache.exists():
                errors.append(f"public claim {c.get('claim_id')}: source cache missing")
            elif normalize_text(c.get("quote", "")) not in normalize_text(cache.read_text(encoding="utf-8")):
                errors.append(f"public claim {c.get('claim_id')}: quote not found in cached source")
    # Public ECG record metadata and index must exactly match canonical-derived browser records.
    records = _load_records(root)
    pub_records_dir = root / "public" / "data" / "ecg" / "records"
    pub_record_paths = sorted(pub_records_dir.glob("*.json"))
    if {p.stem for p in pub_record_paths} != set(records):
        errors.append("public ECG record file set differs from canonical records")
    expected_index_records = []
    for p in _record_paths(root):
        meta = read_json(p)
        ecg_id = meta["ecg_id"]
        expected = _expected_browser_record(meta)
        pub_path = pub_records_dir / f"{ecg_id}.json"
        if not pub_path.exists():
            errors.append(f"public ECG record missing: {ecg_id}")
        elif canonical_json_bytes(expected) != canonical_json_bytes(read_json(pub_path)):
            errors.append(f"public ECG record metadata differs from canonical record: {ecg_id}")
        checked += 1
        expected_index_records.append({
            "ecg_id": ecg_id, "dataset_id": meta["dataset_id"], "dataset_version": meta["dataset_version"],
            "original_id": meta["original_id"], "title": f"{meta['dataset_id']} #{meta['original_id']}",
            "n_leads": meta["n_leads"], "leads": meta["leads"],
            "sampling_frequency_hz": meta["sampling_frequency_hz"], "duration_seconds": meta["duration_seconds"],
            "n_samples": meta["n_samples"], "has_annotations": bool(meta.get("annotation_files")),
            "source_format": meta["source_format"], "license": meta["license"],
            "prepared_signal_sha256": meta["prepared_signal"]["sha256"],
            "record_path": f"records/{ecg_id}.json", "signal_path": meta["signal"]["file"],
        })
    expected_index = {
        "schema_version": "1.0.0",
        "signal_format": {
            "encoding": "int16_le", "layout": "sample_major_interleaved",
            "scale_formula": "mV = (raw_adc - baseline) / gain_per_mv", "byte_order": "little",
        },
        "records": expected_index_records,
    }
    pub_index_path = root / "public" / "data" / "ecg" / "index.json"
    if not pub_index_path.exists():
        errors.append("public/data/ecg/index.json missing")
    elif canonical_json_bytes(expected_index) != canonical_json_bytes(read_json(pub_index_path)):
        errors.append("public/data/ecg/index.json differs from canonical-derived index")
    return _result("public_sync", errors, {"files_checked": checked, "records_checked": len(records)})

