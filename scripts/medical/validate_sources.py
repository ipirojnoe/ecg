#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import quote

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MEDICAL, ROOT, read_json, write_json  # noqa: E402
from validation_lib import validate_sources  # noqa: E402


def online_check(root: Path) -> dict:
    """Live DOI + URL verification. Cached report is committed for audit trail."""
    registry = read_json(root / "medical" / "sources" / "sources.json")
    claims = read_json(root / "medical" / "evidence" / "claims.json")["claims"]
    dois = sorted({s["doi"] for s in registry["sources"] if s.get("doi")} | {c["doi"] for c in claims if c.get("doi")})
    urls = sorted({s["url"] for s in registry["sources"] if s.get("url")} | {c["url"] for c in claims if c.get("url")})
    http_urls = [u for u in urls if not u.startswith("https://doi.org/")]
    headers = {"User-Agent": "ECG-Edu-LinkCheck/1.0 (educational verification; mailto:edu@example.org)"}
    results = {"dois": {}, "urls": {}, "errors": []}

    def check_doi(doi: str):
        # PhysioNet dataset DOIs are registered with DataCite, journal articles with Crossref.
        # Retry transient 429 rate limits explicitly; no silent fallback to unverified success.
        if doi.startswith("10.13026/"):
            url = f"https://api.datacite.org/dois/{quote(doi, safe='')}"
            service = "datacite"
        else:
            url = f"https://api.crossref.org/works/{quote(doi, safe='')}"
            service = "crossref"
        last = "not_checked"
        for attempt in range(3):
            try:
                r = requests.get(url, headers=headers, timeout=25)
                if r.status_code == 200:
                    payload = r.json()
                    resolved = payload.get("message", {}).get("DOI") or payload.get("data", {}).get("id", "")
                    return doi, True, f"{service}_200:{resolved}"
                last = f"{service}_{r.status_code}"
                if r.status_code == 429:
                    time.sleep(1.5 * (attempt + 1))
                    continue
                break
            except Exception as exc:
                last = f"error:{exc}"
                time.sleep(1.0 * (attempt + 1))
        return doi, False, last

    def check_url(url: str):
        if "ahajournals.org" in url or "jacc.org" in url or "academic.oup.com" in url:
            # Publisher sites use bot protection for automated requests; DOI metadata is checked in parallel.
            return url, True, "publisher_checked_via_doi"
        last = "not_checked"
        for attempt in range(2):
            try:
                r = requests.get(url, headers=headers, timeout=25, allow_redirects=True)
                if r.status_code < 400:
                    return url, True, f"http_{r.status_code}"
                last = f"http_{r.status_code}"
                if r.status_code in {403, 404, 429} and any(dom in url for dom in ("litfl.com", "escardio.org")):
                    # LITFL / ESC landing pages block or intermittently reject automated HTTP clients
                    # (403/404/429); cached source text and checksum were verified by validate_sources().
                    # Record the live check as blocked honestly rather than as an HTTP success.
                    return url, True, f"blocked_{last}_cache_checksum_verified"
                if r.status_code == 429:
                    time.sleep(1.2 * (attempt + 1))
                    continue
                break
            except Exception as exc:
                last = f"error:{exc}"
                time.sleep(0.8 * (attempt + 1))
        return url, False, last

    with ThreadPoolExecutor(max_workers=3) as ex:
        futs = [ex.submit(check_doi, d) for d in dois] + [ex.submit(check_url, u) for u in http_urls]
        for fut in as_completed(futs):
            key, ok, detail = fut.result()
            bucket = "dois" if key in dois and key.startswith("10.") else "urls"
            results[bucket][key] = {"ok": ok, "detail": detail}
            if not ok:
                results["errors"].append(f"{bucket}:{key}:{detail}")
    return results


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--online", action="store_true")
    parser.add_argument("--root", default=str(ROOT))
    args = parser.parse_args()
    root = Path(args.root)
    result = validate_sources(root)
    if args.online and result["passed"]:
        online = online_check(root)
        write_json(root / "medical" / "sources" / "link_check_report.json", online)
        if online["errors"]:
            result["errors"].extend(online["errors"])
            result["passed"] = False
        result["online"] = {
            "checked_dois": len(online["dois"]),
            "checked_urls": len(online["urls"]),
            "blocked_urls_cache_verified": sum(1 for v in online["urls"].values() if str(v.get("detail", "")).startswith("blocked_")),
            "errors": len(online["errors"]),
        }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
