import { memo, useMemo } from "react";
import type { ChartData, ChartNote, Instrument, PhraseMarker } from "./types";

const GUITAR_FILLS = ["#ff3c3c", "#35df39", "#80c9ff", "#fff874", "#ff83f4"];
const GUITAR_STROKES = ["#c71f1f", "#03aa10", "#0b6cba", "#eb9c26", "#d002bc"];
const GUITAR_NAMES = ["R", "G", "B", "Y", "P"];

const DRUM_FILLS = [
  "#ff92c6",
  "#5fbcff",
  "#ff8fc4",
  "#ffeca7",
  "#abffb6",
  "#dad1ff",
  "#ffb0b0",
  "#ffd7b4",
  "#80caff",
];
const DRUM_STROKES = [
  "#951b55",
  "#256795",
  "#951b55",
  "#c9a211",
  "#27ae39",
  "#603cff",
  "#951c1c",
  "#955925",
  "#256795",
];
const DRUM_NAMES = ["LC", "HH", "LP", "SN", "HT", "BD", "LT", "FT", "RC"];
const CYMBAL_DRUM_LANES = new Set([0, 1, 8]);
const PEDAL_DRUM_LANES = new Set([2, 5]);
const SQ2_DRUM_FILLS = ["#5fbcff", "#ffeca7", "#dad1ff", "#abffb6", "#ffb0b0", "#80caff"];
const SQ2_DRUM_STROKES = ["#256795", "#c9a211", "#603cff", "#27ae39", "#951c1c", "#256795"];
const SQ2_DRUM_NAMES = ["LC", "SN", "BD", "HT", "LT", "RC"];
const SQ2_CYMBAL_DRUM_LANES = new Set([0, 5]);
const SQ2_PEDAL_DRUM_LANES = new Set([2]);

const TRACK_TOP = 22;
const TRACK_BOTTOM = 8;

function tempoBpm(microsecondsPerQuarter: number) {
  return Math.round((60_000_000 / microsecondsPerQuarter) * 100) / 100;
}

