import type { ChartData } from "./types";

export type DrumMirrorMode = "off" | "mirror-a" | "mirror-b";

// SQ3 viewer lane order: LC, HH, LP, SN, HT, BD, LT, FT, RC.
// These are the display-lane equivalents of libshare-pj.dll's
// seqCreateSequenceMirrorXGType1 / seqCreateSequenceMirrorXGType2 tables.
const MIRROR_A_LANES = [8, 1, 5, 7, 6, 2, 4, 3, 0] as const;
const MIRROR_B_LANES = [0, 1, 5, 3, 4, 2, 6, 7, 8] as const;

export function mirrorDrumChart(chart: ChartData, mode: DrumMirrorMode): ChartData {
  if (mode === "off" || chart.format !== "sq3" || chart.instrument !== "drum") return chart;

  const lanes = mode === "mirror-a" ? MIRROR_A_LANES : MIRROR_B_LANES;
  return {
    ...chart,
    notes: chart.notes.map((note) => {
      const lane = note.lane;
      return lane != null && lane >= 0 && lane < lanes.length
        ? { ...note, lane: lanes[lane] }
        : note;
    }),
  };
}
