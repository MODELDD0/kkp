import { useEffect, useMemo, useState } from "react";
import {
  barPercentForEra,
  chartLookupKey,
  formatEraDelta,
  formatEraDeltaAbs,
  formatEraLevel,
  tierShortForEra,
  type EraHistory,
  type HistoryChart,
  type HistoryEra,
  type SongHistoryRecord,
  type XgSongStatus,
} from "./historyData.ts";
import type { LibrarySong } from "./libraryIndex.ts";
import type { LibraryEdition } from "./libraryPreferences.ts";
import { chartHash } from "./routing.ts";
import type { Difficulty, Instrument } from "./types.ts";

type DrawerViewMode = "table" | "chart";

const INSTRUMENT_LABELS: Record<Instrument, string> = {
  drum: "Drum",
  guitar: "Guitar",
  bass: "Bass",
  open: "Open",
};

const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  basic: "BSC",
  advanced: "ADV",
  extreme: "EXT",
  master: "MAS",
};

const DIFFICULTY_COLORS: Record<Difficulty, string> = {
  basic: "#7eb3db",
  advanced: "#d3ca74",
  extreme: "#db7c8e",
  master: "#cc82d4",
};

function TableViewIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.5" y="2" width="13" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <line x1="1.5" y1="5.8" x2="14.5" y2="5.8" stroke="currentColor" strokeWidth="1.4" />
      <line x1="5.8" y1="5.8" x2="5.8" y2="14" stroke="currentColor" strokeWidth="1.2" />
      <line x1="10.2" y1="5.8" x2="10.2" y2="14" stroke="currentColor" strokeWidth="1.2" />
      <line x1="1.5" y1="9.9" x2="14.5" y2="9.9" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function ChartViewIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2 2.2V13.5H14.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path
        d="M3.5 10.8H6.5V7.8H9.8V4.6H13.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="6.5" cy="7.8" r="1.2" fill="currentColor" />
      <circle cx="9.8" cy="4.6" r="1.2" fill="currentColor" />
      <circle cx="13.2" cy="4.6" r="1.2" fill="currentColor" />
    </svg>
  );
}

function statusLabel(status?: XgSongStatus): { text: string; className: string } | null {
  if (!status) return null;
  if (status === "active") return { text: "在收 (DELTA)", className: "is-active" };
  if (status === "mid-removed-delta") return { text: "DELTA 中途删除", className: "is-mid-removed" };
  return { text: "历代已删", className: "is-removed" };
}

interface StepChartProps {
  title: string;
  eraData: EraHistory;
  instrument: Instrument;
  focusedDifficulty: Difficulty;
  onSelectDifficulty: (diff: Difficulty) => void;
}

