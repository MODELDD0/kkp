import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChartMiniHistory } from "./ChartMiniHistory";
import { chartBpmLabel, type ChartMeasureAnnotation } from "./ChartSvg";
import { LongImageCapture } from "./LongImageCapture";
import { analyzeRandomInvalidMeasures, randomizeChart, type RandomMode } from "./randomizeChart";
import { trimDrumTail } from "./trimDrumTail";
import { mirrorDrumChart, type DrumMirrorMode } from "./drumMirror";
import { chartLookupKey, type SongHistoryRecord } from "./historyData";
import type { LibraryEdition } from "./libraryPreferences";
import { chartHash, libraryReturnHash } from "./routing";
import type {
  ChartFormat,
  ChartSummary,
  Difficulty,
  Instrument,
  ViewerData,
} from "./types";

const FORMAT_LABELS: Record<ChartFormat, string> = { sq2: "SQ2", sq3: "SQ3" };
const INSTRUMENT_LABELS: Record<Instrument, string> = {
  guitar: "Guitar",
  bass: "Bass",
  open: "Open",
  drum: "Drum",
};
const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  basic: "Basic",
  advanced: "Advanced",
  extreme: "Extreme",
  master: "Master",
};
const FORMAT_ORDER: ChartFormat[] = ["sq3", "sq2"];
const INSTRUMENT_ORDER: Instrument[] = ["guitar", "bass", "open", "drum"];
const DIFFICULTY_ORDER: Difficulty[] = ["basic", "advanced", "extreme", "master"];
const SPEED_OPTIONS = [0.5, 0.75, 1, 1.5, 2, 2.5, 3] as const;
const MEASURES_PER_COLUMN_OPTIONS = [1, 2, 3, 4, 6, 8, 12, 16] as const;

function usePinchZoom<T extends HTMLElement>(
  viewport: RefObject<HTMLDivElement | null>,
  content: RefObject<T | null>,
  resetKey: unknown,
) {
  const zoom = useRef(1);
  const gesture = useRef<{ startDistance: number; startZoom: number; contentX: number; contentY: number } | null>(null);

  useEffect(() => {
    const node = viewport.current;
    const stage = content.current;
    if (!node || !stage) return;
    zoom.current = 1;
    gesture.current = null;
    const target = stage.querySelector<HTMLElement>(".long-image-surface") ?? stage;
    target.style.setProperty("zoom", "1");
    const distance = (touches: TouchList) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    const center = (touches: TouchList) => ({ x: (touches[0].clientX + touches[1].clientX) / 2, y: (touches[0].clientY + touches[1].clientY) / 2 });
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      const point = center(event.touches);
      gesture.current = { startDistance: Math.max(1, distance(event.touches)), startZoom: zoom.current, contentX: (node.scrollLeft + point.x - rect.left) / zoom.current, contentY: (node.scrollTop + point.y - rect.top) / zoom.current };
    };
    const move = (event: TouchEvent) => {
      const current = gesture.current;
      if (!current || event.touches.length !== 2) return;
      event.preventDefault();
      const nextZoom = Math.min(4, Math.max(0.5, current.startZoom * distance(event.touches) / current.startDistance));
      const rect = node.getBoundingClientRect();
      const point = center(event.touches);
      target.style.setProperty("zoom", String(nextZoom));
      node.scrollLeft = current.contentX * nextZoom - (point.x - rect.left);
      node.scrollTop = current.contentY * nextZoom - (point.y - rect.top);
      zoom.current = nextZoom;
    };
    const end = (event: TouchEvent) => { if (event.touches.length < 2) gesture.current = null; };
    node.addEventListener("touchstart", start, { passive: false });
    node.addEventListener("touchmove", move, { passive: false });
    node.addEventListener("touchend", end);
    node.addEventListener("touchcancel", end);
    return () => {
      node.removeEventListener("touchstart", start);
      node.removeEventListener("touchmove", move);
      node.removeEventListener("touchend", end);
      node.removeEventListener("touchcancel", end);
    };
  }, [content, resetKey, viewport]);
}

function speedLabel(value: number) {
  return `${Number.isInteger(value) ? value.toFixed(1) : value}x`;
}

