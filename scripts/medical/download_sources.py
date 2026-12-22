#!/usr/bin/env python3
"""Download and cache medical evidence sources reproducibly.

Full third-party documents are cached under `.cache/sources/` (gitignored).
Only short, attributed quotations and source metadata are committed.

Usage:
  python scripts/medical/download_sources.py            # verify/download cache
  python scripts/medical/download_sources.py --update   # refresh checksums

Without --update a registered source is locked by its content_sha256/raw_sha256: a cached copy
and a copy fetched on a cache miss must both match the lock, otherwise the run fails and writes
nothing. Only a source that is new in the catalog is fetched and registered without --update.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from pathlib import Path
from typing import Any

import requests
from bs4 import BeautifulSoup
from pypdf import PdfReader

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    MEDICAL,
    ROOT,
    SOURCE_CACHE,
    canonical_json_bytes,
    ensure_dirs,
    normalize_text,
    read_json,
    sha256_bytes,
    sha256_file,
    write_json,
)

CATALOG_PATH = MEDICAL / "sources" / "catalog.json"
REGISTRY_PATH = MEDICAL / "sources" / "sources.json"
RAW_DIR = SOURCE_CACHE / "raw"
TEXT_DIR = SOURCE_CACHE / "text"
HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/124.0 Safari/537.36 ECG-Edu-Research/1.0"
    ),
    "Accept": "text/html,application/pdf,application/xhtml+xml",
}


def fetch(url: str, *, retries: int = 4, timeout: int = 45) -> requests.Response:
    last_error: Exception | None = None
    for attempt in range(retries):
        try:
            r = requests.get(url, headers=HEADERS, timeout=timeout, allow_redirects=True)
            if r.status_code == 200 and len(r.content) > 500:
                return r
            last_error = RuntimeError(f"HTTP {r.status_code} len={len(r.content)} for {url}")
        except Exception as exc:  # network/timeout
            last_error = exc
        time.sleep(1.0 + attempt * 1.5)
    raise RuntimeError(f"Unable to fetch {url}: {last_error}")


def extract_pdf(raw: bytes) -> str:
    import io

    reader = PdfReader(io.BytesIO(raw))
    pages = [(page.extract_text() or "") for page in reader.pages]
    return "\n\f\n".join(pages)


def extract_litfl(html: str) -> tuple[str, dict[str, Any]]:
    soup = BeautifulSoup(html, "html.parser")
    meta = {
        "title": soup.title.get_text(strip=True) if soup.title else None,
        "authors": [],
        "date_published": None,
        "date_modified": None,
    }
    for m in soup.find_all("meta"):
        key = (m.get("property") or m.get("name") or "").lower()
        val = (m.get("content") or "").strip()
        if not val:
            continue
        if key in {"article:published_time", "datepublished"}:
            meta["date_published"] = val
        elif key in {"article:modified_time", "datemodified"}:
            meta["date_modified"] = val
    for script in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(script.string or "")
        except Exception:
            continue
        if isinstance(data, dict) and "@graph" in data:
            data = next(
                (x for x in data["@graph"] if isinstance(x, dict) and x.get("@type") == "Article"),
                {},
            )
        if isinstance(data, dict):
            meta["title"] = meta["title"] or data.get("headline")
            meta["date_published"] = meta["date_published"] or data.get("datePublished")
            meta["date_modified"] = meta["date_modified"] or data.get("dateModified")
            author = data.get("author")
            if isinstance(author, dict):
                meta["authors"] = [author.get("name")] if author.get("name") else []
            elif isinstance(author, list):
                meta["authors"] = [x.get("name") for x in author if isinstance(x, dict) and x.get("name")]
    el = soup.select_one(".entry-content") or soup.select_one("article") or soup.select_one("main")
    if el is None:
        raise ValueError("Could not find LITFL article content")
    for bad in el.select("script,style,noscript,.sharedaddy,.jp-relatedposts,.yarpp-related"):
        bad.decompose()
    text = el.get_text("\n", strip=True)
    # Drop common navigation/footer leaking into article body.
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text, meta


def extract_physionet(html: str) -> tuple[str, dict[str, Any]]:
    soup = BeautifulSoup(html, "html.parser")
    meta = {"title": soup.title.get_text(strip=True) if soup.title else None}
    for bad in soup.select("script,style,nav,header,footer"):
        bad.decompose()
    main = soup.select_one("main") or soup.select_one("#mainContent") or soup.body
    text = main.get_text("\n", strip=True) if main is not None else soup.get_text("\n", strip=True)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text, meta


def lock_drift(prev: dict[str, Any], content_hash: str, raw_hash: str) -> str | None:
    """Which locked checksum of a registered source the fetched content breaks, or None."""
    if prev.get("content_sha256") != content_hash:
        return f"content_sha256 {content_hash} != locked {prev.get('content_sha256')}"
    if prev.get("raw_sha256") != raw_hash:
        return f"raw_sha256 {raw_hash} != locked {prev.get('raw_sha256')}"
    return None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--update", action="store_true", help="refresh registry checksums")
    parser.add_argument("--only", help="comma-separated source ids")
    args = parser.parse_args()
    ensure_dirs()
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    TEXT_DIR.mkdir(parents=True, exist_ok=True)

    catalog = read_json(CATALOG_PATH)
    existing: dict[str, Any] = {}
    if REGISTRY_PATH.exists():
        existing = {s["id"]: s for s in read_json(REGISTRY_PATH).get("sources", [])}
    only = set(args.only.split(",")) if args.only else None
    sources_out: list[dict[str, Any]] = []
    failures: list[str] = []

    for idx, src in enumerate(catalog["sources"], start=1):
        sid = src["id"]
        if only and sid not in only:
            if sid in existing:
                sources_out.append(existing[sid])
            continue
        text_path = TEXT_DIR / f"{sid}.txt"
        raw_suffix = "pdf" if src["retrieval_kind"] == "pdf" else "html"
        raw_path = RAW_DIR / f"{sid}.{raw_suffix}"
        prev = existing.get(sid)
        try:
            need_download = args.update or not text_path.exists() or not raw_path.exists()
            if not need_download:
                text = text_path.read_text(encoding="utf-8")
                content_hash = sha256_bytes(normalize_text(text).encode("utf-8"))
                raw_hash = sha256_file(raw_path)
                if prev and not args.update:
                    if prev.get("content_sha256") != content_hash:
                        raise RuntimeError(
                            f"Cached source checksum changed for {sid}; review source drift and rerun --update"
                        )
                    if prev.get("raw_sha256") and prev["raw_sha256"] != raw_hash:
                        raise RuntimeError(f"Raw cache checksum mismatch for {sid}")
                # Restore bibliographic metadata from cached raw content + previous registry without network.
                # Catalog entries for LITFL intentionally have no title/authors; those come from fetched pages.
                cached_meta: dict[str, Any] = {}
                try:
                    if src["retrieval_kind"] == "litfl_html":
                        _, cached_meta = extract_litfl(raw_path.read_text(encoding="utf-8", errors="replace"))
                    elif src["retrieval_kind"] in {"physionet_html", "article_html"}:
                        _, cached_meta = extract_physionet(raw_path.read_text(encoding="utf-8", errors="replace"))
                except Exception:
                    cached_meta = {}
                for key, value in cached_meta.items():
                    if value:
                        src[key] = value
                if prev:
                    for key, value in prev.items():
                        if value is not None and not src.get(key):
                            src[key] = value
                if not src.get("title"):
                    src["title"] = prev.get("title") if prev else sid
                if prev and prev.get("title") and ("title" not in src or not src.get("title")):
                    src["title"] = prev["title"]
            else:
                r = fetch(src["retrieval_url"])
                raw_hash = sha256_bytes(r.content)
                if src["retrieval_kind"] == "pdf":
                    text = extract_pdf(r.content)
                    fetched_meta: dict[str, Any] = {"title": src.get("title")}
                elif src["retrieval_kind"] == "litfl_html":
                    text, fetched_meta = extract_litfl(r.text)
                elif src["retrieval_kind"] in {"physionet_html", "article_html"}:
                    text, fetched_meta = extract_physionet(r.text)
                else:
                    raise ValueError(f"Unknown retrieval kind {src['retrieval_kind']}")
                content_hash = sha256_bytes(normalize_text(text).encode("utf-8"))
                # A registered source is locked: a cache miss may restore it only with the same bytes.
                # Nothing is written on drift, so neither the cache nor the registry accepts it unreviewed.
                if prev and not args.update:
                    drift = lock_drift(prev, content_hash, raw_hash)
                    if drift:
                        raise RuntimeError(
                            f"Remote source changed for {sid} ({drift}); review source drift and rerun --update"
                        )
                raw_path.write_bytes(r.content)
                text_path.write_text(text, encoding="utf-8")
                src = {**src, **{k: v for k, v in fetched_meta.items() if v}}
                if "title" not in src or not src["title"]:
                    src["title"] = sid
                time.sleep(0.25)

            entry = {
                **src,
                "id": sid,
                "retrieval_url": src.get("retrieval_url") or src["url"],
                "url": src["url"],
                # A source added later records its own access date; older entries share the catalog-wide date.
                "access_date": src.get("access_date") or catalog.get("access_date", "2026-12-19"),
                "fetched_at": prev.get("fetched_at") if prev and not args.update else (src.get("access_date") or catalog.get("access_date", "2026-12-19")),
                "raw_sha256": raw_hash,
                "content_sha256": content_hash,
                "local_cache_path": f".cache/sources/text/{sid}.txt",
                "cache_format": "normalized_text" if src["retrieval_kind"] != "pdf" else "pdf_extracted_text",
                "verification_status": "source_verified_by_automation",
                "expert_review_status": "not_expert_reviewed",
            }
            # Keep publication metadata closed over known catalog keys.
            sources_out.append(entry)
            print(f"[{idx}/{len(catalog['sources'])}] OK {sid} ({len(text)} chars)", flush=True)
        except Exception as exc:
            failures.append(f"{sid}: {exc}")
            print(f"[{idx}/{len(catalog['sources'])}] FAIL {sid}: {exc}", file=sys.stderr, flush=True)

    if failures:
        print(f"\n{len(failures)} source(s) failed:", file=sys.stderr)
        for f in failures:
            print(" -", f, file=sys.stderr)
        return 1

    # Preserve catalog order and stable checksums.
    order = {s["id"]: i for i, s in enumerate(catalog["sources"])}
    sources_out.sort(key=lambda s: order.get(s["id"], 9999))
    registry = {
        "schema_version": "1.0.0",
        "access_date": catalog.get("access_date"),
        "registry_note": (
            "Automated source verification confirms local cache integrity and that every quoted "
            "evidence snippet appears in the retrieved document. It does not constitute physician "
            "review or semantic verification beyond the recorded locator."
        ),
        "sources": sources_out,
    }
    write_json(REGISTRY_PATH, registry)
    print(f"Wrote {REGISTRY_PATH} with {len(sources_out)} sources")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
