import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { decodeCompactPackage } from "../src/chartLoader.ts";
import { mirrorDrumChart } from "../src/drumMirror.ts";
import { trimDrumTail } from "../src/trimDrumTail.ts";

test("DELTA drum mirror A swaps pedals, B also swaps three hand pairs", () => {
  const notes = Array.from({ length: 9 }, (_, lane) => ({ lane, realTick: lane * 10 }));
  const chart = { instrument: "drum", format: "sq3", notes };
  for (const [mode, lanes] of [
    ["mirror-a", [0, 1, 5, 3, 4, 2, 6, 7, 8]],
    ["mirror-b", [8, 1, 5, 7, 6, 2, 4, 3, 0]],
  ]) {
    const result = mirrorDrumChart(chart, mode);
    assert.deepEqual(result.notes.map(n => n.lane), lanes);
    assert.deepEqual(mirrorDrumChart(result, mode), chart);
  }
  const classic = { ...chart, format: "sq2" };
  assert.equal(mirrorDrumChart(classic, "mirror-b"), classic);
});

test("trim excessive end markers on SQ3 and SQ2 drums only", () => {
  for (const [id, format, end] of [["2618", "sq3", 31743], ["1871", "sq3", 32040],
    ["2669", "sq3", 34920], ["1625", "sq2", 31185], ["1009", "sq2", 33883]]) {
    const path = new URL(`../public/data/songs/${id}/${format}.json.gz`, import.meta.url);
    const { charts } = decodeCompactPackage(JSON.parse(gunzipSync(readFileSync(path))));
    assert.ok(charts.some(c => c.instrument === "drum"));
    for (const chart of charts) {
      const shown = trimDrumTail(chart);
      if (chart.instrument !== "drum") assert.equal(shown, chart);
      else {
        assert.equal(shown.endTick, end, chart.id);
        assert.ok(chart.endTick > end);
        assert.equal(shown.notes, chart.notes);
        assert.equal(shown.barLines, chart.barLines);
      }
    }
  }
});

test("preserve regular tails, late beats and holds", () => {
  const chart = { instrument: "drum", barLines: [0, 300, 600], beatLines: [1050], endTick: 1200, notes: [] };
  assert.equal(trimDrumTail(chart), chart);
  assert.equal(trimDrumTail({ ...chart, endTick: 6000 }).endTick, 1050);
  assert.equal(trimDrumTail({ ...chart, endTick: 6000, notes: [{ realTick: 1100, holdTicks: 150 }] }).endTick, 1250);
});