interface Option<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
}

function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: SegmentedControlProps<T>) {
  return (
    <div className="control-group">
      <span className="control-label">{label}</span>
      <div className="segmented" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            className={`segment-button segment-${option.value}${value === option.value ? " is-active" : ""}`}
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

interface ChartViewerProps {
  viewerData: ViewerData;
  availableCharts: ChartSummary[];
  routeQuery: string;
  historyRecord?: SongHistoryRecord | null;
  onOpenFullHistory?: () => void;
}

export function ChartViewer({
  viewerData,
  availableCharts,
  routeQuery,
  historyRecord,
  onOpenFullHistory,
}: ChartViewerProps) {
  const chart = viewerData.charts[0];
  const [reverse, setReverse] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [measuresPerColumn, setMeasuresPerColumn] = useState<number>(viewerData.measuresPerColumn);
  const [randomMode, setRandomMode] = useState<RandomMode>("off");
  const [randomSeed, setRandomSeed] = useState(1);
  const [drumMirrorMode, setDrumMirrorMode] = useState<DrumMirrorMode>("off");
  const [chromeCollapsed, setChromeCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [libraryHref, setLibraryHref] = useState("#/");
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  usePinchZoom(viewportRef, stageRef, chart.id);
  const bottomUp = chart.instrument === "drum" ? !reverse : reverse;
  const canRandomize = chart.format === "sq3" && (chart.instrument === "guitar" || chart.instrument === "bass");
  const canMirrorDrum = chart.format === "sq3" && chart.instrument === "drum";
  const displayedChart = useMemo(
    () => canRandomize
      ? randomizeChart(chart, randomMode, randomSeed)
      : mirrorDrumChart(trimDrumTail(chart), canMirrorDrum ? drumMirrorMode : "off"),
    [canMirrorDrum, canRandomize, chart, drumMirrorMode, randomMode, randomSeed],
  );
  const invalidMeasures = useMemo(
    () => canRandomize && randomMode === "random" ? analyzeRandomInvalidMeasures(chart) : [],
    [canRandomize, chart, randomMode],
  );
  const measureAnnotations: ChartMeasureAnnotation[] = invalidMeasures.map((item) => ({
    measureIndex: item.measureIndex,
    color: item.kind === "forced-original" ? "#ff2424" : "#ffd928",
    label: "ran\n无效",
    title: item.kind === "forced-original"
      ? `第 ${item.measureIndex + 1} 小节：没有可用 RANDOM 排列，保留原谱。`
      : `第 ${item.measureIndex + 1} 小节：仅存在循环或镜像关系的排列。`,
  }));

  useEffect(() => {
    const media = window.matchMedia("(max-width: 720px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    let saved: string | null = null;
    try { saved = sessionStorage.getItem("sq-chart-library-return"); } catch { /* Storage is optional. */ }
    setLibraryHref(libraryReturnHash(routeQuery, saved));
    const activeEraHistory = useMemo(() => {
    if (!historyRecord) return null;
    return chart.format === "sq2" ? historyRecord.classic : historyRecord.xg;
  }, [chart.format, historyRecord]);

  const currentHistoryChart = useMemo(() => {
    if (!activeEraHistory) return null;
    return activeEraHistory.chartMap.get(chartLookupKey(chart.instrument, chart.difficulty)) ?? null;
  }, [activeEraHistory, chart.difficulty, chart.instrument]);

  return () => media.removeEventListener("change", update);
  }, [routeQuery]);

  useEffect(() => {
    setMeasuresPerColumn(viewerData.measuresPerColumn);
  }, [viewerData.measuresPerColumn, viewerData.song.musicId]);

  useEffect(() => {
    setReverse(false);
    setSpeed(1);
    setRandomMode("off");
    setRandomSeed(1);
    setDrumMirrorMode("off");
  }, [chart.id]);

  const formatOptions = useMemo<Option<ChartFormat>[]>(
    () =>
      FORMAT_ORDER.filter((format) => availableCharts.some((item) => item.format === format)).map(
        (value) => ({ value, label: FORMAT_LABELS[value] }),
      ),
    [availableCharts],
  );
  const instrumentOptions = useMemo<Option<Instrument>[]>(
    () =>
      INSTRUMENT_ORDER.filter((instrument) =>
        availableCharts.some((item) => item.format === chart.format && item.instrument === instrument),
      ).map((value) => ({ value, label: INSTRUMENT_LABELS[value] })),
    [availableCharts, chart.format],
  );
  const difficultyOptions = useMemo<Option<Difficulty>[]>(
    () =>
      DIFFICULTY_ORDER.filter((difficulty) =>
        availableCharts.some(
          (item) =>
            item.format === chart.format &&
            item.instrument === chart.instrument &&
            item.difficulty === difficulty,
        ),
      ).map((value) => ({ value, label: DIFFICULTY_LABELS[value] })),
    [availableCharts, chart.format, chart.instrument],
  );

  function navigate(preference: Partial<ChartSummary>) {
    const matches = availableCharts.filter((candidate) =>
      Object.entries(preference).every(([key, value]) => candidate[key as keyof ChartSummary] === value),
    );
    const target =
      matches.find(
        (candidate) =>
          candidate.format === (preference.format ?? chart.format) &&
          candidate.instrument === (preference.instrument ?? chart.instrument) &&
          candidate.difficulty === (preference.difficulty ?? chart.difficulty),
      ) ?? matches[0];
    if (!target) return;
    const rawEdition = new URLSearchParams(libraryHref.split("?")[1] ?? "").get("edition");
    const edition: LibraryEdition = rawEdition === "delta-ac" ? "delta-ac" : "omni";
    window.location.hash = chartHash(
      viewerData.song.musicId,
      target.format,
      target.instrument,
      target.difficulty,
      edition,
    );
  }

  function rerollSeed() {
    const random = new Uint32Array(1);
    crypto.getRandomValues(random);
    setRandomSeed(random[0]);
  }

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.scrollLeft = 0;
    viewport.scrollTop = bottomUp ? viewport.scrollHeight : 0;
  }, [bottomUp, chart.id, measuresPerColumn, speed]);

  const activeEraHistory = useMemo(() => {
    if (!historyRecord) return null;
    return chart.format === "sq2" ? historyRecord.classic : historyRecord.xg;
  }, [chart.format, historyRecord]);

  const currentHistoryChart = useMemo(() => {
    if (!activeEraHistory) return null;
    return activeEraHistory.chartMap.get(chartLookupKey(chart.instrument, chart.difficulty)) ?? null;
  }, [activeEraHistory, chart.difficulty, chart.instrument]);

  return (
    <main className={`app-shell${chromeCollapsed ? " is-chrome-collapsed" : ""}`}>
      <header className="toolbar">
        <div className="song-heading-row">
          <a
            className="back-button"
            href={libraryHref}
            aria-label="返回曲库"
            title="返回曲库"
          >
            ←
          </a>
          <div className="song-heading">
            {historyRecord && onOpenFullHistory ? (
              <button type="button" className="viewer-title-history-btn" onClick={onOpenFullHistory}>
                <h1>{viewerData.song.title}</h1>
              </button>
            ) : (
              <h1>{viewerData.song.title}</h1>
            )}
            <p>{viewerData.song.artist}</p>
          </div>
        </div>

        <div className="viewer-controls">
          <SegmentedControl
            label="Format"
            value={chart.format}
            options={formatOptions}
            onChange={(format) => navigate({ format })}
          />
          <SegmentedControl
            label="Part"
            value={chart.instrument}
            options={instrumentOptions}
            onChange={(instrument) => navigate({ format: chart.format, instrument })}
          />
          <SegmentedControl
            label="Level"
            value={chart.difficulty}
            options={difficultyOptions}
            onChange={(difficulty) =>
              navigate({ format: chart.format, instrument: chart.instrument, difficulty })
            }
          />
          <label className="select-control speed-control">
            <span>Speed</span>
            <select
              aria-label="Speed"
              value={speed}
              onChange={(event) => setSpeed(Number(event.target.value))}
            >
              {SPEED_OPTIONS.map((value) => (
                <option key={value} value={value}>{speedLabel(value)}</option>
              ))}
            </select>
          </label>
          <label className="select-control measures-control">
            <span>Measures</span>
            <select
              aria-label="Measures per column"
              value={measuresPerColumn}
              onChange={(event) => setMeasuresPerColumn(Number(event.target.value))}
            >
              {MEASURES_PER_COLUMN_OPTIONS.map((value) => (
                <option key={value} value={value}>{`${value} / col`}</option>
              ))}
            </select>
          </label>
          {canRandomize && (
            <div className="random-controls">
              <label className="select-control random-mode-control">
                <span>Random</span>
                <select aria-label="Random mode" value={randomMode} onChange={(event) => setRandomMode(event.target.value as RandomMode)}>
                  <option value="off">OFF</option>
                  <option value="random">RANDOM</option>
                  <option value="s-random">S-RANDOM</option>
                  <option value="random+">RANDOM+</option>
                  <option value="s-random+">S-RANDOM+</option>
                </select>
              </label>
              <button className="reroll-button" type="button" onClick={rerollSeed}>Re-roll</button>
              {randomMode === "random" && invalidMeasures.length > 0 && (
                <span className="random-invalid-summary" title="RANDOM 无效小节数">
                  <b>{invalidMeasures.filter((item) => item.kind === "forced-original").length}</b>
                  <b>{invalidMeasures.filter((item) => item.kind === "relation-only").length}</b>
                </span>
              )}
            </div>
          )}
          {canMirrorDrum && (
            <div className="random-controls">
              <label className="select-control random-mode-control">
                <span>Drum</span>
                <select aria-label="Drum mirror mode" value={drumMirrorMode} onChange={(event) => setDrumMirrorMode(event.target.value as DrumMirrorMode)}>
                  <option value="off">OFF</option>
                  <option value="mirror-a">MIRROR A</option>
                  <option value="mirror-b">MIRROR B</option>
                </select>
              </label>
            </div>
          )}
          <div className="control-group reverse-group">
            <span className="control-label">Direction</span>
            <label className="reverse-toggle">
              <input
                type="checkbox"
                checked={reverse}
                onChange={(event) => setReverse(event.target.checked)}
              />
              <span>Reverse</span>
            </label>
          </div>
        </div>
      </header>

      <section className="chart-info" aria-label="Chart information">
        <div className="chart-identity">
          <strong>
            {chart.format.toUpperCase()} · {INSTRUMENT_LABELS[chart.instrument]} · {chart.difficultyShort}
          </strong>
          <span>
            {chart.sourceFile} · {chart.chartIdHex}
          </span>
        </div>
        {activeEraHistory && currentHistoryChart && onOpenFullHistory && (
          <ChartMiniHistory
            eraData={activeEraHistory}
            chart={currentHistoryChart}
            onOpenFullDrawer={onOpenFullHistory}
          />
        )}
        <dl className="chart-stats">
          <div><dt>TYPE</dt><dd>{chart.formatLabel}</dd></div>
          <div><dt>LEVEL</dt><dd className="level-value" data-difficulty={chart.difficulty}>{chart.officialLevel || "-"}</dd></div>
          <div><dt>COMBO</dt><dd>{chart.noteCount}</dd></div>
          <div><dt>BPM</dt><dd>{chartBpmLabel(chart, viewerData.song.bpm)}</dd></div>
        </dl>
      </section>

      <button
        className="mobile-chrome-toggle"
        type="button"
        aria-label={chromeCollapsed ? "展开谱面信息" : "收起谱面信息"}
        title={chromeCollapsed ? "展开谱面信息" : "收起谱面信息"}
        aria-expanded={!chromeCollapsed}
        onClick={() => setChromeCollapsed((value) => !value)}
      />

      <div className="chart-viewport" ref={viewportRef} tabIndex={0}>
        <div className="chart-stage" ref={stageRef}>
          <LongImageCapture
            platform={isMobile ? "mobile" : "desktop"}
            title={viewerData.song.title}
            chart={displayedChart}
            measuresPerColumn={measuresPerColumn}
            pixelsPerTick={(viewerData.pixelsPerSecond / viewerData.ticksPerSecond) * speed}
            reverse={reverse}
            phrases={viewerData.phrases}
            measureAnnotations={measureAnnotations}
          />
        </div>
      </div>
    </main>
  );
}
