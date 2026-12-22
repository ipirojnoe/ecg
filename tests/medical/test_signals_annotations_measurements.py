from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from common import read_json  # noqa: E402
from conftest import make_repo_copy, mutate_json, replace_bytes  # noqa: E402
from validation_lib import validate_annotations, validate_measurements, validate_signals  # noqa: E402


def test_all_100_percent_signals_annotations_measurements_pass():
    sig = validate_signals(ROOT)
    ann = validate_annotations(ROOT)
    meas = validate_measurements(ROOT)
    assert sig["passed"], sig["errors"]
    assert ann["passed"], ann["errors"]
    assert meas["passed"], meas["errors"]
    assert sig["counts"]["records_checked"] == 175
    assert ann["counts"]["records_checked"] == 175
    assert meas["counts"]["records_checked"] == 175
    assert meas["counts"]["records_with_measurements"] == 52
    # Annotation availability matches dataset capability.
    for p in sorted((ROOT / "medical/annotations").glob("*.json")):
        a = read_json(p)
        if a["dataset_id"] in {"ptb-xl", "chapman", "ecg-fragment-dangerous-arrhythmia"}:
            assert a["available"] is False and a["events"] == []
        else:
            assert a["available"] is True and len(a["events"]) > 0


@pytest.fixture
def repo(tmp_path):
    return make_repo_copy(tmp_path)


def test_flipped_published_signal_byte_fails(repo):
    def flip(data: bytes) -> bytes:
        b = bytearray(data)
        b[100] ^= 0xFF
        return bytes(b)
    replace_bytes(repo, "public/data/ecg/signals/ptbxl-3.bin", flip)
    res = validate_signals(repo)
    assert not res["passed"]
    assert any("checksum mismatch" in e or "differs from independent source decode" in e for e in res["errors"])


def test_truncated_signal_fails(repo):
    replace_bytes(repo, "public/data/ecg/signals/ptbxl-3.bin", lambda b: b[:-2])
    res = validate_signals(repo)
    assert not res["passed"]
    assert any("binary size" in e for e in res["errors"])


def test_lead_order_metadata_swap_fails(repo):
    def mutate(d):
        d["leads"][0], d["leads"][1] = d["leads"][1], d["leads"][0]
    mutate_json(repo, "medical/datasets/records/ptbxl-3.json", mutate)
    res = validate_signals(repo)
    assert not res["passed"]
    assert any("lead order/names differ" in e for e in res["errors"])


def test_wrong_sampling_frequency_and_gain_fail(repo):
    from conftest import make_repo_copy

    def mutate(d):
        d["sampling_frequency_hz"] = 100.0  # ptbxl-3 is published at 500 Hz (T1.5)
        d["calibration"]["gain_per_mv"][0] = 123.0
    mutate_json(repo, "medical/datasets/records/ptbxl-3.json", mutate)
    res = validate_signals(repo)
    assert not res["passed"]
    assert any("sampling frequency mismatch" in e for e in res["errors"])
    assert any("gain mismatch" in e for e in res["errors"])


def test_zero_gain_calibration_fails(repo):
    def mutate(d):
        d["calibration"]["gain_per_mv"][0] = 0.0
    mutate_json(repo, "medical/datasets/records/ptbxl-3.json", mutate)
    res = validate_signals(repo)
    assert not res["passed"]
    assert any("invalid calibration" in e for e in res["errors"])


def test_polarity_inversion_in_binary_detected(repo):
    # Invert every int16 raw sample in one lead of the interleaved binary: checksum + independent decode fail.
    rec = read_json(repo / "medical/datasets/records/ptbxl-3.json")

    def invert_lead0(data: bytes) -> bytes:
        import struct
        vals = list(struct.unpack("<" + "h" * (len(data) // 2), data))
        for i in range(0, len(vals), rec["n_leads"]):
            vals[i] = -vals[i] if vals[i] != -32768 else 32767
        return struct.pack("<" + "h" * len(vals), *vals)
    replace_bytes(repo, "public/data/ecg/signals/ptbxl-3.bin", invert_lead0)
    res = validate_signals(repo)
    assert not res["passed"]


def test_shifted_annotation_sample_and_out_of_bounds_fail(repo):
    path = "medical/annotations/ludb-1.json"

    def shift(d):
        for e in d["events"][:3]:
            e["sample"] += 5
    mutate_json(repo, path, shift)
    res = validate_annotations(repo)
    assert not res["passed"]
    assert any("local" in e or "not present in source" in e or "time_ms inconsistent" in e for e in res["errors"])

    r2 = make_repo_copy(repo.parent, "repo2")

    def oob(d):
        d["events"][0]["sample"] = 999999
        d["events"][0]["time_ms"] = 999999 * 2.0
    mutate_json(r2, path, oob)
    res2 = validate_annotations(r2)
    assert not res2["passed"]
    assert any("out of bounds" in e for e in res2["errors"])


def test_mitbih_deleted_event_and_ptb_synthetic_annotation_fail(repo):
    from conftest import make_repo_copy

    r1 = make_repo_copy(repo.parent, "repo_mit")
    def drop(d):
        d["events"] = d["events"][1:]
        d["beats"] = d["beats"][1:]
    mutate_json(r1, "medical/annotations/mitbih-200.json", drop)
    res = validate_annotations(r1)
    assert not res["passed"]
    assert any("MIT-BIH events differ" in e for e in res["errors"])

    r2 = make_repo_copy(repo.parent, "repo_ptb")
    def add_fake(d):
        d["available"] = True
        d["events"].append({"sample": 10, "time_ms": 100.0, "lead": "II", "kind": "beat", "symbol": "N"})
    mutate_json(r2, "medical/annotations/ptbxl-3.json", add_fake)
    res2 = validate_annotations(r2)
    assert not res2["passed"]
    assert any("must not synthesize annotations" in e for e in res2["errors"])


def test_changed_tolerance_and_reference_values_fail(repo):
    from conftest import make_repo_copy

    def inflate(d):
        d["tolerance"]["interval_ms"] = 50.0
    mutate_json(repo, "medical/measurements/ludb-1.json", inflate)
    res = validate_measurements(repo)
    assert not res["passed"]
    assert any("tolerance must be 20" in e for e in res["errors"])

    r2 = make_repo_copy(repo.parent, "repo_ref")
    def alter(d):
        d["beats"][0]["rr_ms"] = (d["beats"][0]["rr_ms"] or 0) + 100
    mutate_json(r2, "medical/measurements/ludb-1.json", alter)
    res2 = validate_measurements(r2)
    assert not res2["passed"]
    assert any("expected" in e for e in res2["errors"])
