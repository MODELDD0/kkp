#!/usr/bin/env python3
"""Build compact gzipped multi-era GITADORA difficulty history index (v2).

Combines:
  1. XG ~ GALAXY WAVE DELTA (14 generations, 0.00-9.99 scale, SQ3) from gd_history/难度数据库/GITADORA.sqlite
  2. GF11/dm10 & V ~ V8 (9 generations, 1-99 integer scale, SQ2) from gd_history/classic_wiki/*.html

Only keeps songs matched to public/data/library-index.json.gz (overlap of both libraries),
writing public/data/history-index.json.gz.
"""

from __future__ import annotations

import argparse
import collections
import gzip
import json
import re
import sqlite3
import unicodedata
from pathlib import Path
from typing import Any

try:
    from lxml import html as lxml_html
except ImportError:
    lxml_html = None


ROOT = Path(__file__).resolve().parent.parent
DEFAULT_HISTORY_DIR = Path(r"C:\Users\52439\Documents\others\gd_history")

XG_SHORT_VERSIONS = [
    "XG", "XG2", "XG3", "GD", "OD", "TB", "TBRe",
    "MX", "EX", "NX", "HV", "FU", "GW", "Δ",
]

CLASSIC_VERSIONS = [
    "GF11th / dm10th",
    "V",
    "V2",
    "V3",
    "V4",
    "V5",
    "V6",
    "V7",
    "V8",
]

CLASSIC_SHORT_VERSIONS = [
    "11/10", "V", "V2", "V3", "V4", "V5", "V6", "V7", "V8",
]

CLASSIC_VERSION_FILES = [
    (0, ["11th10th_new.html"]),
    (1, ["V_all.html"]),
    (2, ["V2_new.html", "V2_old.html"]),
    (3, ["V3_new.html", "V3_old.html"]),
    (4, ["V4_new.html", "V4_old.html"]),
    (5, ["V5_new.html", "V5_old.html"]),
    (6, ["V6_new.html", "V6_old.html"]),
    (7, ["V7_new.html", "V7_old.html"]),
    (8, ["V8_new.html", "V8_old.html"]),
]

XG_PART_TO_IDX = {"D": 0, "G": 1, "B": 2}

FORMATS = ("sq2", "sq3")
PARTS = ("drum", "guitar", "bass", "open")
LEVELS = ("basic", "advanced", "extreme", "master")
SLOTS = [(f, p, l) for f in FORMATS for p in PARTS for l in LEVELS]

MANUAL_NORM_MAP = {
    "magicmusicmagic(gf専用)": "magicmusicmagic",
    "dependonme(dm専用)": "dependonme",
    "diezauberflte": "diezauberflöte",
    "zёnith": "zënith",
    "lucky?staff(dm:v)": "lucky?staff",
    "stillofthenight(dm:v4)": "stillofthenight",
    "7(★)7(★)7(★)": "777",
    "saviorofsong(feat.myfirststory)": "saviorofsong",
}


def norm_text(s: str) -> str:
    x = re.sub(r"\s+", "", unicodedata.normalize("NFKC", s or "")).lower()
    return MANUAL_NORM_MAP.get(x, x)


def norm_classic_title(s: str) -> str:
    s = re.sub(r"[（(](?:GF専用|DM専用|GF|DM|CS|版権|ロング|LONG)[）)]", "", s or "", flags=re.I)
    s = s.replace("’", "'").replace("‘", "'")
    return norm_text(s)


def norm_loose(s: str) -> str:
    x = unicodedata.normalize("NFKC", s or "").lower()
    x = x.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    x = x.replace("～", "~").replace("－", "-").replace("‐", "-").replace("−", "-")
    x = re.sub(r"[（(](?:gf専用|dm専用|gf|dm|cs|版権|ロング|long)[）)]", "", x)
    x = re.sub(r"[\s\-~!'\".,:;?()\[\]{}/・･★☆♪♡♥※]+", "", x)
    return x


def parse_html_table_rows(table: Any):
    spans: dict[int, tuple[str, int]] = {}
    for row in table.xpath(".//tr"):
        vals = {j: x for j, (x, n) in spans.items()}
        spans = {j: (x, n - 1) for j, (x, n) in spans.items() if n > 1}
        j = 0
        for c in row.xpath("./td|./th"):
            while j in vals:
                j += 1
            x = re.sub(r"\*\d+$", "", c.text_content().strip())
            x = re.sub(r"\s+", " ", x)
            for _ in range(int(c.get("colspan", 1))):
                vals[j] = x
                if c.get("rowspan"):
                    spans[j] = (x, int(c.get("rowspan")) - 1)
                j += 1
        yield [vals.get(k, "") for k in range(len(vals))]


