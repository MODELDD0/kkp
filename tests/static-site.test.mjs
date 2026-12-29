import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { decodeCompactPackage, parseMaybeGzipJson } from "../src/chartLoader.ts";
import { decodeHistoryPayload, formatEraDelta, formatEraLevel } from "../src/historyData.ts";
import { decodeLibraryIndex } from "../src/libraryIndex.ts";
import { libraryQuery, readLibraryPreferences } from "../src/libraryPreferences.ts";
import { chartHash, libraryHash, libraryReturnHash, parseHashRoute } from "../src/routing.ts";
import { analyzeRandomInvalidMeasures, randomizeChart } from "../src/randomizeChart.ts";
import { mirrorDrumChart } from "../src/drumMirror.ts";

test("hash routing supports library filters, song deep links, and subdirectory safety", () => {
  assert.deepEqual(parseHashRoute("", ""), { kind: "library", query: "" });
  assert.deepEqual(parseHashRoute("", "?edition=omni&search1=Anathema"), {
    kind: "library",
    query: "?edition=omni&search1=Anathema",
  });
  assert.deepEqual(parseHashRoute("#/?edition=delta-ac&format=sq2", "?ignored=1"), {
    kind: "library",
    query: "?edition=delta-ac&format=sq2",
  });
  assert.deepEqual(
    parseHashRoute("#/song/2341/sq3/guitar/master?edition=delta-ac"),
    {
      kind: "song",
      musicId: "2341",
      format: "sq3",
      instrument: "guitar",
      difficulty: "master",
      query: "?edition=delta-ac",
    },
  );
  assert.equal(chartHash("2341", "sq3", "guitar", "master", "delta-ac"), "#/song/2341/sq3/guitar/master?edition=delta-ac");
  assert.equal(libraryHash("?edition=omni"), "#/?edition=omni");
  assert.equal(libraryReturnHash("?edition=omni", "/?edition=delta-ac&search1=TAG"), "#/?edition=omni&search1=TAG");
});

test("library preferences round-trip cleanly including version search", () => {
  const prefs = readLibraryPreferences(
    "?edition=omni&format=sq2&parts=open,guitar&levels=advanced,extreme&sortPart=open&difficulty=advanced&direction=asc&search1Mode=version&search1=30&search2Mode=level&search2Min=8&search2Max=9.99",
    {},
  );
  assert.deepEqual(readLibraryPreferences(libraryQuery(prefs), {}), prefs);
  assert.equal(prefs.searches[0].mode, "version");
  assert.equal(prefs.searches[0].query, "30");
});

test("parseMaybeGzipJson handles both raw gzip bytes and plain JSON bytes", async () => {
  const plain = new TextEncoder().encode(JSON.stringify({ ok: true, count: 42 }));
  const parsedPlain = await parseMaybeGzipJson(plain.buffer);
  assert.deepEqual(parsedPlain, { ok: true, count: 42 });

  const gzPath = new URL("../public/data/library-index.json.gz", import.meta.url);
  const gzBuf = await readFile(gzPath);
  const index = await parseMaybeGzipJson(gzBuf.buffer.slice(gzBuf.byteOffset, gzBuf.byteOffset + gzBuf.byteLength));
  const catalog = decodeLibraryIndex(index);
  assert.ok(catalog.songs.length >= 2000, `Expected >=2000 songs, got ${catalog.songs.length}`);
  const anathema = catalog.songs.find((s) => s.musicId === "2341");
  assert.ok(anathema, "Expected song 2341 in library index");
  assert.equal(anathema.title, "Anathema");
  assert.equal(anathema.firstVer, 22);
  assert.ok(catalog.songs.every((s) => s.firstVer >= 0 && s.firstVer <= 30), "All songs should have valid firstVer 0..30");
});

test("v2 compact song packages decode cleanly for SQ3 and SQ2 with randomizer and drum mirror", async () => {
  const sq3Path = new URL("../public/data/songs/2341/sq3.json.gz", import.meta.url);
  const sq3Buf = await readFile(sq3Path);
  const sq3Raw = await parseMaybeGzipJson(sq3Buf.buffer.slice(sq3Buf.byteOffset, sq3Buf.byteOffset + sq3Buf.byteLength));
  const sq3 = decodeCompactPackage(sq3Raw);
  assert.equal(sq3.song.musicId, "2341");
  assert.equal(sq3.song.title, "Anathema");
  assert.ok(sq3.phrases.length > 0);

  const guitarMas = sq3.charts.find((c) => c.instrument === "guitar" && c.difficulty === "master");
  assert.ok(guitarMas && guitarMas.notes.length === guitarMas.noteCount);
  const randomized = randomizeChart(guitarMas, "random", 12345);
  assert.equal(randomized.notes.length, guitarMas.notes.length);
  const invalid = analyzeRandomInvalidMeasures(guitarMas);
  assert.ok(Array.isArray(invalid));

  const drumMas = sq3.charts.find((c) => c.instrument === "drum" && c.difficulty === "master");
  assert.ok(drumMas && drumMas.notes.length === drumMas.noteCount);
  const mirrored = mirrorDrumChart(drumMas, "mirror-a");
  assert.equal(mirrored.notes.length, drumMas.notes.length);

  const sq2Path = new URL("../public/data/songs/0000/sq2.json.gz", import.meta.url);
  const sq2Buf = await readFile(sq2Path);
  const sq2Raw = await parseMaybeGzipJson(sq2Buf.buffer.slice(sq2Buf.byteOffset, sq2Buf.byteOffset + sq2Buf.byteLength));
  const sq2 = decodeCompactPackage(sq2Raw);
  assert.equal(sq2.song.musicId, "0000");
  assert.ok(sq2.charts.length > 0);
  assert.ok(sq2.charts[0].barLines.length > 0);
});

test("history-index.json.gz v2 decodes XG+ (0.00-9.99) and Classic V-series (1-99) separately", async () => {
  const histPath = new URL("../public/data/history-index.json.gz", import.meta.url);
  const histBuf = await readFile(histPath);
  const raw = await parseMaybeGzipJson(histBuf.buffer.slice(histBuf.byteOffset, histBuf.byteOffset + histBuf.byteLength));
  const db = decodeHistoryPayload(raw);
  assert.equal(db.xgVersions.length, 14);
  assert.equal(db.classicVersions.length, 9);
  assert.ok(db.byMusicId.size >= 1850, `Expected >=1850 matched songs, got ${db.byMusicId.size}`);

  const anathema = db.byMusicId.get("2341");
  assert.ok(anathema?.xg && !anathema.classic, "Anathema (2341) should have XG+ history only");
  assert.equal(formatEraLevel(845, "xg"), "8.45");
  assert.equal(formatEraDelta(65, "xg"), "+0.65");

  const classicSample = [...db.byMusicId.values()].find((r) => r.classic && r.xg);
  assert.ok(classicSample?.classic, "Expected songs with both Classic V-series and XG+ history");
  assert.ok(classicSample.classic.charts.every((c) => c.entries.every((e) => e.value >= 1 && e.value <= 99)));
  assert.equal(formatEraLevel(76, "classic"), "76");
  assert.equal(formatEraDelta(-3, "classic"), "-3");
});
