#!/usr/bin/env python3
"""Build ultra-compact static data for GitHub Pages from the existing local chart library.

Reuses the existing parsed compact JSON packages (v1) and catalog without modifying
any source files, producing:
  - public/data/library-index.json.gz   (compact catalog index for the homepage)
  - public/data/delta-ac-music-ids.json (Delta AC song filter list)
  - public/data/songs/<id>/<fmt>.json.gz (v2 columnar + delta-encoded song packages)
  - public/.nojekyll

Every generated song package is round-trip decoded and asserted against the source
package to guarantee zero loss of viewer data or rendering fidelity.
"""

from __future__ import annotations

import argparse
import gzip
import json
import shutil
import sys
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path
from typing import Any


FORMATS = ("sq2", "sq3")
PARTS = ("drum", "guitar", "bass", "open")
LEVELS = ("basic", "advanced", "extreme", "master")
SLOTS = [
    (fmt, part, level)
    for fmt in FORMATS
    for part in PARTS
    for level in LEVELS
]
SLOT_INDEX = {slot: idx for idx, slot in enumerate(SLOTS)}


def compact_json_bytes(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def write_gzip_json(path: Path, value: Any) -> int:
    encoded = gzip.compress(compact_json_bytes(value), compresslevel=9, mtime=0)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(encoded)
    return len(encoded)


def read_json_maybe_gz(path: Path) -> Any:
    raw = path.read_bytes()
    if path.suffix == ".gz":
        raw = gzip.decompress(raw)
    return json.loads(raw)


def delta_encode(values: list[int]) -> list[int]:
    if not values:
        return []
    out = [values[0]]
    for i in range(1, len(values)):
        out.append(values[i] - values[i - 1])
    return out


def delta_decode(values: list[int]) -> list[int]:
    if not values:
        return []
    out = [values[0]]
    acc = values[0]
    for i in range(1, len(values)):
        acc += values[i]
        out.append(acc)
    return out


def encode_tempos(events: list[dict[str, int]]) -> list[int]:
    out: list[int] = []
    prev = 0
    for event in events:
        tick = event["realTick"]
        out.append(tick - prev)
        out.append(event["microsecondsPerQuarter"])
        prev = tick
    return out


def decode_tempos(encoded: list[int]) -> list[dict[str, int]]:
    out: list[dict[str, int]] = []
    tick = 0
    for i in range(0, len(encoded), 2):
        tick += encoded[i]
        out.append({"realTick": tick, "microsecondsPerQuarter": encoded[i + 1]})
    return out


def load_first_versions(mdb_path: Path | None) -> dict[str, int]:
    if mdb_path is None or not mdb_path.is_file():
        return {}
    root = ET.parse(mdb_path).getroot()
    versions: dict[str, int] = {}
    for node in root.findall("mdb_data"):
        raw_id = (node.findtext("music_id") or "").strip()
        raw_ver = (node.findtext("first_ver") or "").strip()
        if not raw_id or not raw_ver:
            continue
        try:
            music_id = f"{int(raw_id):04d}"
            gf_ver = int(raw_ver.split()[0])
        except ValueError:
            continue
        versions[music_id] = gf_ver
    return versions


def encode_library_index(catalog: dict[str, Any], versions: dict[str, int]) -> list[Any]:
    rows = []
    for song in catalog["songs"]:
        levels: list[list[Any]] = []
        formats = song.get("formats") or {}
        for idx, (fmt, part, level) in enumerate(SLOTS):
            val = (formats.get(fmt) or {}).get(part, {}).get(level)
            if val:
                levels.append([idx, val])
        charts = [
            [
                SLOT_INDEX[(c["format"], c["instrument"], c["difficulty"])],
                c.get("officialLevel", ""),
            ]
            for c in song.get("charts", [])
        ]
        rows.append([
            song["musicId"],
            song["title"],
            song["artist"],
            song["status"],
            levels,
            charts,
            versions.get(song["musicId"], -1),
        ])
    return rows


def encode_package_v2(pkg: dict[str, Any]) -> dict[str, Any]:
    """Encode a v1 compact package into v2 columnar/delta format with zero viewer loss."""
    pairs_set: set[tuple[int, str | None]] = set()
    for chart in pkg["charts"]:
        for note in chart["notes"]:
            pairs_set.add((note["sampleCode"], note["sampleName"]))

    pair_list = sorted(pairs_set, key=lambda x: (x[0], "" if x[1] is None else x[1]))
    pair_index = {pair: idx for idx, pair in enumerate(pair_list)}

    sample_codes = delta_encode([p[0] for p in pair_list])
    sample_names = [p[1] for p in pair_list]

    def encode_chart(chart: dict[str, Any]) -> dict[str, Any]:
        notes = chart["notes"]
        is_drum = chart["instrument"] == "drum"
        dt: list[int] = []
        dr: list[int] = []
        vals: list[int] = []
        holds: list[int] = []
        dsi: list[int] = []

        prev_t = 0
        prev_r = 0
        prev_si = 0

        for idx, note in enumerate(notes):
            tick = note["realTick"]
            dt.append(tick - prev_t)
            prev_t = tick

            rec = note["recordIndex"]
            dr.append(rec - prev_r)
            prev_r = rec

            if is_drum:
                vals.append(-1 if note["lane"] is None else note["lane"])
            else:
                v = (note["fretMask"] or 0) & 31
                if note["open"]:
                    v |= 32
                if note["wailDirection"] == "up":
                    v |= 64
                elif note["wailDirection"] == "down":
                    v |= 128
                elif note["wail"]:
                    v |= 256
                if note["fretMask"] is None:
                    v |= 512
                vals.append(v)

            if note["holdTicks"] is not None:
                holds.append(idx)
                holds.append(note["holdTicks"])

            si = pair_index[(note["sampleCode"], note["sampleName"])]
            dsi.append(si - prev_si)
            prev_si = si

        encoded: dict[str, Any] = {
            "id": chart["id"],
            "f": chart["format"],
            "fl": chart["formatLabel"],
            "i": chart["instrument"],
            "d": chart["difficulty"],
            "ds": chart["difficultyShort"],
            "lv": chart["officialLevel"],
            "sf": chart["sourceFile"],
            "hx": chart["chartIdHex"],
            "nc": chart["noteCount"],
            "dt": dt,
            "v": vals,
            "si": dsi,
        }
        if dr and (dr[0] != 0 or any(x != 1 for x in dr[1:])):
            encoded["dr"] = dr
        if holds:
            encoded["h"] = holds
        if "endTick" in chart:
            encoded["et"] = chart["endTick"]
        if "barLines" in chart:
            encoded["bl"] = delta_encode(chart["barLines"])
        if "beatLines" in chart:
            encoded["bt"] = delta_encode(chart["beatLines"])
        if "tempoEvents" in chart:
            encoded["te"] = encode_tempos(chart["tempoEvents"])
        return encoded

    sf = pkg.get("sharedChartFields") or {}
    encoded_sf: dict[str, Any] = {}
    if "endTick" in sf:
        encoded_sf["et"] = sf["endTick"]
    if "barLines" in sf:
        encoded_sf["bl"] = delta_encode(sf["barLines"])
    if "beatLines" in sf:
        encoded_sf["bt"] = delta_encode(sf["beatLines"])
    if "tempoEvents" in sf:
        encoded_sf["te"] = encode_tempos(sf["tempoEvents"])

    return {
        "v": 2,
        "tps": pkg["ticksPerSecond"],
        "pps": pkg["pixelsPerSecond"],
        "mpc": pkg["measuresPerColumn"],
        "s": pkg["song"],
        "p": [
            [p["addressMilliseconds"], p["realTick"], p["typeCode"], p["kind"], p["label"]]
            for p in pkg.get("phrases", [])
        ],
        "sc": sample_codes,
        "sn": sample_names,
        "sf": encoded_sf,
        "c": [encode_chart(c) for c in pkg["charts"]],
    }


def decode_package_v2(enc: dict[str, Any]) -> dict[str, Any]:
    """Reference Python decoder mirroring src/chartLoader.ts for 100% parity verification."""
    tps = enc["tps"]
    sample_codes = delta_decode(enc["sc"])
    sample_names = enc["sn"]
    esf = enc["sf"]
    shared: dict[str, Any] = {}
    if "et" in esf:
        shared["endTick"] = esf["et"]
    if "bl" in esf:
        shared["barLines"] = delta_decode(esf["bl"])
    if "bt" in esf:
        shared["beatLines"] = delta_decode(esf["bt"])
    if "te" in esf:
        shared["tempoEvents"] = decode_tempos(esf["te"])

    charts = []
    for ec in enc["c"]:
        is_drum = ec["i"] == "drum"
        dt = ec["dt"]
        dr = ec.get("dr")
        vals = ec["v"]
        dsi = ec["si"]
        holds_map: dict[int, int] = {}
        raw_holds = ec.get("h") or []
        for idx in range(0, len(raw_holds), 2):
            holds_map[raw_holds[idx]] = raw_holds[idx + 1]

        notes = []
        tick = 0
        rec = 0
        si = 0
        for idx in range(len(dt)):
            tick += dt[idx]
            if dr is None:
                rec = idx
            else:
                rec += dr[idx]
            si += dsi[idx]
            v = vals[idx]
            if is_drum:
                lane = None if v == -1 else v
                fret_mask = None
                is_open = False
                wail = False
                wail_dir = None
            else:
                lane = None
                fret_mask = None if (v & 512) else (v & 31)
                is_open = bool(v & 32)
                if v & 64:
                    wail = True
                    wail_dir = "up"
                elif v & 128:
                    wail = True
                    wail_dir = "down"
                elif v & 256:
                    wail = True
                    wail_dir = None
                else:
                    wail = False
                    wail_dir = None

            notes.append({
                "realTick": tick,
                "timeSeconds": tick / tps,
                "sampleCode": sample_codes[si],
                "sampleName": sample_names[si],
                "recordIndex": rec,
                "holdTicks": holds_map.get(idx),
                "lane": lane,
                "fretMask": fret_mask,
                "open": is_open,
                "wail": wail,
                "wailDirection": wail_dir,
            })

        chart: dict[str, Any] = {
            "id": ec["id"],
            "format": ec["f"],
            "formatLabel": ec["fl"],
            "instrument": ec["i"],
            "difficulty": ec["d"],
            "difficultyShort": ec["ds"],
            "officialLevel": ec["lv"],
            "sourceFile": ec["sf"],
            "chartIdHex": ec["hx"],
            "noteCount": ec["nc"],
            "notes": notes,
        }
        if "et" in ec:
            chart["endTick"] = ec["et"]
        if "bl" in ec:
            chart["barLines"] = delta_decode(ec["bl"])
        if "bt" in ec:
            chart["beatLines"] = delta_decode(ec["bt"])
        if "te" in ec:
            chart["tempoEvents"] = decode_tempos(ec["te"])
        charts.append(chart)

    phrases = [
        {
            "addressMilliseconds": p[0],
            "realTick": p[1],
            "timeSeconds": p[0] / 1000.0,
            "typeCode": p[2],
            "kind": p[3],
            "label": p[4],
        }
        for p in enc["p"]
    ]
    return {
        "ticksPerSecond": tps,
        "pixelsPerSecond": enc["pps"],
        "measuresPerColumn": enc["mpc"],
        "song": enc["s"],
        "phrases": phrases,
        "sharedChartFields": shared,
        "charts": charts,
    }


def verify_roundtrip(src: dict[str, Any], dec: dict[str, Any], label: str) -> None:
    for field in ("ticksPerSecond", "pixelsPerSecond", "measuresPerColumn", "song"):
        assert src[field] == dec[field], f"{label}: mismatch in {field}"

    assert len(src["phrases"]) == len(dec["phrases"]), f"{label}: phrase count mismatch"
    for sp, dp in zip(src["phrases"], dec["phrases"]):
        for pf in ("addressMilliseconds", "realTick", "typeCode", "kind", "label"):
            assert sp[pf] == dp[pf], f"{label}: phrase {pf} mismatch"
        assert abs(sp["timeSeconds"] - dp["timeSeconds"]) <= 1e-3, f"{label}: phrase timeSeconds mismatch"

    assert src.get("sharedChartFields", {}) == dec["sharedChartFields"], f"{label}: sharedChartFields mismatch"
    assert len(src["charts"]) == len(dec["charts"]), f"{label}: chart count mismatch"

    for sc, dc in zip(src["charts"], dec["charts"]):
        for cf in (
            "id", "format", "formatLabel", "instrument", "difficulty",
            "difficultyShort", "officialLevel", "sourceFile", "chartIdHex",
            "noteCount", "endTick", "barLines", "beatLines", "tempoEvents",
        ):
            assert sc.get(cf) == dc.get(cf), f"{label} {sc['id']}: mismatch in {cf}"
        assert len(sc["notes"]) == len(dc["notes"]), f"{label} {sc['id']}: note count mismatch"
        for sn, dn in zip(sc["notes"], dc["notes"]):
            for nf in (
                "realTick", "sampleCode", "sampleName", "recordIndex",
                "holdTicks", "lane", "fretMask", "open", "wail", "wailDirection",
            ):
                assert sn[nf] == dn[nf], f"{label} {sc['id']} rec={sn['recordIndex']}: mismatch in {nf}: {sn[nf]!r} != {dn[nf]!r}"
            assert abs(sn["timeSeconds"] - dn["timeSeconds"]) <= 1e-4, (
                f"{label} {sc['id']} rec={sn['recordIndex']}: timeSeconds mismatch {sn['timeSeconds']} vs {dn['timeSeconds']}"
            )


def main() -> int:
    repo_root = Path(__file__).resolve().parents[1]
    workspace_root = repo_root.parent

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source",
        type=Path,
        default=workspace_root / "offline_chart_library_compact" / "data",
        help="Path to existing compact v1 library data directory.",
    )
    parser.add_argument(
        "--delta-ids",
        type=Path,
        default=workspace_root / "anathema_site" / "app" / "data" / "delta-ac-music-ids.json",
        help="Path to delta-ac-music-ids.json.",
    )
    parser.add_argument(
        "--mdb",
        type=Path,
        default=workspace_root / "xml" / "mdb_nt.xml",
        help="Path to MDB XML for first_ver (version) metadata.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=repo_root / "public" / "data",
        help="Destination static data directory.",
    )
    parser.add_argument(
        "--index-only",
        action="store_true",
        help="Only regenerate library-index.json.gz and delta-ac-music-ids.json without rebuilding song packages.",
    )
    parser.add_argument(
        "--skip-verify",
        action="store_true",
        help="Skip full round-trip verification (faster, not recommended).",
    )
    args = parser.parse_args()

    source = args.source.resolve()
    delta_ids_path = args.delta_ids.resolve()
    mdb_path = args.mdb.resolve() if args.mdb else None
    output = args.output.resolve()

    catalog_path = source / "catalog.json.gz"
    if not catalog_path.is_file():
        catalog_path = source / "catalog.json"
    songs_dir = source / "songs"
    if not catalog_path.is_file() or not songs_dir.is_dir():
        raise SystemExit(f"Source library data is incomplete: {source}")
    if not delta_ids_path.is_file():
        raise SystemExit(f"Delta AC music IDs file not found: {delta_ids_path}")

    if not args.index_only:
        if output.exists():
            shutil.rmtree(output)
    output.mkdir(parents=True, exist_ok=True)

    # 1. Library index (compact encoded + gzipped, with first_ver from MDB XML)
    catalog = read_json_maybe_gz(catalog_path)
    versions = load_first_versions(mdb_path)
    library_index = encode_library_index(catalog, versions)
    index_gz_bytes = write_gzip_json(output / "library-index.json.gz", library_index)
    versioned_songs = sum(1 for row in library_index if row[6] >= 0)

    # 2. Delta AC music IDs (minified JSON)
    delta_ids = json.loads(delta_ids_path.read_text(encoding="utf-8"))
    delta_bytes = compact_json_bytes(delta_ids)
    (output / "delta-ac-music-ids.json").write_bytes(delta_bytes)

    if args.index_only:
        print(json.dumps({
            "mode": "index-only",
            "catalogSongs": len(catalog["songs"]),
            "versionedSongs": versioned_songs,
            "deltaAcSongs": len(delta_ids),
            "libraryIndexGzBytes": index_gz_bytes,
            "deltaAcIdsBytes": len(delta_bytes),
        }, ensure_ascii=False, indent=2))
        return 0

    # 3. Song packages -> v2 ultra-compact gzipped JSON
    package_files = sorted(songs_dir.rglob("*.json.gz"))
    source_bytes_total = catalog_path.stat().st_size
    output_bytes_total = index_gz_bytes + len(delta_bytes)
    format_counts: Counter[str] = Counter()
    total_charts = 0
    total_notes = 0
    max_file_bytes = 0
    max_file_name = ""

    for idx, src_path in enumerate(package_files, start=1):
        rel = src_path.relative_to(songs_dir)
        src_size = src_path.stat().st_size
        source_bytes_total += src_size

        pkg = read_json_maybe_gz(src_path)
        encoded = encode_package_v2(pkg)
        if not args.skip_verify:
            decoded = decode_package_v2(encoded)
            verify_roundtrip(pkg, decoded, rel.as_posix())

        dst_path = output / "songs" / rel
        written = write_gzip_json(dst_path, encoded)
        output_bytes_total += written
        if written > max_file_bytes:
            max_file_bytes = written
            max_file_name = rel.as_posix()

        fmt = src_path.name.split(".")[0]
        format_counts[fmt] += 1
        total_charts += len(pkg["charts"])
        total_notes += sum(len(c["notes"]) for c in pkg["charts"])

        if idx % 250 == 0 or idx == len(package_files):
            print(f"Processed {idx}/{len(package_files)} packages ({output_bytes_total / 1e6:.2f} MB)...", flush=True)

    # Ensure .nojekyll exists at public/.nojekyll
    nojekyll = output.parent / ".nojekyll"
    nojekyll.write_text("", encoding="utf-8")

    summary = {
        "source": str(source),
        "output": str(output),
        "catalogSongs": len(catalog["songs"]),
        "deltaAcSongs": len(delta_ids),
        "packages": len(package_files),
        "packagesByFormat": dict(format_counts),
        "charts": total_charts,
        "notes": total_notes,
        "libraryIndexGzBytes": index_gz_bytes,
        "deltaAcIdsBytes": len(delta_bytes),
        "sourceV1GzBytes": source_bytes_total,
        "outputV2GzBytes": output_bytes_total,
        "sizeRatioVsV1": round(output_bytes_total / source_bytes_total, 4),
        "maxSingleFileBytes": max_file_bytes,
        "maxSingleFile": max_file_name,
        "verified": not args.skip_verify,
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
