import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ChartSvg, type ChartMeasureAnnotation, type ChartTickRange } from "./ChartSvg";
import type { ChartData, Difficulty, Instrument, PhraseMarker } from "./types";

const SELECTION_COLOR = "#00FA9A";
const MAX_CANVAS_DIMENSION = 16_384;
const MAX_CANVAS_PIXELS = 64_000_000;
const EXPORT_PIXEL_RATIO = 2;
const DIFFICULTY_COLORS: Record<Difficulty, string> = {
  basic: "#73c2fb",
  advanced: "#eeee77",
  extreme: "#fb607f",
  master: "#f55dff",
};
const PART_CODES: Record<Instrument, string> = { drum: "D", guitar: "G", bass: "B", open: "O" };

interface ColumnGeometry {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  startTick: number;
  endTick: number;
}

interface CaptureGeometry {
  width: number;
  height: number;
  bottomUp: boolean;
  laneCount: number;
  columns: ColumnGeometry[];
}

export interface CaptureBoundary {
  tick: number;
  columnIndex: number;
}

interface CaptureResult {
  blob: Blob;
  url: string;
  filename: string;
}

interface DragState {
  kind: "pending" | "confirmed";
  index: number;
  columnIndex: number;
  pointerId: number;
}

export interface LongImageCaptureProps {
  platform: "mobile" | "desktop";
  chart: ChartData;
  title: string;
  measuresPerColumn: number;
  pixelsPerTick: number;
  reverse: boolean;
  phrases: PhraseMarker[];
  measureAnnotations?: ChartMeasureAnnotation[];
  nativeShare?: (blob: Blob, filename: string, title: string) => Promise<void>;
}

export function tickFromColumnY(column: ColumnGeometry, y: number, bottomUp: boolean): number {
  const ratio = Math.max(0, Math.min(1, (y - column.y) / Math.max(1, column.height)));
  const tick = bottomUp
    ? column.endTick - ratio * (column.endTick - column.startTick)
    : column.startTick + ratio * (column.endTick - column.startTick);
  return Math.round(Math.max(column.startTick, Math.min(column.endTick, tick)));
}

export function boundaryY(boundary: CaptureBoundary, geometry: CaptureGeometry): number {
  const column = geometry.columns[boundary.columnIndex] ?? geometry.columns[0];
  const duration = Math.max(1, column.endTick - column.startTick);
  const ratio = (boundary.tick - column.startTick) / duration;
  return geometry.bottomUp
    ? column.y + column.height * (1 - ratio)
    : column.y + column.height * ratio;
}

export function normalizeCaptureRange(
  firstTick: number,
  secondTick: number,
  chartEndTick: number,
  pixelsPerTick: number,
): ChartTickRange {
  let startTick = Math.max(0, Math.min(chartEndTick, Math.min(firstTick, secondTick)));
  let endTick = Math.max(0, Math.min(chartEndTick, Math.max(firstTick, secondTick)));
  if (startTick === endTick) {
    const minimumSpan = Math.max(1, Math.ceil(24 / Math.max(0.001, pixelsPerTick)));
    endTick = Math.min(chartEndTick, startTick + minimumSpan);
    if (endTick === startTick) startTick = Math.max(0, endTick - minimumSpan);
  }
  return { startTick, endTick };
}

function readGeometry(surface: HTMLDivElement): CaptureGeometry | null {
  const svg = surface.querySelector<SVGSVGElement>('.chart-svg:not([data-single-column="true"])');
  if (!svg) return null;
  const columns = Array.from(svg.querySelectorAll<SVGGElement>(".chart-column")).flatMap((group) => {
    const background = group.querySelector<SVGRectElement>("rect");
    if (!background) return [];
    return [{
      index: Number(group.dataset.columnIndex),
      x: Number(background.getAttribute("x")),
      y: Number(background.getAttribute("y")),
      width: Number(background.getAttribute("width")),
      height: Number(background.getAttribute("height")),
      startTick: Number(group.dataset.startTick),
      endTick: Number(group.dataset.endTick),
    }];
  });
  if (!columns.length) return null;
  return {
    width: Number(svg.getAttribute("width")),
    height: Number(svg.getAttribute("height")),
    bottomUp: svg.dataset.direction === "bottom-up",
    laneCount: Number(svg.dataset.laneCount) || 1,
    columns,
  };
}

function pointInSvg(event: ReactPointerEvent<SVGSVGElement> | ReactMouseEvent<SVGSVGElement>, geometry: CaptureGeometry) {
  const bounds = event.currentTarget.getBoundingClientRect();
  return {
    x: (event.clientX - bounds.left) * geometry.width / Math.max(1, bounds.width),
    y: (event.clientY - bounds.top) * geometry.height / Math.max(1, bounds.height),
  };
}

