from __future__ import annotations

import json
import math
import tempfile
from pathlib import Path

from hypothesis import given, settings, strategies as st

ROOT = Path(__file__).resolve().parents[1].parent
import sys

sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from common import canonical_json_bytes, normalize_text, read_json, sample_to_time_ms, write_json  # noqa: E402
from validation_lib import _threshold_in_text  # noqa: E402


@given(
    st.integers(min_value=0, max_value=10_000_000),
    st.floats(min_value=1.0, max_value=1000.0, allow_nan=False, allow_infinity=False),
)
def test_sample_to_time_ms_matches_physical_definition(sample: int, fs: float):
    time_ms = sample_to_time_ms(sample, fs)
    assert math.isclose(time_ms, sample * 1000.0 / fs, rel_tol=1e-12, abs_tol=1e-9)
    assert time_ms >= 0


def test_sample_to_time_ms_rejects_non_positive_frequency():
    import pytest

    with pytest.raises(ValueError):
        sample_to_time_ms(10, 0)
    with pytest.raises(ValueError):
        sample_to_time_ms(10, -500)


@given(
    st.lists(st.integers(min_value=0, max_value=4095), min_size=1, max_size=100),
)
def test_format_212_pack_unpack_preserves_signed_12bit_values(values):
    # Pack pairs using the verified WFDB format-212 nibble layout, then decode with independent module.
    from independent_wfdb import _decode_212_pair

    signed = [v - 4096 if v >= 2048 else v for v in values]
    padded = signed + ([0] if len(signed) % 2 else [])
    out = bytearray()
    for i in range(0, len(padded), 2):
        s0 = padded[i] & 0xFFF
        s1 = padded[i + 1] & 0xFFF
        b0 = s0 & 0xFF
        b1 = ((s0 >> 8) & 0x0F) | (((s1 >> 8) & 0x0F) << 4)
        b2 = s1 & 0xFF
        out.extend([b0, b1, b2])
    decoded = _decode_212_pair(bytes(out), len(padded) // 2)
    assert decoded[:, 0].tolist() == padded[0::2]
    assert decoded[:, 1].tolist() == padded[1::2]


@given(st.text(min_size=1, max_size=200))
def test_normalize_text_is_idempotent_and_whitespace_stable(text: str):
    norm = normalize_text(text)
    assert normalize_text(norm) == norm
    assert "  " not in norm


@given(st.dictionaries(st.text(min_size=1, max_size=10), st.integers(min_value=-1000, max_value=1000), max_size=20))
def test_canonical_json_is_order_independent(data: dict):
    reordered = dict(reversed(list(data.items())))
    assert canonical_json_bytes(data) == canonical_json_bytes(reordered)
    json.loads(canonical_json_bytes(data))


@given(st.lists(st.floats(min_value=-1000, max_value=1000, allow_nan=False, allow_infinity=False), max_size=50))
def test_write_json_is_deterministic_and_atomic_readable(values):
    with tempfile.TemporaryDirectory() as td:
        p = Path(td) / "out.json"
        write_json(p, {"values": values, "nested": {"b": 1, "a": 2}})
        first = p.read_bytes()
        write_json(p, {"nested": {"a": 2, "b": 1}, "values": values})
        assert p.read_bytes() == first
        assert read_json(p)["values"] == values
        assert first.endswith(b"\n")


@given(
    st.floats(min_value=0.0, max_value=5000.0, allow_nan=False, allow_infinity=False),
    st.sampled_from(["ms", "mV", "mm", "bpm", ""]),
)
def test_threshold_helper_finds_exact_embedded_values(value: float, unit: str):
    text = f"Threshold value is {value:g} {unit} in the source passage."
    assert _threshold_in_text(value, unit, text)
    # Embedded numbers must not be falsely matched (120 must not match 1200 or 12.0).
    if value >= 1:
        assert not _threshold_in_text(value, unit, f"Only {value + 1000:g}{int(value)} appears here.")


def test_threshold_helper_unit_conversions_and_boundaries():
    assert _threshold_in_text(3000, "ms", "QT longer than 3 seconds")
    assert _threshold_in_text(3, "s", "QT longer than 3000 ms")
    assert _threshold_in_text(10, "mm", "voltage 1 mV")
    assert _threshold_in_text(1.0, "mV", "voltage 10 mm")
    assert _threshold_in_text(120, "ms", "QRS < 120 ms")
    assert not _threshold_in_text(120, "ms", "QRS < 1200 ms")
    assert not _threshold_in_text(12, "ms", "QRS < 120 ms")
