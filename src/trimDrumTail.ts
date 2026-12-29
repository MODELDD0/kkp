import type { ChartData } from "./types";

// Some drum files have an end marker tens of seconds after the bar grid.
// Keep a final measure for display without changing the source timeline.
export function trimDrumTail(chart: ChartData): ChartData {
  const { barLines, endTick } = chart;
  if (chart.instrument !== "drum" || barLines.length < 2) return chart;

  const lastBar = barLines[barLines.length - 1];
  let measure = 0;
  for (let i = Math.max(1, barLines.length - 4); i < barLines.length; i++) {
    measure = Math.max(measure, barLines[i] - barLines[i - 1]);
  }
  if (!measure || endTick - lastBar <= 2 * measure) return chart;

  let displayEnd = Math.max(lastBar + measure, chart.beatLines.at(-1) ?? 0);
  for (const note of chart.notes) {
    displayEnd = Math.max(displayEnd, note.realTick + (note.holdTicks ?? 0));
  }
  return displayEnd < endTick ? { ...chart, endTick: displayEnd } : chart;
}