function boundaryAtPoint(x: number, y: number, geometry: CaptureGeometry): CaptureBoundary | null {
  const column = geometry.columns.find((item) => x >= item.x && x <= item.x + item.width && y >= item.y && y <= item.y + item.height);
  return column ? { tick: tickFromColumnY(column, y, geometry.bottomUp), columnIndex: column.index } : null;
}

function safeFilename(value: string) {
  return value.replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, " ").trim() || "chart";
}

function wrapCanvasText(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const lines: string[] = [];
  let line = "";
  for (const character of Array.from(text)) {
    const candidate = line + character;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line.trimEnd());
      line = character.trimStart();
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line.trimEnd());
  return lines.length ? lines : [""];
}

async function svgToImage(svg: SVGSVGElement): Promise<{ source: CanvasImageSource; close: () => void }> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml;charset=utf-8" });
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      return { source: bitmap, close: () => bitmap.close() };
    } catch {
      // Older Android WebViews cannot decode SVG blobs through createImageBitmap.
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("SVG image decoding failed"));
    });
    return { source: image, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function createCaptureBlob(source: HTMLDivElement, title: string, difficulty: string, difficultyColor: string) {
  const svg = source.querySelector<SVGSVGElement>('.chart-svg[data-single-column="true"]');
  const column = svg?.querySelector<SVGGElement>(".chart-column");
  const track = column?.querySelector<SVGRectElement>("rect");
  if (!svg || !track) throw new Error("Export chart was not rendered");

  const svgWidth = Math.ceil(Number(svg.getAttribute("width")));
  const svgHeight = Math.ceil(Number(svg.getAttribute("height")));
  const trackWidth = Number(track.getAttribute("width"));
  const measuringCanvas = document.createElement("canvas");
  const measuringContext = measuringCanvas.getContext("2d");
  if (!measuringContext) throw new Error("Canvas is unavailable");
  measuringContext.font = "700 18px Verdana, Arial, sans-serif";
  const naturalTitleWidth = Math.ceil(measuringContext.measureText(title).width);
  const titleWidth = Math.min(600, Math.max(40, trackWidth * 1.5, naturalTitleWidth));
  const titleLines = wrapCanvasText(measuringContext, title, titleWidth);
  const headerHeight = 18 + titleLines.length * 23 + 24 + 16;
  const logicalWidth = Math.ceil(Math.max(svgWidth, titleWidth + 24));
  const logicalHeight = Math.ceil(headerHeight + svgHeight);
  const canvasWidth = logicalWidth * EXPORT_PIXEL_RATIO;
  const canvasHeight = logicalHeight * EXPORT_PIXEL_RATIO;
  if (
    canvasWidth > MAX_CANVAS_DIMENSION ||
    canvasHeight > MAX_CANVAS_DIMENSION ||
    canvasWidth * canvasHeight > MAX_CANVAS_PIXELS
  ) throw new RangeError("CAPTURE_TOO_LONG");

  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable");
  context.scale(EXPORT_PIXEL_RATIO, EXPORT_PIXEL_RATIO);
  context.fillStyle = "#111111";
  context.fillRect(0, 0, logicalWidth, logicalHeight);

  const svgOffsetX = Math.floor((logicalWidth - svgWidth) / 2);
  const titleCenter = logicalWidth / 2;
  context.textAlign = "center";
  context.textBaseline = "top";
  context.fillStyle = "#ffffff";
  context.font = "700 18px Verdana, Arial, sans-serif";
  let textY = 15;
  for (const line of titleLines) {
    context.fillText(line, titleCenter, textY, titleWidth);
    textY += 23;
  }
  context.fillStyle = difficultyColor;
  context.font = "700 15px Consolas, monospace";
  context.fillText(difficulty, titleCenter, textY + 4, titleWidth);

  const image = await svgToImage(svg);
  context.drawImage(image.source, svgOffsetX, headerHeight, svgWidth, svgHeight);
  image.close();
  return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png"));
}

export function LongImageCapture({
  platform,
  chart,
  title,
  measuresPerColumn,
  pixelsPerTick,
  reverse,
  phrases,
  measureAnnotations = [],
  nativeShare,
}: LongImageCaptureProps) {
  const captureTitle = title || document.querySelector<HTMLElement>(".song-heading h1")?.textContent?.trim() || "Chart";
  const [active, setActive] = useState(false);
  const [geometry, setGeometry] = useState<CaptureGeometry | null>(null);
  const [confirmed, setConfirmed] = useState<CaptureBoundary[]>([]);
  const [pending, setPending] = useState<CaptureBoundary | null>(null);
  const [generationRange, setGenerationRange] = useState<ChartTickRange | null>(null);
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<CaptureResult | null>(null);
  const [notice, setNotice] = useState("");
  const surfaceRef = useRef<HTMLDivElement>(null);
  const exportRef = useRef<HTMLDivElement>(null);
  const dragging = useRef<DragState | null>(null);
  const suppressClick = useRef(false);
  const generationVersion = useRef(0);
  const generationKey = useRef("");

  const revokeResult = useCallback(() => {
    setResult((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
  }, []);

  const clearCapture = useCallback(() => {
    generationVersion.current += 1;
    generationKey.current = "";
    dragging.current = null;
    setActive(false);
    setConfirmed([]);
    setPending(null);
    setGenerationRange(null);
    setGenerating(false);
    revokeResult();
  }, [revokeResult]);

  useEffect(() => clearCapture, [clearCapture]);
  useEffect(() => {
    clearCapture();
    setNotice("");
  }, [chart.id, clearCapture]);

  useLayoutEffect(() => {
    if (!surfaceRef.current) return;
    const update = () => surfaceRef.current && setGeometry(readGeometry(surfaceRef.current));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(surfaceRef.current);
    return () => observer.disconnect();
  }, [chart.id, measureAnnotations.length, measuresPerColumn, pixelsPerTick, reverse]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 3000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useLayoutEffect(() => {
    if (!generationRange || !generating || !exportRef.current) return;
    const key = `${chart.id}:${generationRange.startTick}:${generationRange.endTick}:${pixelsPerTick}:${reverse}`;
    if (generationKey.current === key) return;
    generationKey.current = key;
    const version = ++generationVersion.current;
    const frame = requestAnimationFrame(() => {
      const difficulty = `${chart.difficultyShort}-${PART_CODES[chart.instrument]}`;
      createCaptureBlob(exportRef.current!, captureTitle, difficulty, DIFFICULTY_COLORS[chart.difficulty])
        .then((blob) => {
          if (generationVersion.current !== version) return;
          setResult({
            blob,
            url: URL.createObjectURL(blob),
            filename: `${safeFilename(captureTitle)}-${difficulty}.png`,
          });
          setGenerating(false);
        })
        .catch((error: unknown) => {
          if (generationVersion.current !== version) return;
          const tooLong = error instanceof RangeError && error.message === "CAPTURE_TOO_LONG";
          clearCapture();
          setNotice(tooLong ? "长度过长" : "生成失败");
        });
    });
    return () => cancelAnimationFrame(frame);
  }, [captureTitle, chart.difficulty, chart.difficultyShort, chart.id, chart.instrument, clearCapture, generating, generationRange, pixelsPerTick, reverse]);

  const selectAtPoint = (event: React.MouseEvent<SVGSVGElement>) => {
    if (!geometry || generating || suppressClick.current) return;
    const point = pointInSvg(event, geometry);
    const boundary = boundaryAtPoint(point.x, point.y, geometry);
    if (boundary) setPending(boundary);
  };

  const updateDraggedBoundary = (event: ReactPointerEvent<SVGSVGElement>) => {
    const drag = dragging.current;
    if (!drag || drag.pointerId !== event.pointerId || !geometry) return;
    const column = geometry.columns[drag.columnIndex];
    if (!column) return;
    const point = pointInSvg(event, geometry);
    const next = { tick: tickFromColumnY(column, point.y, geometry.bottomUp), columnIndex: drag.columnIndex };
    if (drag.kind === "pending") setPending(next);
    else setConfirmed((current) => current.map((boundary, index) => index === drag.index ? next : boundary));
  };

  const startDrag = (event: ReactPointerEvent<SVGLineElement>, kind: DragState["kind"], index: number, columnIndex: number) => {
    event.stopPropagation();
    suppressClick.current = true;
    dragging.current = { kind, index, columnIndex, pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const finishDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (dragging.current?.pointerId !== event.pointerId) return;
    dragging.current = null;
    window.setTimeout(() => { suppressClick.current = false; }, 0);
  };

  const confirmPending = () => {
    if (!pending || generating) return;
    if (!confirmed.length) {
      setConfirmed([pending]);
      setPending(null);
      return;
    }
    const range = normalizeCaptureRange(confirmed[0].tick, pending.tick, chart.endTick, pixelsPerTick);
    setConfirmed([confirmed[0], pending]);
    setPending(null);
    setGenerationRange(range);
    setGenerating(true);
  };

  const saveResult = async () => {
    if (!result) return;
    const picker = (window as typeof window & {
      showSaveFilePicker?: (options: unknown) => Promise<{ createWritable: () => Promise<{ write: (value: Blob) => Promise<void>; close: () => Promise<void> }> }>;
    }).showSaveFilePicker;
    try {
      if (picker) {
        const handle = await picker({ suggestedName: result.filename, types: [{ description: "PNG image", accept: { "image/png": [".png"] } }] });
        const writable = await handle.createWritable();
        await writable.write(result.blob);
        await writable.close();
      } else {
        const anchor = document.createElement("a");
        anchor.href = result.url;
        anchor.download = result.filename;
        anchor.click();
      }
      clearCapture();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setNotice("保存失败");
    }
  };

  const shareResult = async () => {
    if (!result) return;
    const file = new File([result.blob], result.filename, { type: "image/png" });
    try {
      if (nativeShare) {
        await nativeShare(result.blob, result.filename, captureTitle);
      } else if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({ files: [file], title: captureTitle });
      } else {
        const anchor = document.createElement("a");
        anchor.href = result.url;
        anchor.download = result.filename;
        anchor.click();
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setNotice("分享失败");
    } finally {
      clearCapture();
    }
  };

  const renderBoundary = (boundary: CaptureBoundary, kind: "pending" | "confirmed", index: number) => {
    if (!geometry) return null;
    const column = geometry.columns[boundary.columnIndex];
    if (!column) return null;
    const y = boundaryY(boundary, geometry);
    const laneWidth = (column.width + 1) / geometry.laneCount;
    const diameter = Math.min(42, Math.max(28, laneWidth * 2.4));
    const checkX = column.x + column.width + 4 + diameter / 2;
    return <g key={`${kind}-${index}`} className={`capture-boundary capture-boundary--${kind}`}>
      <line x1={column.x} x2={column.x + column.width} y1={y} y2={y} stroke={SELECTION_COLOR} strokeWidth={6} />
      <line
        className="capture-boundary-hit"
        x1={column.x}
        x2={column.x + column.width}
        y1={y}
        y2={y}
        stroke="transparent"
        strokeWidth={22}
        onPointerDown={(event) => startDrag(event, kind, index, boundary.columnIndex)}
      />
      {kind === "pending" && <g
        className="capture-confirm"
        data-selection-action="confirm"
        role="button"
        aria-label="确认边界位置"
        tabIndex={0}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => { event.stopPropagation(); confirmPending(); }}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); confirmPending(); } }}
      >
        <circle cx={checkX} cy={y} r={diameter / 2} fill="#111111" stroke={SELECTION_COLOR} strokeWidth={2} />
        <text x={checkX} y={y + 6} textAnchor="middle" fill={SELECTION_COLOR} fontSize={18} fontWeight={700}>✓</text>
      </g>}
    </g>;
  };

  return <>
    <button
      className={`long-image-mode-button${active ? " is-active" : ""}`}
      type="button"
      aria-label={active ? "退出生成长图" : "生成长图"}
      title={active ? "退出生成长图" : "生成长图"}
      onClick={() => active ? clearCapture() : setActive(true)}
    >{active ? <span className="long-image-close" aria-hidden="true">×</span> : <span className="camera-icon" aria-hidden="true"><span /></span>}</button>
    {active && <div className="long-image-hint" role="status">{generating ? "正在生成..." : "选择起始/终止位置"}</div>}
    {notice && <div className="long-image-notice" role="alert">{notice}</div>}
    <div className={`long-image-surface${active ? " is-selecting" : ""}`} ref={surfaceRef}>
      <ChartSvg
        chart={chart}
        measuresPerColumn={measuresPerColumn}
        pixelsPerTick={pixelsPerTick}
        reverse={reverse}
        phrases={phrases}
        measureAnnotations={measureAnnotations}
      />
      {active && geometry && <svg
        className="long-image-selection-layer"
        width={geometry.width}
        height={geometry.height}
        viewBox={`0 0 ${geometry.width} ${geometry.height}`}
        aria-label="长图边界选择"
        onClick={selectAtPoint}
        onPointerMove={updateDraggedBoundary}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        {confirmed.map((boundary, index) => renderBoundary(boundary, "confirmed", index))}
        {pending && renderBoundary(pending, "pending", 0)}
      </svg>}
    </div>
    {generationRange && <div className="long-image-export-source" ref={exportRef} aria-hidden="true">
      <ChartSvg
        chart={chart}
        measuresPerColumn={measuresPerColumn}
        pixelsPerTick={pixelsPerTick}
        reverse={reverse}
        phrases={phrases}
        measureAnnotations={measureAnnotations}
        singleColumnRange={generationRange}
      />
    </div>}
    {result && <div className="long-image-result-backdrop" role="presentation">
      <section className="long-image-result" role="dialog" aria-modal="true" aria-label="长图生成结果">
        <img src={result.url} alt={`${captureTitle} 谱面长图预览`} />
        <div className="long-image-result-actions">
          <button type="button" onClick={platform === "mobile" ? shareResult : saveResult}>{platform === "mobile" ? "分享" : "保存"}</button>
          <button type="button" onClick={clearCapture}>关闭</button>
        </div>
      </section>
    </div>}
  </>;
}
