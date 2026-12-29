#!/usr/bin/env python3
"""Fetch GuitarFreaks & DrumMania V ~ V8 (and 11th/10th) song tables from BEMANIWiki 2nd."""

from __future__ import annotations

import concurrent.futures as cf
import urllib.parse as u
from pathlib import Path

import requests
from lxml import html as lxml_html

DEST_DIR = Path(r"C:\Users\52439\Documents\others\gd_history\classic_wiki")

PAGES = [
    ("11th10th_new", "GUITARFREAKS 11thMIX＆drummania 10thMIX/新曲リスト"),
    ("V_all", "GuitarFreaksV＆DrumManiaV/曲リスト"),
    ("V2_new", "GuitarFreaksV2＆DrumManiaV2/新規収録曲リスト"),
    ("V2_old", "GuitarFreaksV2＆DrumManiaV2/旧曲リスト"),
    ("V2_del", "GuitarFreaksV2＆DrumManiaV2/削除曲リスト"),
    ("V3_new", "GuitarFreaksV3＆DrumManiaV3/新曲リスト"),
    ("V3_old", "GuitarFreaksV3＆DrumManiaV3/旧曲リスト"),
    ("V3_del", "GuitarFreaksV3＆DrumManiaV3/削除曲リスト"),
    ("V4_new", "GuitarFreaksV4＆DrumManiaV4/新曲リスト"),
    ("V4_old", "GuitarFreaksV4＆DrumManiaV4/旧曲リスト"),
    ("V4_del", "GuitarFreaksV4＆DrumManiaV4/削除曲リスト"),
    ("V5_new", "GuitarFreaksV5＆DrumManiaV5/新曲リスト"),
    ("V5_old", "GuitarFreaksV5＆DrumManiaV5/旧曲リスト"),
    ("V5_del", "GuitarFreaksV5＆DrumManiaV5/削除曲リスト"),
    ("V6_new", "GuitarFreaksV6＆DrumManiaV6/新曲リスト"),
    ("V6_old", "GuitarFreaksV6＆DrumManiaV6/旧曲リスト"),
    ("V6_del", "GuitarFreaksV6＆DrumManiaV6/削除曲リスト"),
    ("V7_new", "GuitarFreaksV7＆DrumManiaV7/新曲リスト"),
    ("V7_old", "GuitarFreaksV7＆DrumManiaV7/旧曲リスト"),
    ("V7_del", "GuitarFreaksV7＆DrumManiaV7/削除曲リスト"),
    ("V8_new", "GuitarFreaksV8＆DrumManiaV8/新曲リスト"),
    ("V8_old", "GuitarFreaksV8＆DrumManiaV8/旧曲リスト"),
    ("V8_del", "GuitarFreaksV8＆DrumManiaV8/削除曲リスト"),
]


def wiki_url(page: str) -> str:
    return "https://bemaniwiki.com/index.php?" + u.quote_plus(page)


def fetch_one(item: tuple[str, str]) -> tuple[str, int, int]:
    slug, page = item
    DEST_DIR.mkdir(parents=True, exist_ok=True)
    out = DEST_DIR / f"{slug}.html"
    if not out.exists():
        r = requests.get(wiki_url(page), timeout=30)
        r.raise_for_status()
        out.write_bytes(r.content)
    text = out.read_text("utf-8", errors="replace")
    doc = lxml_html.fromstring(text)
    tables = doc.xpath("//table")
    return slug, out.stat().st_size, len(tables)


def main() -> None:
    with cf.ThreadPoolExecutor(max_workers=4) as pool:
        for slug, size, n_tables in pool.map(fetch_one, PAGES):
            print(f"{slug:14s}  {size:9d} bytes  {n_tables:3d} tables")


if __name__ == "__main__":
    main()
