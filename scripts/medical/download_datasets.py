#!/usr/bin/env python3
"""Download selected PhysioNet records into `.cache/datasets/` and lock checksums.

Idempotent: existing files are verified against medical/datasets/download_manifest.json;
missing files are fetched from the recorded PhysioNet URLs and must match their locked checksum.
Without --update the run fails closed when the manifest itself is missing or when a cached file
has no locked checksum (it is never overwritten); a file that is neither cached nor locked (newly
selected) is fetched and locked. Pass --update only when intentionally reviewing a remote change.
"""
from __future__ import annotations

import argparse
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    DATASET_CACHE,
    MEDICAL,
    ensure_dirs,
    read_json,
    sha256_file,
    write_json,
)

SELECTION_PATH = MEDICAL / "datasets" / "selection.json"
MANIFEST_PATH = MEDICAL / "datasets" / "download_manifest.json"
HEADERS = {"User-Agent": "ECG-Edu-Research/1.0 (educational dataset pipeline)"}


def fetch_to(url: str, dest: Path, retries: int = 4, timeout: int = 90) -> None:
    last_error: Exception | None = None
    for attempt in range(retries):
        try:
            r = requests.get(url, headers=HEADERS, timeout=timeout)
            if r.status_code == 200 and r.content:
                dest.parent.mkdir(parents=True, exist_ok=True)
                tmp = dest.with_suffix(dest.suffix + ".part")
                tmp.write_bytes(r.content)
                tmp.replace(dest)
                return
            last_error = RuntimeError(f"HTTP {r.status_code} for {url}")
        except Exception as exc:
            last_error = exc
        time.sleep(1.0 + attempt * 1.5)
    raise RuntimeError(f"Unable to download {url}: {last_error}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--update", action="store_true")
    parser.add_argument("--workers", type=int, default=6)
    args = parser.parse_args()
    ensure_dirs()
    selection = read_json(SELECTION_PATH)
    prev: dict[str, Any] = {}
    if MANIFEST_PATH.exists():
        prev = read_json(MANIFEST_PATH)
    elif not args.update:
        # Without the lock every cached or fetched file would be accepted as is.
        print(
            f"{MANIFEST_PATH} is missing: restore it from version control or rerun with --update after review",
            file=sys.stderr,
        )
        return 1
    # Manifest entries store the relative path; job keys include dataset id.
    prev_files = {f"{entry['dataset']}/{entry['path']}": entry for entry in prev.get("files", [])}

    jobs: list[tuple[str, str, str]] = []  # dataset, relative path, url
    for ds_id, ds in selection["datasets"].items():
        base = ds["base_url"]
        for rel in ds.get("dataset_files", []):
            jobs.append((ds_id, rel, base + rel))
        for rec in ds["records"]:
            for rel in rec["files"]:
                jobs.append((ds_id, rel, base + rel))

    results: dict[str, dict[str, Any]] = {}
    failures: list[str] = []

    def work(job: tuple[str, str, str]):
        ds_id, rel, url = job
        dest = DATASET_CACHE / ds_id / rel
        key = f"{ds_id}/{rel}"
        expected = prev_files.get(key)
        if dest.exists() and expected and not args.update:
            actual = sha256_file(dest)
            if actual != expected["sha256"]:
                raise RuntimeError(
                    f"Checksum mismatch for cached {key}: {actual} != {expected['sha256']}. "
                    "Delete the cached file or rerun with --update after review."
                )
            return key, {
                "dataset": ds_id,
                "path": rel,
                "url": url,
                "sha256": actual,
                "size_bytes": dest.stat().st_size,
                "cache_path": f".cache/datasets/{ds_id}/{rel}",
            }
        if not args.update and expected is None and dest.exists():
            # A cached file without a lock cannot be verified; overwriting it would hide the drift.
            raise RuntimeError(
                f"Cached {key} has no locked checksum in {MANIFEST_PATH.name}. "
                "Restore the manifest entry or rerun with --update after review."
            )
        if not args.update and expected:
            # Download into a temporary file and require the previously locked checksum before replacing.
            part = dest.with_name(dest.name + ".locked-download")
            fetch_to(url, part)
            actual = sha256_file(part)
            if actual != expected["sha256"]:
                part.unlink(missing_ok=True)
                raise RuntimeError(f"Remote source changed for {key}: {actual} != {expected['sha256']}")
            part.replace(dest)
        else:
            fetch_to(url, dest)
            actual = sha256_file(dest)
        return key, {
            "dataset": ds_id,
            "path": rel,
            "url": url,
            "sha256": actual,
            "size_bytes": dest.stat().st_size,
            "cache_path": f".cache/datasets/{ds_id}/{rel}",
        }

    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        futures = [ex.submit(work, j) for j in jobs]
        for fut in as_completed(futures):
            try:
                key, entry = fut.result()
                results[key] = entry
                if len(results) % 50 == 0:
                    print(f"verified {len(results)}/{len(jobs)} files", flush=True)
            except Exception as exc:
                failures.append(str(exc))
                print("FAIL", exc, file=sys.stderr, flush=True)

    if failures:
        print(f"{len(failures)} download/verification failure(s)", file=sys.stderr)
        return 1

    manifest = {
        "schema_version": "1.0.0",
        "note": "Original file checksums lock selected PhysioNet inputs. All raw files live under gitignored .cache/datasets.",
        "selection_schema_version": selection.get("schema_version"),
        "files": [results[k] for k in sorted(results)],
    }
    write_json(MANIFEST_PATH, manifest)
    total = sum(e["size_bytes"] for e in results.values())
    print(f"Wrote {MANIFEST_PATH}: {len(results)} files, {total / 1024 / 1024:.2f} MiB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