function formatBpm(value: number) {
  return Number.isInteger(value) ? value.toString() : value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

export function chartBpmLabel(chart: ChartData, fallbackBpm: number) {
  const values = Array.from(
    new Set(
      chart.tempoEvents
        .filter((event) => event.microsecondsPerQuarter >= 10_000)
        .map((event) => tempoBpm(event.microsecondsPerQuarter)),
    ),
  );
  if (!values.length) return formatBpm(fallbackBpm);
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  return minimum === maximum ? formatBpm(minimum) : `${formatBpm(minimum)}~${formatBpm(maximum)}`;
}

interface ColumnGeometry {
  index: number;
  x: number;
  startMeasure: number;
  endMeasure: number;
  startTick: number;
  endTick: number;
}

interface HoldFragment {
  column: ColumnGeometry;
  startTick: number;
  endTick: number;
}

export interface ChartTickRange {
  startTick: number;
  endTick: number;
}

interface ChartSvgProps {
  chart: ChartData;
  measuresPerColumn: number;
  pixelsPerTick: number;
  reverse: boolean;
  phrases: PhraseMarker[];
  measureAnnotations?: ChartMeasureAnnotation[];
  singleColumnRange?: ChartTickRange;
}

export interface ChartMeasureAnnotation {
  measureIndex: number;
  color: string;
  label: string;
  title?: string;
}

function findMeasureIndex(tick: number, barLines: number[]): number {
  let low = 0;
  let high = barLines.length - 1;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (barLines[middle] <= tick) {
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return Math.max(0, high);
}

function noteTooltip(note: ChartNote, instrument: Instrument, isSq2: boolean): string {
  const sampleHex = `0x${note.sampleCode.toString(16).padStart(4, "0").toUpperCase()}`;
  const sample = note.sampleName ? `${sampleHex} · ${note.sampleName}` : sampleHex;
  let lane = "OPEN";

  if (instrument === "drum") {
    const names = isSq2 ? SQ2_DRUM_NAMES : DRUM_NAMES;
    lane = names[note.lane ?? -1] ?? `LANE ${(note.lane ?? 0) + 1}`;
  } else if (!note.open && note.fretMask != null) {
    lane = GUITAR_NAMES.filter((_, index) => note.fretMask! & (1 << index)).join("+");
  }

  const wail = note.wail
    ? ` · WAIL ${note.wailDirection?.toUpperCase() ?? ""}`.trimEnd()
    : "";
  const hold = note.holdTicks != null ? ` · HOLD ${(note.holdTicks / 300).toFixed(3)}s` : "";
  return `${note.timeSeconds.toFixed(3)}s · ${lane}${wail}${hold} · sample ${sample}`;
}

function ChartSvgComponent({
  chart,
  measuresPerColumn,
  pixelsPerTick,
  reverse,
  phrases,
  measureAnnotations = [],
  singleColumnRange,
}: ChartSvgProps) {
  const isDrum = chart.instrument === "drum";
  const isSq2 = chart.format === "sq2";
  const bottomUp = isDrum ? !reverse : reverse;
  const laneCount = isDrum ? (isSq2 ? 6 : 9) : (isSq2 ? 3 : 5);
  const laneWidth = isDrum ? 21 : 13;
  const trackWidth = laneCount * laneWidth - 1;
  const annotationGutter = measureAnnotations.length > 0 ? 44 : 0;
  const columnStep = trackWidth + (isDrum ? 54 : 58) + annotationGutter;

  const columns = useMemo<ColumnGeometry[]>(() => {
    const barLines = chart.barLines.length > 0 ? chart.barLines : [0];
    if (singleColumnRange) {
      const startTick = Math.max(0, Math.min(chart.endTick, singleColumnRange.startTick));
      const endTick = Math.max(startTick, Math.min(chart.endTick, singleColumnRange.endTick));
      return [{
        index: 0,
        x: annotationGutter,
        startMeasure: findMeasureIndex(startTick, barLines),
        endMeasure: findMeasureIndex(endTick, barLines),
        startTick,
        endTick,
      }];
    }
    const measureCount = Math.max(1, barLines.length - 1);
    const columnCount = Math.ceil(measureCount / measuresPerColumn);

    return Array.from({ length: columnCount }, (_, index) => {
      const startMeasure = index * measuresPerColumn;
      const endMeasure = Math.min(startMeasure + measuresPerColumn, barLines.length - 1);
      const startTick = barLines[startMeasure];
      const endTick =
        endMeasure < barLines.length - 1 ? barLines[endMeasure] : chart.endTick;

      return {
        index,
        x: index * columnStep + annotationGutter,
        startMeasure,
        endMeasure,
        startTick,
        endTick,
      };
    });
  }, [annotationGutter, chart.barLines, chart.endTick, columnStep, measuresPerColumn, singleColumnRange]);

  const columnHeight = (column: ColumnGeometry) =>
    Math.max(1, (column.endTick - column.startTick) * pixelsPerTick);

  const trackHeight = useMemo(
    () =>
      Math.max(
        1,
        ...columns.map((column) => Math.ceil(columnHeight(column))),
      ),
    [columns, pixelsPerTick],
  );

  const svgWidth = Math.max(trackWidth + annotationGutter, columns.length * columnStep);
  const svgHeight = TRACK_TOP + trackHeight + TRACK_BOTTOM;

  const tickY = (column: ColumnGeometry, tick: number) => {
    const elapsed = (tick - column.startTick) * pixelsPerTick;
    return bottomUp ? TRACK_TOP + columnHeight(column) - elapsed : TRACK_TOP + elapsed;
  };

  const columnForTick = (tick: number) => {
    if (singleColumnRange) return columns[0];
    const measureIndex = findMeasureIndex(tick, chart.barLines);
    return columns[Math.min(columns.length - 1, Math.floor(measureIndex / measuresPerColumn))];
  };

  const noteRecordsByTick = useMemo(() => {
    const records = new Map<number, Set<number>>();
    for (const note of chart.notes) {
      const atTick = records.get(note.realTick) ?? new Set<number>();
      atTick.add(note.recordIndex);
      records.set(note.realTick, atTick);
    }
    return records;
  }, [chart.notes]);

  const hasOtherNoteNearTick = (note: ChartNote, tick: number) =>
    [tick - 1, tick, tick + 1].some((candidateTick) => {
      const records = noteRecordsByTick.get(candidateTick);
      if (!records) return false;
      return records.size > (records.has(note.recordIndex) ? 1 : 0);
    });

  const splitHoldAcrossColumns = (startTick: number, endTick: number): HoldFragment[] =>
    columns.flatMap((column) => {
      const fragmentStart = Math.max(startTick, column.startTick);
      const fragmentEnd = Math.min(endTick, column.endTick);
      if (fragmentEnd <= fragmentStart) return [];
      return [{ column, startTick: fragmentStart, endTick: fragmentEnd }];
    });

  const tempoMarkers = useMemo(() => {
    const markers: Array<{ realTick: number; bpm: number }> = [];
    for (const event of chart.tempoEvents) {
      if (event.microsecondsPerQuarter < 10_000 || event.realTick > chart.endTick) continue;
      const bpmValue = tempoBpm(event.microsecondsPerQuarter);
      const previous = markers.at(-1);
      if (previous?.realTick === event.realTick) {
        previous.bpm = bpmValue;
      } else if (previous?.bpm !== bpmValue) {
        markers.push({ realTick: event.realTick, bpm: bpmValue });
      }
    }
    return markers;
  }, [chart.endTick, chart.tempoEvents]);

  return (
    <svg
      className="chart-svg"
      data-chart-id={chart.id}
      data-note-count={chart.noteCount}
      data-lane-count={laneCount}
      data-direction={bottomUp ? "bottom-up" : "top-down"}
      data-single-column={singleColumnRange ? "true" : undefined}
      data-testid="chart-svg"
      width={svgWidth}
      height={svgHeight}
      viewBox={`0 0 ${svgWidth} ${svgHeight}`}
      role="img"
      aria-label={`${chart.format.toUpperCase()} ${chart.instrument} ${chart.difficulty} chart, ${chart.noteCount} notes`}
      shapeRendering="crispEdges"
    >
      <title>{`${chart.format.toUpperCase()} ${chart.instrument} ${chart.difficultyShort}`}</title>

      {columns.map((column) => (
        <g
          className="chart-column"
          data-column-index={column.index}
          data-start-tick={column.startTick}
          data-end-tick={column.endTick}
          key={`column-${column.index}`}
        >
          <rect
            x={column.x}
            y={TRACK_TOP}
            width={trackWidth}
            height={columnHeight(column)}
            fill="#050505"
          />

          {Array.from({ length: laneCount }, (_, lane) => {
            return (
              <line
                className="track-lane"
                key={`lane-${lane}`}
                data-lane={lane}
                x1={column.x + lane * laneWidth}
                x2={column.x + lane * laneWidth}
                y1={TRACK_TOP}
                y2={TRACK_TOP + columnHeight(column)}
                stroke="#242424"
                strokeWidth={1}
              />
            );
          })}

          {chart.beatLines
            .filter((tick) => tick >= column.startTick && tick < column.endTick)
            .map((tick) => (
              <line
                key={`beat-${column.index}-${tick}`}
                x1={column.x}
                x2={column.x + trackWidth}
                y1={tickY(column, tick)}
                y2={tickY(column, tick)}
                stroke="#ffffff"
                strokeOpacity={0.2}
                strokeWidth={1}
              />
            ))}

          {chart.barLines
            .map((tick, measureIndex) => ({ tick, measureIndex }))
            .filter(
              ({ tick, measureIndex }) =>
                measureIndex >= column.startMeasure &&
                measureIndex <= column.endMeasure &&
                tick >= column.startTick &&
                tick <= column.endTick,
            )
            .map(({ tick, measureIndex }) => {
              const y = tickY(column, tick);
              return (
                <g key={`bar-${measureIndex}`}>
                  <line
                    x1={column.x}
                    x2={column.x + trackWidth}
                    y1={y}
                    y2={y}
                    stroke="#ffffff"
                    strokeOpacity={0.55}
                    strokeWidth={1}
                  />
                  <text
                    x={
                      column.x +
                      trackWidth +
                      (isDrum ? 5 : 18)
                    }
                    y={bottomUp ? y - 4 : y + 12}
                    fill="#ffffff"
                    fillOpacity={0.82}
                    fontFamily="Consolas, monospace"
                    fontSize={13}
                  >
                    {measureIndex + 1}
                  </text>
                </g>
              );
            })}

        </g>
      ))}

      {measureAnnotations.map((annotation) => {
        const startTick = chart.barLines[annotation.measureIndex];
        const endTick = chart.barLines[annotation.measureIndex + 1] ?? chart.endTick;
        if (
          startTick == null ||
          endTick <= startTick ||
          (singleColumnRange && (endTick < singleColumnRange.startTick || startTick > singleColumnRange.endTick))
        ) return null;
        const column = columnForTick(startTick);
        const firstY = tickY(column, startTick);
        const secondY = tickY(column, endTick);
        const top = Math.min(firstY, secondY) + 2;
        const bottom = Math.max(firstY, secondY) - 2;
        const middle = (top + bottom) / 2;
        const x = column.x - 7;
        const brace = `M ${x} ${top} C ${x - 8} ${top} ${x - 8} ${top + 4} ${x - 8} ${top + 9} L ${x - 8} ${middle - 8} C ${x - 8} ${middle - 3} ${x - 14} ${middle - 2} ${x - 17} ${middle} C ${x - 14} ${middle + 2} ${x - 8} ${middle + 3} ${x - 8} ${middle + 8} L ${x - 8} ${bottom - 9} C ${x - 8} ${bottom - 4} ${x - 8} ${bottom} ${x} ${bottom}`;
        return (
          <g
            className="measure-annotation"
            data-measure-index={annotation.measureIndex}
            key={`measure-annotation-${annotation.measureIndex}`}
          >
            <title>{annotation.title ?? annotation.label}</title>
            <path d={brace} fill="none" stroke={annotation.color} strokeWidth={2.5} strokeLinecap="round" />
            <text
              x={column.x - 39}
              y={middle - 17}
              fill={annotation.color}
              fontFamily="Microsoft YaHei, sans-serif"
              fontSize={11}
              fontWeight={700}
            >
              {annotation.label.split("\n").map((line, lineIndex) => (
                <tspan key={`${annotation.measureIndex}-${lineIndex}`} x={column.x - 39} dy={lineIndex === 0 ? 0 : 11}>
                  {line}
                </tspan>
              ))}
            </text>
          </g>
        );
      })}

      {tempoMarkers.map((marker) => {
        if (singleColumnRange && (marker.realTick < singleColumnRange.startTick || marker.realTick > singleColumnRange.endTick)) return null;
        const column = columnForTick(marker.realTick);
        const y = tickY(column, marker.realTick);
        return (
          <text
            className="tempo-marker"
            data-real-tick={marker.realTick}
            data-bpm={marker.bpm}
            key={`tempo-${marker.realTick}-${marker.bpm}`}
            x={column.x + trackWidth + (isDrum ? 5 : 18)}
            y={bottomUp ? y - 18 : y + 26}
            fill="#7dff45"
            fontFamily="Consolas, monospace"
            fontSize={13}
          >
            {formatBpm(marker.bpm)}
          </text>
        );
      })}

      {phrases
        .filter((phrase) =>
          phrase.realTick <= chart.endTick &&
          (!singleColumnRange || (phrase.realTick >= singleColumnRange.startTick && phrase.realTick <= singleColumnRange.endTick)),
        )
        .map((phrase, index) => {
          const column = columnForTick(phrase.realTick);
          const y = tickY(column, phrase.realTick);
          return (
            <g
              key={`phrase-${index}-${phrase.realTick}`}
              className="phrase-marker"
              data-kind={phrase.kind}
              data-type-code={phrase.typeCode}
              data-real-tick={phrase.realTick}
            >
              <line
                x1={column.x}
                x2={column.x + trackWidth}
                y1={y}
                y2={y}
                stroke="#00ffff"
                strokeOpacity={0.75}
                strokeWidth={1}
              />
              <text
                x={column.x}
                y={bottomUp ? y - 4 : y + 14}
                fill="#00ffff"
                fillOpacity={0.75}
                fontFamily="Consolas, monospace"
                fontSize={13}
              >
                {phrase.label}
              </text>
            </g>
          );
        })}

      {chart.notes.filter((note) => {
        if (!singleColumnRange) return true;
        const holdEndTick = note.holdTicks != null ? note.realTick + note.holdTicks : note.realTick;
        return note.realTick <= singleColumnRange.endTick && holdEndTick >= singleColumnRange.startTick;
      }).map((note) => {
        const column = columnForTick(note.realTick);
        const y = tickY(column, note.realTick);
        const title = noteTooltip(note, chart.instrument, isSq2);
        const markerVisible = !singleColumnRange || note.realTick >= singleColumnRange.startTick;

        if (isDrum && markerVisible) {
          const lane = note.lane ?? 0;
          const laneX = column.x + lane * laneWidth;
          const fills = isSq2 ? SQ2_DRUM_FILLS : DRUM_FILLS;
          const strokes = isSq2 ? SQ2_DRUM_STROKES : DRUM_STROKES;
          const cymbalLanes = isSq2 ? SQ2_CYMBAL_DRUM_LANES : CYMBAL_DRUM_LANES;
          const pedalLanes = isSq2 ? SQ2_PEDAL_DRUM_LANES : PEDAL_DRUM_LANES;
          const fill = fills[lane] ?? "#ffffff";
          const stroke = strokes[lane] ?? "#666666";
          const isPedal = pedalLanes.has(lane);
          const isLeftFoot = !isSq2 && lane === 2;
          const cx = laneX + 10;

          return (
            <g
              key={`note-${note.recordIndex}-${note.realTick}`}
              className="chart-note"
              data-record-index={note.recordIndex}
              data-real-tick={note.realTick}
              data-lane={lane}
            >
              <title>{title}</title>
              {cymbalLanes.has(lane) && (
                <circle
                  className="drum-note-center"
                  cx={cx}
                  cy={y + 1.5}
                  r={4.5}
                  fill={stroke}
                  shapeRendering="geometricPrecision"
                />
              )}
              <rect
                className="drum-note-bar"
                x={laneX}
                y={y}
                width={20}
                height={3}
                fill={fill}
                stroke={stroke}
                strokeWidth={1}
              />
              {isPedal && (
                <g
                  className="drum-note-pedal"
                  transform={`translate(${cx},${y + 1.5}) scale(${isLeftFoot ? 1 : -1},1)`}
                  shapeRendering="geometricPrecision"
                >
                  <circle cx={2.2} cy={-5.2} r={1.45} fill={fill} stroke={stroke} strokeWidth={0.9} />
                  <circle cx={-0.3} cy={-5.3} r={1.15} fill={fill} stroke={stroke} strokeWidth={0.85} />
                  <circle cx={-2.4} cy={-4.6} r={1.0} fill={fill} stroke={stroke} strokeWidth={0.8} />
                  <path
                    d="M -2.7,-2.7 C 0.2,-3.3 3.4,-2.6 3.4,-0.3 C 3.4,1.6 1.6,2.2 1.7,3.9 C 1.8,5.6 0.6,6.4 -1.0,6.3 C -2.5,6.2 -3.3,5.0 -3.0,3.2 C -2.7,1.4 -3.6,-1.6 -2.7,-2.7 Z"
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={1.15}
                    strokeLinejoin="round"
                  />
                </g>
              )}
            </g>
          );
        }

        const mask = note.fretMask ?? 0;
        const holdEndTick = note.holdTicks != null ? note.realTick + note.holdTicks : null;
        const shortenHold =
          holdEndTick != null &&
          hasOtherNoteNearTick(note, holdEndTick);
        const renderedHoldEndTick =
          holdEndTick != null && shortenHold
            ? Math.max(note.realTick, holdEndTick - 15 / Math.max(0.001, pixelsPerTick))
            : holdEndTick;
        const holdFragments =
          renderedHoldEndTick != null
            ? splitHoldAcrossColumns(note.realTick, renderedHoldEndTick)
            : [];
        const markerY = y + 1.5;
        return (
          <g
            key={`note-${note.recordIndex}-${note.realTick}`}
            className="chart-note"
            data-record-index={note.recordIndex}
            data-real-tick={note.realTick}
          >
            <title>{title}</title>
            {markerVisible && note.wailDirection && (
              <path
                className={`wail-marker wail-marker--${note.wailDirection}`}
                data-direction={note.wailDirection}
                d={
                  note.wailDirection === "up"
                    ? `M ${column.x + trackWidth + 7} ${markerY - 7} L ${column.x + trackWidth + 13} ${markerY - 1} L ${column.x + trackWidth + 10} ${markerY - 1} L ${column.x + trackWidth + 10} ${markerY + 6} L ${column.x + trackWidth + 4} ${markerY + 6} L ${column.x + trackWidth + 4} ${markerY - 1} L ${column.x + trackWidth + 1} ${markerY - 1} Z`
                    : `M ${column.x + trackWidth + 7} ${markerY + 7} L ${column.x + trackWidth + 13} ${markerY + 1} L ${column.x + trackWidth + 10} ${markerY + 1} L ${column.x + trackWidth + 10} ${markerY - 6} L ${column.x + trackWidth + 4} ${markerY - 6} L ${column.x + trackWidth + 4} ${markerY + 1} L ${column.x + trackWidth + 1} ${markerY + 1} Z`
                }
                fill={note.wailDirection === "up" ? "#35df39" : "#80c9ff"}
                stroke={note.wailDirection === "up" ? "#03aa10" : "#0b6cba"}
                strokeWidth={1}
                strokeLinejoin="round"
              />
            )}
            {markerVisible && note.open ? (
              <rect
                className="open-note"
                x={column.x}
                y={y}
                width={trackWidth}
                height={3}
                fill="#ff72e7"
                stroke="#7c7c7c"
                strokeWidth={1}
              />
            ) : !note.open ? (
              GUITAR_FILLS.slice(0, laneCount).map((fill, lane) =>
                mask & (1 << lane)
                  ? note.holdTicks != null
                    ? holdFragments.map((fragment) => {
                        const fragmentStartY = tickY(fragment.column, fragment.startTick);
                        const fragmentEndY = tickY(fragment.column, fragment.endTick);
                        return (
                          <rect
                            key={`fret-${lane}-column-${fragment.column.index}`}
                            className="hold-note hold-note-fragment"
                            data-hold-column={fragment.column.index}
                            data-hold-start-tick={fragment.startTick}
                            data-hold-end-tick={fragment.endTick}
                            x={fragment.column.x + lane * laneWidth}
                            y={Math.min(fragmentStartY, fragmentEndY)}
                            width={12}
                            height={Math.max(3, Math.abs(fragmentEndY - fragmentStartY))}
                            fill={fill}
                            stroke={GUITAR_STROKES[lane]}
                            strokeWidth={1}
                          />
                        );
                      })
                    : (
                        <rect
                          key={`fret-${lane}`}
                          x={column.x + lane * laneWidth}
                          y={y}
                          width={12}
                          height={3}
                          fill={fill}
                          stroke={GUITAR_STROKES[lane]}
                          strokeWidth={1}
                        />
                      )
                  : null,
              )
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

export const ChartSvg = memo(ChartSvgComponent);