def extract_xg_rechart_flags(history_dir: Path) -> set[tuple[str, str, int, int]]:
    flags: set[tuple[str, str, int, int]] = set()
    if lxml_html is None:
        return flags

    def keyname(title: str) -> str:
        t = title.strip()
        if t == "Fireball":
            return "fireball-new"
        if t == "escape":
            return "escape-chelsy"
        n = norm_text(t.split(">GITADORA")[0].replace("’", "'"))
        return "primalsoul" if n.startswith("primalsoul(dm:") else n

    gd_path = history_dir / "GITADORA_旧曲変更点.html"
    if gd_path.exists():
        doc = lxml_html.fromstring(gd_path.read_text("utf-8"))
        for table in doc.xpath("//table")[:2]:
            for r in table.xpath(".//tr"):
                c = [x.text_content().strip() for x in r]
                for j, p in [(1, "D"), (7, "G")]:
                    if len(c) > j + 3 and re.fullmatch(r"\d\.\d\d", c[j]):
                        flags.add((keyname(c[0]), p, 0, 3))

    gw_path = history_dir / "GITADORA GALAXY WAVE_収録曲変更点.html"
    if gw_path.exists():
        doc = lxml_html.fromstring(gw_path.read_text("utf-8"))
        tables = doc.xpath("//table")
        if tables:
            for r in tables[0].xpath(".//tr"):
                if len(r) == 17:
                    title = r[1].text_content().strip()
                    for j, cell in enumerate(list(r)[5:]):
                        style = cell.get("style", "").lower()
                        if "green" in style or cell.xpath(".//strong"):
                            flags.add((keyname(title), "DGB"[j // 4], j % 4, 12))

    xg3_path = history_dir / "GuitarFreaksXG3＆DrumManiaXG3_旧曲変更点.html"
    if xg3_path.exists():
        doc = lxml_html.fromstring(xg3_path.read_text("utf-8"))
        tables = doc.xpath("//table")
        if len(tables) > 2:
            for r in tables[2].xpath(".//tr"):
                if len(r) == 16:
                    title = r[1].text_content().strip()
                    for j, cell in enumerate(list(r)[4:]):
                        if cell.xpath('.//span[contains(@style,"purple")]'):
                            flags.add((keyname(title), "DGB"[j // 4], j % 4, 2))

    return flags


def load_library_songs(library_gz: Path) -> list[dict[str, Any]]:
    raw = json.loads(gzip.decompress(library_gz.read_bytes()))
    songs: list[dict[str, Any]] = []
    for row in raw:
        music_id, title, artist, status, levels, charts = row[:6]
        first_ver = row[6] if len(row) > 6 and isinstance(row[6], int) else -1
        sq3_levels: dict[tuple[int, int], int] = {}
        sq2_levels: dict[tuple[int, int], int] = {}
        for slot_idx, val in levels:
            fmt, part, diff = SLOTS[slot_idx]
            if fmt == "sq3" and part in ("drum", "guitar", "bass"):
                p_idx = {"drum": 0, "guitar": 1, "bass": 2}[part]
                t_idx = {"basic": 0, "advanced": 1, "extreme": 2, "master": 3}[diff]
                try:
                    lv100 = round(float(val) * 100)
                except ValueError:
                    continue
                if lv100 > 0:
                    sq3_levels[(p_idx, t_idx)] = lv100
            elif fmt == "sq2" and part in ("drum", "guitar", "bass", "open") and diff in ("basic", "advanced", "extreme"):
                p_idx = {"drum": 0, "guitar": 1, "bass": 2, "open": 3}[part]
                t_idx = {"basic": 0, "advanced": 1, "extreme": 2}[diff]
                try:
                    lv_int = round(float(val))
                except ValueError:
                    continue
                if 1 <= lv_int <= 99:
                    sq2_levels[(p_idx, t_idx)] = lv_int
        has_sq3 = any(SLOTS[slot_idx][0] == "sq3" for slot_idx, _ in charts)
        has_sq2 = any(SLOTS[slot_idx][0] == "sq2" for slot_idx, _ in charts)
        songs.append({
            "musicId": music_id,
            "title": title,
            "artist": artist or "",
            "status": status,
            "firstVer": first_ver,
            "sq3Levels": sq3_levels,
            "sq2Levels": sq2_levels,
            "hasSq3": has_sq3,
            "hasSq2": has_sq2,
            "normTitle": norm_text(title),
            "classicNormTitle": norm_classic_title(title),
            "looseTitle": norm_loose(title),
            "normArtist": norm_loose(artist or ""),
        })
    return songs


def xg_level_similarity(
    hist_charts: dict[tuple[int, int], list[list[int]]],
    lib_song: dict[str, Any],
) -> tuple[int, int]:
    lib_levels: dict[tuple[int, int], int] = lib_song["sq3Levels"]
    exact = 0
    compared = 0
    for key, entries in hist_charts.items():
        if not entries or key not in lib_levels:
            continue
        compared += 1
        if entries[-1][1] == lib_levels[key] or any(e[1] == lib_levels[key] for e in entries[-3:]):
            exact += 1
    return exact, compared


def classic_level_similarity(
    classic_charts: dict[tuple[int, int], dict[int, int]],
    lib_song: dict[str, Any],
) -> tuple[int, int]:
    lib_levels: dict[tuple[int, int], int] = lib_song["sq2Levels"]
    exact = 0
    compared = 0
    for key, ver_map in classic_charts.items():
        if not ver_map or key not in lib_levels:
            continue
        compared += 1
        vals = list(ver_map.values())
        if vals[-1] == lib_levels[key] or lib_levels[key] in vals:
            exact += 1
    return exact, compared


def match_xg_songs(
    hist_songs: dict[str, dict[str, Any]],
    lib_songs: list[dict[str, Any]],
    delta_ids: set[str],
) -> dict[str, str]:
    by_norm: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    by_loose: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for s in lib_songs:
        by_norm[s["normTitle"]].append(s)
        by_loose[s["looseTitle"]].append(s)

    matched: dict[str, str] = {}
    used_ids: set[str] = set()

    def score(hs: dict[str, Any], cand: dict[str, Any]) -> tuple[int, int, int, int, int]:
        exact, _ = xg_level_similarity(hs["charts"], cand)
        artist_match = 1 if (
            hs["normArtist"]
            and cand["normArtist"]
            and (hs["normArtist"] in cand["normArtist"] or cand["normArtist"] in hs["normArtist"])
        ) else 0
        ver_match = 0
        if cand["firstVer"] >= 17 and hs["firstVer"] == cand["firstVer"] - 17:
            ver_match = 2
        elif 0 <= cand["firstVer"] < 17 and hs["firstVer"] == 0:
            ver_match = 1
        delta_match = 1 if (hs["inDelta"] == (cand["musicId"] in delta_ids)) else 0
        has_charts = 1 if cand["hasSq3"] else 0
        return (exact, artist_match, ver_match, delta_match, has_charts)

    pending_multi: list[tuple[str, list[dict[str, Any]]]] = []
    for sk, hs in hist_songs.items():
        cands = by_norm.get(norm_text(hs["title"])) or by_norm.get(sk)
        if not cands:
            continue
        if len(cands) == 1:
            c = cands[0]
            if c["musicId"] not in used_ids:
                matched[sk] = c["musicId"]
                used_ids.add(c["musicId"])
        else:
            pending_multi.append((sk, cands))

    for sk, cands in pending_multi:
        hs = hist_songs[sk]
        avail = [c for c in cands if c["musicId"] not in used_ids]
        if not avail:
            continue
        best = max(avail, key=lambda c: score(hs, c))
        matched[sk] = best["musicId"]
        used_ids.add(best["musicId"])

    for sk, hs in hist_songs.items():
        if sk in matched:
            continue
        cands = [c for c in by_loose.get(norm_loose(hs["title"]), []) if c["musicId"] not in used_ids]
        if not cands:
            continue
        best = max(cands, key=lambda c: score(hs, c))
        exact, compared = xg_level_similarity(hs["charts"], best)
        artist_ok = bool(
            hs["normArtist"]
            and best["normArtist"]
            and (hs["normArtist"] in best["normArtist"] or best["normArtist"] in hs["normArtist"])
        )
        if len(cands) == 1 and (compared == 0 or exact >= max(1, compared // 2) or artist_ok):
            matched[sk] = best["musicId"]
            used_ids.add(best["musicId"])
        elif exact >= max(2, compared // 2) or (artist_ok and exact >= 1):
            matched[sk] = best["musicId"]
            used_ids.add(best["musicId"])

    unmatched_lib = [s for s in lib_songs if s["musicId"] not in used_ids and len(s["sq3Levels"]) >= 6]
    for sk, hs in hist_songs.items():
        if sk in matched or len(hs["charts"]) < 6:
            continue
        best_cand = None
        best_exact = 0
        for cand in unmatched_lib:
            if cand["musicId"] in used_ids:
                continue
            exact, compared = xg_level_similarity(hs["charts"], cand)
            if compared >= 6 and exact == compared and exact > best_exact:
                artist_ok = bool(
                    hs["normArtist"]
                    and cand["normArtist"]
                    and (hs["normArtist"] in cand["normArtist"] or cand["normArtist"] in hs["normArtist"])
                )
                if artist_ok or exact >= 9:
                    best_cand = cand
                    best_exact = exact
        if best_cand is not None:
            matched[sk] = best_cand["musicId"]
            used_ids.add(best_cand["musicId"])

    return matched


def parse_classic_wiki(classic_dir: Path) -> dict[str, dict[str, Any]]:
    songs: dict[str, dict[str, Any]] = {}
    if lxml_html is None or not classic_dir.exists():
        return songs

    for vid, files in CLASSIC_VERSION_FILES:
        for fn in files:
            path = classic_dir / fn
            if not path.exists():
                continue
            doc = lxml_html.fromstring(path.read_text("utf-8", errors="replace"))
            for table in doc.xpath("//table"):
                rows = list(parse_html_table_rows(table))
                if len(rows) < 4:
                    continue
                head0 = rows[0]
                head1 = rows[1]
                if "BPM" not in head0:
                    continue
                drum_idx = next((j for j, x in enumerate(head0) if "ドラム" in x or x.lower() == "drum"), None)
                if drum_idx is None:
                    continue
                title_idx = next((j for j in range(drum_idx) if "曲名" in head0[j] or "曲名" in head1[j]), 1)
                if title_idx == 0 and drum_idx >= 4 and head0[1] == head0[0]:
                    title_idx = 1
                artist_idx = title_idx + 1
                for r in rows[2:]:
                    if len(r) < drum_idx + 12 or len(set(r)) == 1:
                        continue
                    raw_title = r[title_idx].strip()
                    if not raw_title or raw_title == "曲名":
                        continue
                    artist = r[artist_idx].strip() if artist_idx < drum_idx else ""
                    slots = r[drum_idx : drum_idx + 12]
                    parsed_vals: list[tuple[int, int, int]] = []
                    for j, cell in enumerate(slots):
                        m = re.fullmatch(r"(\d{1,2})", cell.strip())
                        if m:
                            lv = int(m.group(1))
                            if 1 <= lv <= 99:
                                parsed_vals.append((j // 3, j % 3, lv))
                    if not parsed_vals:
                        continue

                    # Disambiguate rare duplicate titles by artist if needed (e.g. Fireball)
                    base_key = norm_classic_title(raw_title)
                    if base_key == "fireball" and "b'z" not in artist.lower():
                        base_key = "fireball-classic-alt"

                    rec = songs.get(base_key)
                    if rec is None:
                        rec = {
                            "key": base_key,
                            "title": raw_title,
                            "artist": artist,
                            "normArtist": norm_loose(artist),
                            "firstVer": vid,
                            "lastVer": vid,
                            "charts": collections.defaultdict(dict),
                        }
                        songs[base_key] = rec
                    rec["title"] = raw_title
                    if artist:
                        rec["artist"] = artist
                        rec["normArtist"] = norm_loose(artist)
                    rec["firstVer"] = min(rec["firstVer"], vid)
                    rec["lastVer"] = max(rec["lastVer"], vid)
                    for p_idx, t_idx, lv in parsed_vals:
                        rec["charts"][(p_idx, t_idx)][vid] = lv

    return songs


def match_classic_songs(
    classic_songs: dict[str, dict[str, Any]],
    lib_songs: list[dict[str, Any]],
) -> dict[str, str]:
    # Exclude special "(CLASSIC)" / "（チャレンジ）" / practice rows from matching regular V-series songs
    eligible_lib = [
        s for s in lib_songs
        if "(classic)" not in s["title"].lower()
        and "（チャレンジ）" not in s["title"]
        and "practice" not in s["title"].lower()
        and "how to" not in s["title"].lower()
    ]
    by_norm: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    by_loose: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for s in eligible_lib:
        by_norm[s["classicNormTitle"]].append(s)
        by_loose[s["looseTitle"]].append(s)

    matched: dict[str, str] = {}
    used_ids: set[str] = set()

    def score(cs: dict[str, Any], cand: dict[str, Any]) -> tuple[int, int, int, int]:
        exact, _ = classic_level_similarity(cs["charts"], cand)
        artist_match = 1 if (
            cs["normArtist"]
            and cand["normArtist"]
            and (cs["normArtist"] in cand["normArtist"] or cand["normArtist"] in cs["normArtist"])
        ) else 0
        # Classic songs debuted in GF1st..V6 (0..16) or XG/XG2 (17..18 for V7/V8)
        ver_ok = 2 if (0 <= cand["firstVer"] <= 18) else 0
        has_sq2 = 1 if cand["hasSq2"] else 0
        return (exact, artist_match, ver_ok, has_sq2)

    pending_multi: list[tuple[str, list[dict[str, Any]]]] = []
    for ck, cs in classic_songs.items():
        cands = by_norm.get(norm_classic_title(cs["title"])) or by_norm.get(ck)
        if not cands:
            continue
        if len(cands) == 1:
            c = cands[0]
            if c["musicId"] not in used_ids and c["firstVer"] <= 18:
                matched[ck] = c["musicId"]
                used_ids.add(c["musicId"])
        else:
            pending_multi.append((ck, cands))

    for ck, cands in pending_multi:
        cs = classic_songs[ck]
        avail = [c for c in cands if c["musicId"] not in used_ids and c["firstVer"] <= 18]
        if not avail:
            continue
        best = max(avail, key=lambda c: score(cs, c))
        matched[ck] = best["musicId"]
        used_ids.add(best["musicId"])

    for ck, cs in classic_songs.items():
        if ck in matched:
            continue
        cands = [
            c for c in by_loose.get(norm_loose(cs["title"]), [])
            if c["musicId"] not in used_ids and c["firstVer"] <= 18
        ]
        if not cands:
            continue
        best = max(cands, key=lambda c: score(cs, c))
        exact, compared = classic_level_similarity(cs["charts"], best)
        artist_ok = bool(
            cs["normArtist"]
            and best["normArtist"]
            and (cs["normArtist"] in best["normArtist"] or best["normArtist"] in cs["normArtist"])
        )
        if len(cands) == 1 and (compared == 0 or exact >= max(1, compared // 2) or artist_ok):
            matched[ck] = best["musicId"]
            used_ids.add(best["musicId"])
        elif exact >= max(2, compared // 2) or (artist_ok and exact >= 1):
            matched[ck] = best["musicId"]
            used_ids.add(best["musicId"])

    return matched


def build_history_index(history_dir: Path, output_path: Path) -> dict[str, Any]:
    sqlite_path = history_dir / "难度数据库" / "GITADORA.sqlite"
    if not sqlite_path.exists():
        raise FileNotFoundError(f"Missing SQLite database: {sqlite_path}")

    library_gz = ROOT / "public" / "data" / "library-index.json.gz"
    delta_json = ROOT / "public" / "data" / "delta-ac-music-ids.json"
    lib_songs = load_library_songs(library_gz)
    delta_ids = set(json.loads(delta_json.read_text("utf-8")))

    # 1. Load XG ~ DELTA from SQLite
    rechart_flags = extract_xg_rechart_flags(history_dir)
    db = sqlite3.connect(sqlite_path.as_uri() + "?mode=ro", uri=True)
    xg_versions = [r[0] for r in db.execute("SELECT version FROM versions ORDER BY id")]
    mid_removals_set = set(db.execute("SELECT version_id, song_key FROM mid_removals"))

    xg_songs: dict[str, dict[str, Any]] = {}
    for ver_id, sk, title, artist, part, tier, lv100, conflict in db.execute(
        """
        SELECT version_id, song_key, title, artist, instrument, tier, level100, conflict
        FROM standard
        ORDER BY version_id, song_key, instrument, tier
        """
    ):
        entry = xg_songs.get(sk)
        if entry is None:
            entry = {
                "songKey": sk,
                "title": title,
                "artist": artist or "",
                "normArtist": norm_loose(artist or ""),
                "firstVer": ver_id,
                "lastVer": ver_id,
                "midRemovals": set(),
                "charts": collections.defaultdict(list),
            }
            xg_songs[sk] = entry
        entry["title"] = title
        if artist:
            entry["artist"] = artist
            entry["normArtist"] = norm_loose(artist)
        entry["lastVer"] = max(entry["lastVer"], ver_id)
        is_mid = (ver_id, sk) in mid_removals_set
        if is_mid:
            entry["midRemovals"].add(ver_id)
        is_rechart = (sk, part, tier, ver_id) in rechart_flags
        flags = int(bool(conflict)) | (2 if is_mid else 0) | (4 if is_rechart else 0)
        p_idx = XG_PART_TO_IDX[part]
        row = [ver_id, lv100] if flags == 0 else [ver_id, lv100, flags]
        entry["charts"][(p_idx, tier)].append(row)

    last_xg_idx = len(xg_versions) - 1
    for hs in xg_songs.values():
        hs["inDelta"] = hs["lastVer"] == last_xg_idx and last_xg_idx not in hs["midRemovals"]

    xg_matched = match_xg_songs(xg_songs, lib_songs, delta_ids)
    xg_by_music_id: dict[str, Any] = {}
    for sk, mid in xg_matched.items():
        hs = xg_songs[sk]
        mid_list = sorted(hs["midRemovals"])
        if hs["lastVer"] == last_xg_idx and last_xg_idx not in hs["midRemovals"]:
            status_code = 0
        elif hs["lastVer"] == last_xg_idx and last_xg_idx in hs["midRemovals"]:
            status_code = 1
        else:
            status_code = 2
        encoded_charts = [
            [p_idx, t_idx, hs["charts"][(p_idx, t_idx)]]
            for (p_idx, t_idx) in sorted(hs["charts"].keys())
        ]
        xg_by_music_id[mid] = [status_code, mid_list, encoded_charts]

    # 2. Load Classic / V-series (GF11/dm10 + V ~ V8)
    classic_dir = history_dir / "classic_wiki"
    classic_songs = parse_classic_wiki(classic_dir)
    classic_matched = match_classic_songs(classic_songs, lib_songs)
    classic_by_music_id: dict[str, Any] = {}
    for ck, mid in classic_matched.items():
        cs = classic_songs[ck]
        encoded_charts = []
        for (p_idx, t_idx) in sorted(cs["charts"].keys()):
            ver_map = cs["charts"][(p_idx, t_idx)]
            entries = [[vid, ver_map[vid]] for vid in sorted(ver_map.keys())]
            encoded_charts.append([p_idx, t_idx, entries])
        if encoded_charts:
            classic_by_music_id[mid] = [encoded_charts]

    # 3. Combine strictly on matched musicIds (overlap with Chart Library)
    all_music_ids = sorted(set(xg_by_music_id.keys()) | set(classic_by_music_id.keys()))
    encoded_songs = [
        [mid, xg_by_music_id.get(mid), classic_by_music_id.get(mid)]
        for mid in all_music_ids
    ]

    payload = {
        "v": 2,
        "xgVersions": xg_versions,
        "xgShortVersions": XG_SHORT_VERSIONS,
        "classicVersions": CLASSIC_VERSIONS,
        "classicShortVersions": CLASSIC_SHORT_VERSIONS,
        "songs": encoded_songs,
    }

    raw_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    gz_bytes = gzip.compress(raw_bytes, compresslevel=9, mtime=0)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(gz_bytes)

    xg_ids = set(xg_by_music_id.keys())
    classic_ids = set(classic_by_music_id.keys())
    both_ids = xg_ids & classic_ids
    classic_only_ids = classic_ids - xg_ids

    return {
        "output": str(output_path),
        "rawKB": round(len(raw_bytes) / 1024, 2),
        "gzipKB": round(len(gz_bytes) / 1024, 2),
        "libraryTotal": len(lib_songs),
        "deltaTotal": len(delta_ids),
        "deltaCoveredByXG": len(xg_ids & delta_ids),
        "xgMatched": len(xg_ids),
        "classicParsed": len(classic_songs),
        "classicMatched": len(classic_ids),
        "bothEras": len(both_ids),
        "classicOnlyAdded": len(classic_only_ids),
        "totalLibraryCovered": len(all_music_ids),
        "uncoveredLibrarySongs": len(lib_songs) - len(all_music_ids),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build combined v2 history-index.json.gz.")
    parser.add_argument("--history-dir", type=Path, default=DEFAULT_HISTORY_DIR)
    parser.add_argument("--output", type=Path, default=ROOT / "public" / "data" / "history-index.json.gz")
    args = parser.parse_args()
    report = build_history_index(args.history_dir, args.output)
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