function InstrumentStepChart({
  title,
  eraData,
  instrument,
  focusedDifficulty,
  onSelectDifficulty,
}: StepChartProps) {
  const [hoveredVersion, setHoveredVersion] = useState<number | null>(null);
  const { era, versions, shortVersions } = eraData;

  useEffect(() => {
    setHoveredVersion(null);
  }, [era, title]);

  const charts = useMemo(
    () =>
      eraData.difficulties
        .map((difficulty) => ({
          difficulty,
          chart: eraData.chartMap.get(chartLookupKey(instrument, difficulty)) ?? null,
        }))
        .filter((item): item is { difficulty: Difficulty; chart: HistoryChart } => item.chart !== null),
    [eraData, instrument],
  );

  const { minLv, maxLv } = useMemo(() => {
    const scaleMax = era === "classic" ? 100 : 1000;
    const minPad = era === "classic" ? 5 : 40;
    const snap = era === "classic" ? 5 : 50;
    const minRange = era === "classic" ? 15 : 100;

    let min = scaleMax;
    let max = 0;
    for (const { chart } of charts) {
      for (const entry of chart.entries) {
        if (entry.value < min) min = entry.value;
        if (entry.value > max) max = entry.value;
      }
    }
    if (min > max) return { minLv: 0, maxLv: scaleMax };
    const pad = Math.max(minPad, Math.round((max - min) * 0.14));
    const lo = Math.max(0, Math.floor((min - pad) / snap) * snap);
    const hi = Math.min(scaleMax, Math.ceil((max + pad) / snap) * snap);
    return { minLv: lo, maxLv: Math.max(lo + minRange, hi) };
  }, [charts, era]);

  const width = 620;
  const height = 230;
  const padL = 42;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const count = versions.length;
  const xFor = (ver: number) => padL + (count <= 1 ? 0 : (ver / (count - 1)) * plotW);
  const yFor = (lv: number) => padT + ((maxLv - lv) / (maxLv - minLv)) * plotH;

  const yTicks = useMemo(() => {
    const span = maxLv - minLv;
    const step =
      era === "classic"
        ? span <= 30
          ? 5
          : span <= 60
            ? 10
            : 20
        : span <= 300
          ? 50
          : span <= 600
            ? 100
            : 200;
    const ticks: number[] = [];
    for (let v = minLv; v <= maxLv; v += step) ticks.push(v);
    if (ticks[ticks.length - 1] !== maxLv) ticks.push(maxLv);
    return ticks;
  }, [era, maxLv, minLv]);

  const activeVer = hoveredVersion ?? eraData.lastVersionId;

  return (
    <div className="history-step-panel">
      <div className="history-step-readout" aria-live="polite">
        <strong className="history-step-ver">{versions[activeVer]}</strong>
        <div className="history-step-values">
          {charts.map(({ difficulty, chart }) => {
            const cur = chart.byVersion.get(activeVer);
            const prev = activeVer > 0 ? chart.byVersion.get(activeVer - 1) : undefined;
            const delta = cur && prev ? cur.value - prev.value : null;
            return (
              <button
                key={difficulty}
                type="button"
                className={`history-step-pill${focusedDifficulty === difficulty ? " is-focused" : ""}`}
                style={{ borderColor: DIFFICULTY_COLORS[difficulty] }}
                onClick={() => onSelectDifficulty(difficulty)}
              >
                <span style={{ color: DIFFICULTY_COLORS[difficulty] }}>
                  {tierShortForEra(chart.tierIdx, activeVer, era)}
                </span>
                <b>{cur ? formatEraLevel(cur.value, era) : "—"}</b>
                {delta !== null && delta !== 0 && (
                  <em className={delta > 0 ? "delta-up" : "delta-down"}>{formatEraDelta(delta, era)}</em>
                )}
                {cur?.rechart && <i className="tag-rechart">改</i>}
                {cur?.midRemoved && <i className="tag-removed">删</i>}
                {cur?.conflict && <i className="tag-conflict">疑</i>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="history-svg-wrap">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="history-step-svg"
          role="img"
          aria-label={`${title} ${INSTRUMENT_LABELS[instrument]} 历代难度变化图`}
        >
          {yTicks.map((tick) => {
            const y = yFor(tick);
            return (
              <g key={tick}>
                <line x1={padL} x2={width - padR} y1={y} y2={y} stroke="#2a2a2a" strokeWidth={1} />
                <text x={padL - 7} y={y + 3.5} textAnchor="end" fill="#8d8d8d" fontSize={11} fontFamily="Consolas, monospace">
                  {formatEraLevel(tick, era)}
                </text>
              </g>
            );
          })}

          {shortVersions.map((shortVer, verIdx) => {
            const x = xFor(verIdx);
            const isHovered = verIdx === activeVer;
            return (
              <g key={shortVer}>
                <line
                  x1={x}
                  x2={x}
                  y1={padT}
                  y2={height - padB}
                  stroke={isHovered ? "#5d7a9e" : "#1f1f1f"}
                  strokeWidth={isHovered ? 1.5 : 1}
                  strokeDasharray={isHovered ? "3 2" : undefined}
                />
                <text
                  x={x}
                  y={height - 12}
                  textAnchor="middle"
                  fill={isHovered ? "#ffffff" : "#888888"}
                  fontSize={11}
                  fontWeight={isHovered ? 700 : 400}
                  fontFamily="Consolas, monospace"
                >
                  {shortVer}
                </text>
              </g>
            );
          })}

          {charts.map(({ difficulty, chart }) => {
            const color = DIFFICULTY_COLORS[difficulty];
            const isFocused = difficulty === focusedDifficulty;
            const segments: Array<{ d: string; dashed: boolean }> = [];
            for (let i = 1; i < chart.entries.length; i += 1) {
              const prev = chart.entries[i - 1];
              const cur = chart.entries[i];
              const x1 = xFor(prev.versionId);
              const y1 = yFor(prev.value);
              const x2 = xFor(cur.versionId);
              const y2 = yFor(cur.value);
              if (cur.versionId === prev.versionId + 1) {
                segments.push({ d: `M ${x1} ${y1} H ${x2} V ${y2}`, dashed: false });
              } else {
                segments.push({ d: `M ${x1} ${y1} L ${x2} ${y2}`, dashed: true });
              }
            }

            return (
              <g
                key={difficulty}
                opacity={isFocused ? 1 : 0.62}
                style={{ cursor: "pointer" }}
                onClick={() => onSelectDifficulty(difficulty)}
              >
                {segments.map((seg, idx) => (
                  <path
                    key={idx}
                    d={seg.d}
                    fill="none"
                    stroke={color}
                    strokeWidth={isFocused ? 2.6 : 1.7}
                    strokeDasharray={seg.dashed ? "4 4" : undefined}
                  />
                ))}
                {chart.entries.map((entry, idx) => {
                  const prev = idx > 0 ? chart.entries[idx - 1] : null;
                  const changed = prev !== null && prev.value !== entry.value;
                  const isEndpoint = idx === 0 || idx === chart.entries.length - 1;
                  const isActive = entry.versionId === activeVer;
                  const r = isActive ? 5 : entry.rechart ? 4.5 : changed || isEndpoint ? 3.5 : 2;
                  return (
                    <circle
                      key={entry.versionId}
                      cx={xFor(entry.versionId)}
                      cy={yFor(entry.value)}
                      r={r}
                      fill={entry.rechart ? "#6be3ce" : color}
                      stroke={isActive ? "#ffffff" : "#111111"}
                      strokeWidth={isActive ? 1.8 : 1}
                    />
                  );
                })}
              </g>
            );
          })}

          {versions.map((verName, verIdx) => {
            const x = xFor(verIdx);
            const colW = plotW / Math.max(1, count - 1);
            return (
              <rect
                key={verName}
                x={Math.max(padL, x - colW / 2)}
                y={padT}
                width={colW}
                height={plotH + padB}
                fill="transparent"
                onMouseEnter={() => setHoveredVersion(verIdx)}
                onClick={() => setHoveredVersion(verIdx)}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export interface SongHistoryDrawerProps {
  record: SongHistoryRecord;
  title: string;
  artist: string;
  librarySong: LibrarySong | null;
  edition: LibraryEdition;
  initialEra?: HistoryEra;
  initialInstrument?: Instrument;
  initialDifficulty?: Difficulty;
  onClose: () => void;
}

export function SongHistoryDrawer({
  record,
  title,
  artist,
  librarySong,
  edition,
  initialEra = "xg",
  initialInstrument = "drum",
  initialDifficulty = "master",
  onClose,
}: SongHistoryDrawerProps) {
  const defaultEra: HistoryEra =
    initialEra === "classic"
      ? record.classic
        ? "classic"
        : "xg"
      : record.xg
        ? "xg"
        : "classic";

  const [activeEra, setActiveEra] = useState<HistoryEra>(defaultEra);
  const [viewMode, setViewMode] = useState<DrawerViewMode>("table");
  const [collapseUnchanged, setCollapseUnchanged] = useState(true);
  const [selectedInstrument, setSelectedInstrument] = useState<Instrument>(initialInstrument);
  const [selectedDifficulty, setSelectedDifficulty] = useState<Difficulty>(initialDifficulty);

  useEffect(() => {
    setActiveEra(defaultEra);
    setSelectedInstrument(initialInstrument);
    setSelectedDifficulty(initialDifficulty);
  }, [defaultEra, initialDifficulty, initialInstrument, record.musicId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const eraData: EraHistory | null = activeEra === "xg" ? record.xg : record.classic;
  const hasBothEras = Boolean(record.xg && record.classic);

  const availableInstruments = useMemo(
    () =>
      eraData
        ? eraData.instruments.filter((inst) => eraData.charts.some((c) => c.instrument === inst))
        : [],
    [eraData],
  );

  const activeInstrument: Instrument = availableInstruments.includes(selectedInstrument)
    ? selectedInstrument
    : (availableInstruments[0] ?? "drum");

  const focusedChart = useMemo(() => {
    if (!eraData) return null;
    return (
      eraData.chartMap.get(chartLookupKey(activeInstrument, selectedDifficulty)) ??
      eraData.charts.find((c) => c.instrument === activeInstrument) ??
      eraData.charts[0] ??
      null
    );
  }, [activeInstrument, eraData, selectedDifficulty]);

  const localChartSet = useMemo(() => {
    const set = new Set<string>();
    if (!librarySong || !eraData) return set;
    for (const c of librarySong.charts) {
      if (c.format === eraData.format) {
        set.add(chartLookupKey(c.instrument, c.difficulty));
      }
    }
    return set;
  }, [eraData, librarySong]);

  if (!eraData) return null;

  const status = statusLabel(eraData.status);

  return (
    <div className="history-drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        className="history-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`${title} 历代难度变化`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="history-drawer-header">
          <div className="history-drawer-title-block">
            <div className="history-drawer-kicker">
              <span className={`era-scale-pill is-${eraData.era}`}>
                {eraData.era === "xg" ? "XG ～ DELTA · 0.00–9.99" : "V 系列 / SQ2 · 1–99 整数"}
              </span>
              {status && <span className={`history-status-pill ${status.className}`}>{status.text}</span>}
              <span className="history-span-pill">
                {eraData.versions[eraData.firstVersionId]} → {eraData.versions[eraData.lastVersionId]}
              </span>
            </div>
            <h2>{title}</h2>
            {artist && <p>{artist}</p>}
          </div>
          <button type="button" className="history-drawer-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </header>

        <div className="history-drawer-body">
          <div className="history-drawer-toolbar">
            <div className="history-toolbar-left">
              <div className="segmented icon-view-tabs" role="tablist" aria-label="视图切换">
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "table"}
                  aria-label="表格视图"
                  title="历代难度表"
                  className={`segment-button icon-tab-btn${viewMode === "table" ? " is-active" : ""}`}
                  onClick={() => setViewMode("table")}
                >
                  <TableViewIcon />
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "chart"}
                  aria-label="折线图视图"
                  title="难度变化折线图"
                  className={`segment-button icon-tab-btn${viewMode === "chart" ? " is-active" : ""}`}
                  onClick={() => setViewMode("chart")}
                >
                  <ChartViewIcon />
                </button>
              </div>

              {hasBothEras && (
                <div className="segmented" role="group" aria-label="难度体系切换">
                  <button
                    type="button"
                    className={`segment-button${activeEra === "xg" ? " is-active" : ""}`}
                    onClick={() => setActiveEra("xg")}
                  >
                    XG+ (0.00–9.99)
                  </button>
                  <button
                    type="button"
                    className={`segment-button${activeEra === "classic" ? " is-active" : ""}`}
                    onClick={() => setActiveEra("classic")}
                  >
                    V 系列 (1–99)
                  </button>
                </div>
              )}
            </div>

            {viewMode === "table" && (
              <label className="history-checkbox-toggle">
                <input
                  type="checkbox"
                  checked={collapseUnchanged}
                  onChange={(event) => setCollapseUnchanged(event.target.checked)}
                />
                <span>淡化持平值</span>
              </label>
            )}

            {viewMode === "chart" && (
              <div className="segmented" role="group" aria-label="乐器">
                {availableInstruments.map((inst) => (
                  <button
                    key={inst}
                    type="button"
                    className={`segment-button${activeInstrument === inst ? " is-active" : ""}`}
                    onClick={() => setSelectedInstrument(inst)}
                  >
                    {INSTRUMENT_LABELS[inst]}
                  </button>
                ))}
              </div>
            )}
          </div>

          {viewMode === "table" && (
            <div className="history-matrix-section">
              <div className="history-legend">
                <span><i className="legend-swatch is-up" /> 上调</span>
                <span><i className="legend-swatch is-down" /> 下调</span>
                {eraData.era === "xg" && (
                  <>
                    <span><i className="tag-rechart">改</i> 已知改谱</span>
                    <span><i className="tag-removed">删</i> 中途删除</span>
                    <span><i className="tag-conflict">疑</i> 存疑</span>
                  </>
                )}
              </div>

              <div className="history-matrix-scroll">
                <table className="history-matrix-table">
                  <thead>
                    <tr>
                      <th className="sticky-chart-col">谱面</th>
                      {eraData.shortVersions.map((shortVer, idx) => (
                        <th key={shortVer} title={eraData.versions[idx]}>{shortVer}</th>
                      ))}
                      <th className="net-col">首末</th>
                      <th className="action-col">谱面</th>
                    </tr>
                  </thead>
                  <tbody>
                    {eraData.instruments.map((inst) => {
                      const instCharts = eraData.difficulties
                        .map((diff) => eraData.chartMap.get(chartLookupKey(inst, diff)))
                        .filter((c): c is HistoryChart => Boolean(c));
                      if (!instCharts.length) return null;
                      return instCharts.map((chart, rowIdx) => {
                        const isFocused =
                          focusedChart?.instrument === chart.instrument &&
                          focusedChart?.difficulty === chart.difficulty;
                        const hasLocalChart = localChartSet.has(chartLookupKey(chart.instrument, chart.difficulty));
                        return (
                          <tr
                            key={`${chart.instrument}-${chart.difficulty}`}
                            className={`${rowIdx === 0 ? "is-group-start" : ""}${isFocused ? " is-selected-row" : ""}`}
                            onClick={() => {
                              setSelectedInstrument(chart.instrument);
                              setSelectedDifficulty(chart.difficulty);
                            }}
                          >
                            <td className="sticky-chart-col">
                              <span className="matrix-part-tag">{INSTRUMENT_LABELS[chart.instrument][0]}</span>
                              <span
                                className="matrix-diff-tag"
                                style={{ color: DIFFICULTY_COLORS[chart.difficulty] }}
                              >
                                {DIFFICULTY_LABELS[chart.difficulty]}
                              </span>
                            </td>

                            {eraData.versions.map((verName, verIdx) => {
                              const entry = chart.byVersion.get(verIdx);
                              if (!entry) {
                                return <td key={verIdx} className="matrix-cell is-empty" title={`${verName}: 无记录`}>—</td>;
                              }
                              const prev = verIdx > 0 ? chart.byVersion.get(verIdx - 1) : undefined;
                              const isDebut = verIdx === chart.first.versionId;
                              const isRevival = !isDebut && !prev;
                              const delta = prev ? entry.value - prev.value : null;
                              const changed = delta !== null && delta !== 0;
                              const unchanged = !isDebut && !isRevival && !changed && !entry.rechart && !entry.midRemoved && !entry.conflict;
                              const cellClass = [
                                "matrix-cell",
                                changed ? (delta > 0 ? "is-up" : "is-down") : "",
                                isDebut ? "is-debut" : "",
                                isRevival ? "is-revival" : "",
                                unchanged && collapseUnchanged ? "is-muted-dot" : "",
                              ].filter(Boolean).join(" ");

                              const tooltipParts = [
                                `${verName} · ${tierShortForEra(chart.tierIdx, verIdx, eraData.era)} ${formatEraLevel(entry.value, eraData.era)}`,
                              ];
                              if (changed) tooltipParts.push(`较上代 ${formatEraDelta(delta, eraData.era)}`);
                              if (isDebut) tooltipParts.push("首次记录");
                              if (isRevival) tooltipParts.push("复活收录");
                              if (entry.rechart) tooltipParts.push("涉及已知改谱");
                              if (entry.midRemoved) tooltipParts.push("当代中途删除");
                              if (entry.conflict) tooltipParts.push("数据源存在冲突（存疑）");

                              return (
                                <td key={verIdx} className={cellClass} title={tooltipParts.join(" · ")}>
                                  <span className="matrix-val">
                                    {unchanged && collapseUnchanged ? "·" : formatEraLevel(entry.value, eraData.era)}
                                  </span>
                                  {changed && (
                                    <small className={delta > 0 ? "delta-up" : "delta-down"}>
                                      {delta > 0 ? "▲" : "▼"}{formatEraDeltaAbs(delta, eraData.era)}
                                    </small>
                                  )}
                                  {(entry.rechart || entry.midRemoved || entry.conflict) && (
                                    <span className="matrix-flags">
                                      {entry.rechart && <i className="tag-rechart">改</i>}
                                      {entry.midRemoved && <i className="tag-removed">删</i>}
                                      {entry.conflict && <i className="tag-conflict">疑</i>}
                                    </span>
                                  )}
                                </td>
                              );
                            })}

                            <td className="net-col">
                              {chart.entries.length < 2 ? (
                                <span className="muted-dash">—</span>
                              ) : chart.netDelta === 0 ? (
                                <span className="muted-dash">{eraData.era === "classic" ? "0" : "0.00"}</span>
                              ) : (
                                <span className={chart.netDelta > 0 ? "delta-up" : "delta-down"}>
                                  {formatEraDelta(chart.netDelta, eraData.era)}
                                </span>
                              )}
                            </td>

                            <td className="action-col" onClick={(event) => event.stopPropagation()}>
                              {hasLocalChart ? (
                                <a
                                  className="drawer-chart-link"
                                  href={chartHash(record.musicId, eraData.format, chart.instrument, chart.difficulty, edition)}
                                  onClick={onClose}
                                >
                                  看谱
                                </a>
                              ) : (
                                <span className="muted-dash">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      });
                    })}
                  </tbody>
                </table>
              </div>

              {focusedChart && (
                <SingleChartBarBreakdown
                  eraData={eraData}
                  chart={focusedChart}
                  musicId={record.musicId}
                  hasLocalChart={localChartSet.has(chartLookupKey(focusedChart.instrument, focusedChart.difficulty))}
                  edition={edition}
                  onNavigate={onClose}
                />
              )}
            </div>
          )}

          {viewMode === "chart" && (
            <div className="history-chart-section">
              <InstrumentStepChart
                title={title}
                eraData={eraData}
                instrument={activeInstrument}
                focusedDifficulty={focusedChart?.difficulty ?? eraData.difficulties[eraData.difficulties.length - 1]}
                onSelectDifficulty={setSelectedDifficulty}
              />
              {focusedChart && (
                <SingleChartBarBreakdown
                  eraData={eraData}
                  chart={focusedChart}
                  musicId={record.musicId}
                  hasLocalChart={localChartSet.has(chartLookupKey(focusedChart.instrument, focusedChart.difficulty))}
                  edition={edition}
                  onNavigate={onClose}
                />
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

interface SingleChartBarBreakdownProps {
  eraData: EraHistory;
  chart: HistoryChart;
  musicId: string;
  hasLocalChart: boolean;
  edition: LibraryEdition;
  onNavigate: () => void;
}

function SingleChartBarBreakdown({
  eraData,
  chart,
  musicId,
  hasLocalChart,
  edition,
  onNavigate,
}: SingleChartBarBreakdownProps) {
  const { era, versions, shortVersions, format } = eraData;
  return (
    <section className="single-chart-breakdown" aria-label="单谱面历代条形详情">
      <div className="breakdown-header">
        <div className="breakdown-title">
          <span
            className="breakdown-badge"
            style={{
              background: DIFFICULTY_COLORS[chart.difficulty],
              color: "#111111",
            }}
          >
            {INSTRUMENT_LABELS[chart.instrument]} · {DIFFICULTY_LABELS[chart.difficulty]}
          </span>
          <span className="breakdown-summary">
            首次 {shortVersions[chart.first.versionId]} {formatEraLevel(chart.first.value, era)}
            {" · "}末次 {shortVersions[chart.last.versionId]} {formatEraLevel(chart.last.value, era)}
            {chart.entries.length >= 2 && (
              <>
                {" · "}净变化{" "}
                <b className={chart.netDelta > 0 ? "delta-up" : chart.netDelta < 0 ? "delta-down" : ""}>
                  {formatEraDelta(chart.netDelta, era)}
                </b>
              </>
            )}
          </span>
        </div>
        {hasLocalChart && (
          <a
            className="drawer-chart-link is-primary"
            href={chartHash(musicId, format, chart.instrument, chart.difficulty, edition)}
            onClick={onNavigate}
          >
            打开此谱面 →
          </a>
        )}
      </div>

      <div className="breakdown-bars">
        {versions.map((verName, verIdx) => {
          const entry = chart.byVersion.get(verIdx);
          const prev = verIdx > 0 ? chart.byVersion.get(verIdx - 1) : undefined;
          const delta = entry && prev ? entry.value - prev.value : null;
          const isLatest = verIdx === chart.last.versionId;
          return (
            <div key={verName} className={`breakdown-row${isLatest ? " is-latest" : ""}${!entry ? " is-absent" : ""}`}>
              <span className="breakdown-ver">
                {verName}
                {entry?.rechart && <i className="tag-rechart">改谱</i>}
                {entry?.midRemoved && <i className="tag-removed">中途删除</i>}
                {entry?.conflict && <i className="tag-conflict">存疑</i>}
              </span>
              <div className="breakdown-bar-track">
                {entry && (
                  <div
                    className="breakdown-bar-fill"
                    style={{
                      width: `${barPercentForEra(entry.value, era)}%`,
                      background: DIFFICULTY_COLORS[chart.difficulty],
                    }}
                  />
                )}
              </div>
              <b className="breakdown-lv">{entry ? formatEraLevel(entry.value, era) : "—"}</b>
              <span className="breakdown-delta">
                {delta === null ? (
                  <span className="muted-dash">—</span>
                ) : delta === 0 ? (
                  <span className="muted-dash">持平</span>
                ) : (
                  <span className={delta > 0 ? "delta-up" : "delta-down"}>{formatEraDelta(delta, era)}</span>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
