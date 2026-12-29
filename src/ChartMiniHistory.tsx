import { useState } from "react";
import {
  formatEraDelta,
  formatEraLevel,
  type EraHistory,
  type HistoryChart,
} from "./historyData.ts";
import type { Difficulty } from "./types.ts";

const DIFFICULTY_COLORS: Record<Difficulty, string> = {
  basic: "#7eb3db",
  advanced: "#d3ca74",
  extreme: "#db7c8e",
  master: "#cc82d4",
};

interface ChartMiniHistoryProps {
  eraData: EraHistory;
  chart: HistoryChart;
  onOpenFullDrawer: () => void;
}

export function ChartMiniHistory({ eraData, chart, onOpenFullDrawer }: ChartMiniHistoryProps) {
  const [expanded, setExpanded] = useState(false);

  const { era, versions, shortVersions } = eraData;
  const color = DIFFICULTY_COLORS[chart.difficulty];
  const width = 68;
  const height = 22;
  const minLv = Math.min(...chart.entries.map((e) => e.value));
  const maxLv = Math.max(...chart.entries.map((e) => e.value));
  const minSpan = era === "classic" ? 6 : 40;
  const span = Math.max(minSpan, maxLv - minLv);
  const count = versions.length;

  const xFor = (v: number) => 3 + (count <= 1 ? 0 : (v / (count - 1)) * (width - 6));
  const yFor = (lv: number) =>
    maxLv === minLv
      ? height / 2
      : 3 + ((maxLv - lv) / span) * (height - 6);

  const segments: Array<{ d: string; dashed: boolean }> = [];
  for (let i = 1; i < chart.entries.length; i += 1) {
    const prev = chart.entries[i - 1];
    const cur = chart.entries[i];
    const x1 = xFor(prev.versionId);
    const y1 = yFor(prev.value);
    const x2 = xFor(cur.versionId);
    const y2 = yFor(cur.value);
    segments.push(
      cur.versionId === prev.versionId + 1
        ? { d: `M ${x1} ${y1} H ${x2} V ${y2}`, dashed: false }
        : { d: `M ${x1} ${y1} L ${x2} ${y2}`, dashed: true },
    );
  }

  return (
    <div className="chart-mini-history">
      <button
        type="button"
        className={`mini-history-pill${expanded ? " is-open" : ""}`}
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        title="展开此谱面的历代难度轨迹"
      >
        <span className="mini-history-label">{era === "classic" ? "V SERIES" : "HISTORY"}</span>
        <span className="mini-history-summary">
          {shortVersions[chart.first.versionId]} {formatEraLevel(chart.first.value, era)}
          {" → "}
          {shortVersions[chart.last.versionId]} {formatEraLevel(chart.last.value, era)}
          {chart.entries.length >= 2 && chart.netDelta !== 0 && (
            <em className={chart.netDelta > 0 ? "delta-up" : "delta-down"}>
              {" "}({formatEraDelta(chart.netDelta, era)})
            </em>
          )}
        </span>
        <svg className="mini-sparkline" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          {segments.map((seg, idx) => (
            <path
              key={idx}
              d={seg.d}
              fill="none"
              stroke={color}
              strokeWidth={1.6}
              strokeDasharray={seg.dashed ? "2 2" : undefined}
            />
          ))}
          {chart.entries.map((entry, idx) => (
            <circle
              key={entry.versionId}
              cx={xFor(entry.versionId)}
              cy={yFor(entry.value)}
              r={idx === 0 || idx === chart.entries.length - 1 ? 2 : 1.2}
              fill={entry.rechart ? "#6be3ce" : color}
            />
          ))}
        </svg>
        <span className="mini-history-caret">{expanded ? "▲" : "▼"}</span>
      </button>

      {expanded && (
        <div className="mini-history-popover" role="region" aria-label="单谱历代难度明细">
          <div className="mini-popover-head">
            <strong>
              {era === "classic" ? "V 系列 (1–99)" : "XG ～ DELTA"} · {chart.entries.length} 代记录
              {chart.hasRechart && <i className="tag-rechart">含改谱</i>}
            </strong>
            <button
              type="button"
              className="mini-popover-full-btn"
              onClick={() => {
                setExpanded(false);
                onOpenFullDrawer();
              }}
            >
              全曲历代对比 →
            </button>
          </div>
          <div
            className="mini-popover-strip"
            style={{ gridTemplateColumns: `repeat(${versions.length}, minmax(44px, 1fr))` }}
          >
            {versions.map((verName, verIdx) => {
              const entry = chart.byVersion.get(verIdx);
              const prev = verIdx > 0 ? chart.byVersion.get(verIdx - 1) : undefined;
              const delta = entry && prev ? entry.value - prev.value : null;
              const changed = delta !== null && delta !== 0;
              return (
                <div
                  key={verName}
                  className={`mini-strip-cell${!entry ? " is-empty" : ""}${changed ? (delta > 0 ? " is-up" : " is-down") : ""}`}
                  title={verName}
                >
                  <span className="mini-strip-ver">{shortVersions[verIdx]}</span>
                  <b>{entry ? formatEraLevel(entry.value, era) : "—"}</b>
                  <small>
                    {changed ? (
                      <span className={delta > 0 ? "delta-up" : "delta-down"}>{formatEraDelta(delta, era)}</span>
                    ) : entry?.rechart ? (
                      <i className="tag-rechart">改</i>
                    ) : entry?.midRemoved ? (
                      <i className="tag-removed">删</i>
                    ) : (
                      "\u00a0"
                    )}
                  </small>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
