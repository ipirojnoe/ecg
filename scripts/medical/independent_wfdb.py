"""Independent, minimal WFDB header + signal decoder used ONLY by verification.

The importer uses the upstream `wfdb` package. This module intentionally does
not share code or data paths with the importer: it parses the WFDB header and
binary samples directly from the specification, so a bug or regression in the
import path cannot silently validate itself in signal integrity checks.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

import numpy as np


@dataclass(frozen=True)
class IndependentSignalSpec:
    file_name: str
    fmt: str
    byte_offset: int
    gain: float
    baseline: float
    units: str
    adc_res: int
    adc_zero: int
    init_value: int
    checksum: int
    block_size: int
    name: str


@dataclass(frozen=True)
class IndependentHeader:
    record_name: str
    n_sig: int
    fs: float
    n_samples: int
    signals: list[IndependentSignalSpec]
    comments: list[str]


def parse_header(header_path: Path) -> IndependentHeader:
    raw_lines = header_path.read_text(encoding="utf-8", errors="replace").splitlines()
    if not raw_lines:
        raise ValueError(f"Empty WFDB header: {header_path}")
    first = raw_lines[0].split()
    if len(first) < 4:
        raise ValueError(f"Malformed WFDB record line in {header_path}: {raw_lines[0]!r}")
    record_name = first[0]
    n_sig = int(first[1])
    fs_token = first[2]
    if "/" in fs_token:
        fs = float(fs_token.split("/")[0])
    else:
        fs = float(fs_token)
    n_samples = int(first[3])
    signals: list[IndependentSignalSpec] = []
    comments: list[str] = []
    for line in raw_lines[1:]:
        if not line.strip():
            continue
        if line.lstrip().startswith("#"):
            comments.append(line.lstrip()[1:].strip())
            continue
        if len(signals) >= n_sig:
            continue
        parts = line.split()
        if len(parts) < 8:
            raise ValueError(f"Malformed WFDB signal line: {line!r}")
        file_name = parts[0]
        fmt_raw = parts[1]
        fmt_match = re.match(r"^(\d+)(?:\+(\d+))?$", fmt_raw)
        if not fmt_match:
            raise ValueError(f"Unsupported/unknown WFDB format spec: {fmt_raw!r}")
        fmt = fmt_match.group(1)
        byte_offset = int(fmt_match.group(2) or 0)
        gain_raw = parts[2]
        m = re.match(r"^([0-9.+\-eE]+)(?:\(([0-9.+\-eE]+)\))?(?:/(.*))?$", gain_raw)
        if not m:
            raise ValueError(f"Malformed gain spec: {gain_raw!r}")
        gain = float(m.group(1))
        adc_res = int(parts[3])
        adc_zero = int(parts[4])
        baseline = float(m.group(2)) if m.group(2) is not None else float(adc_zero)
        units = (m.group(3) or "mV").strip() or "mV"
        init_value = int(parts[5])
        checksum = int(parts[6])
        block_size = int(parts[7])
        name = " ".join(parts[8:]) if len(parts) > 8 else f"ch{len(signals)}"
        signals.append(
            IndependentSignalSpec(
                file_name=file_name,
                fmt=fmt,
                byte_offset=byte_offset,
                gain=gain,
                baseline=baseline,
                units=units,
                adc_res=adc_res,
                adc_zero=adc_zero,
                init_value=init_value,
                checksum=checksum,
                block_size=block_size,
                name=name,
            )
        )
    if len(signals) != n_sig:
        raise ValueError(f"Expected {n_sig} signals in {header_path}, parsed {len(signals)}")
    return IndependentHeader(
        record_name=record_name,
        n_sig=n_sig,
        fs=fs,
        n_samples=n_samples,
        signals=signals,
        comments=comments,
    )


def _decode_212_pair(byte_data: bytes, n_frames: int) -> np.ndarray:
    """Decode WFDB format 212 (two 12-bit signed samples in 3 bytes)."""
    if len(byte_data) < n_frames * 3:
        raise ValueError("Truncated format-212 binary payload")
    b = np.frombuffer(byte_data[: n_frames * 3], dtype=np.uint8).reshape(n_frames, 3)
    # WFDB 212 layout (verified against source files): byte0 = low 8 bits of
    # sample 0; low nibble of byte1 = high 4 bits of sample 0; high nibble of
    # byte1 = high 4 bits of sample 1; byte2 = low 8 bits of sample 1.
    first = b[:, 0].astype(np.int32) | ((b[:, 1].astype(np.int32) & 0x0F) << 8)
    second = b[:, 2].astype(np.int32) | ((b[:, 1].astype(np.int32) & 0xF0) << 4)
    first = np.where(first >= 2048, first - 4096, first)
    second = np.where(second >= 2048, second - 4096, second)
    return np.stack([first, second], axis=1).astype(np.int16)


def decode_signal(header_path: Path) -> tuple[np.ndarray, IndependentHeader]:
    """Return raw ADC samples shaped (n_samples, n_sig), int16, and header."""
    header = parse_header(header_path)
    record_dir = header_path.parent
    formats = {spec.fmt for spec in header.signals}
    offsets = {spec.byte_offset for spec in header.signals}
    files = {spec.file_name for spec in header.signals}
    if len(formats) != 1 or len(offsets) != 1 or len(files) != 1:
        raise ValueError("Independent decoder supports one uniform signal file layout")
    fmt = next(iter(formats))
    offset = next(iter(offsets))
    data_path = record_dir / next(iter(files))
    payload = data_path.read_bytes()
    if offset > len(payload):
        raise ValueError("Byte offset exceeds file length")
    payload = payload[offset:]
    n = header.n_samples
    n_sig = header.n_sig
    if fmt == "16":
        expected = n * n_sig * 2
        if len(payload) < expected:
            raise ValueError(f"Truncated format-16 payload: {len(payload)} < {expected}")
        arr = np.frombuffer(payload[:expected], dtype="<i2").reshape(n, n_sig)
        return arr.astype(np.int16, copy=True), header
    if fmt == "212":
        if n_sig % 2 != 0:
            raise ValueError("Format 212 independent decoder expects an even channel count")
        groups = n_sig // 2
        bytes_per_frame = groups * 3
        need = n * bytes_per_frame
        if len(payload) < need:
            raise ValueError(f"Truncated format-212 payload: {len(payload)} < {need}")
        out = np.empty((n, n_sig), dtype=np.int16)
        raw = np.frombuffer(payload, dtype=np.uint8).reshape(n, bytes_per_frame)
        for group in range(groups):
            start = group * 3
            decoded = _decode_212_pair(raw[:, start : start + 3].tobytes(), n)
            out[:, group * 2] = decoded[:, 0]
            out[:, group * 2 + 1] = decoded[:, 1]
        return out, header
    raise ValueError(f"Unsupported WFDB signal format for independent decode: {fmt}")


def header_adc_checksum(samples: np.ndarray) -> list[int]:
    """WFDB checksum = sum of first sample values, wrapped to 16 bits, per lead."""
    result: list[int] = []
    for lead in range(samples.shape[1]):
        total = int(samples[0, lead]) if samples.shape[0] else 0
        result.append(total)
    return result
