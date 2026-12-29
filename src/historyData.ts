import { parseMaybeGzipJson } from "./chartLoader.ts";
import { assetUrl } from "./routing.ts";
import type { ChartFormat, Difficulty, Instrument } from "./types.ts";

export type HistoryEra = "xg" | "classic";

export const XG_INSTRUMENTS: readonly Instrument[] = ["drum", "guitar", "bass"];
export const CLASSIC_INSTRUMENTS: readonly Instrument[] = ["drum", "guitar", "bass", "open"];
export const XG_DIFFICULTIES: readonly Difficulty[] = ["basic", "advanced", "extreme", "master"];
export const CLASSIC_DIFFICULTIES: readonly Difficulty[] = ["basic", "advanced", "extreme"];

const PART_INDEX_TO_INSTRUMENT: readonly Instrument[] = ["drum", "guitar", "bass", "open"];
const TIER_INDEX_TO_DIFFICULTY: readonly Difficulty[] = ["basic", "advanced", "extreme", "master"];

type RawChartEntry = [number, number] | [number, number, number];
type RawChart = [number, number, RawChartEntry[]];
type RawXgBlock = [0 | 1 | 2, number[], RawChart[]];
type RawClassicBlock = [RawChart[]];
type RawSongTuple = [string, RawXgBlock | null, RawClassicBlock | null];

export interface RawHistoryPayloadV2 {
  v: 2;
  xgVersions: string[];
  xgShortVersions: string[];
  classicVersions: string[];
  classicShortVersions: string[];
  songs: RawSongTuple[];
}

export interface HistoryChartEntry {
  versionId: number;
  /** For XG era: level * 100 (0..999). For Classic era: integer level (1..99). */
  value: number;
  conflict: boolean;
  midRemoved: boolean;
  rechart: boolean;
}

export interface HistoryChart {
  era: HistoryEra;
  format: ChartFormat;
  instrument: Instrument;
  difficulty: Difficulty;
  partIdx: number;
  tierIdx: number;
  entries: HistoryChartEntry[];
  byVersion: ReadonlyMap<number, HistoryChartEntry>;
  first: HistoryChartEntry;
  last: HistoryChartEntry;
  netDelta: number;
  hasRechart: boolean;
}

export type XgSongStatus = "active" | "mid-removed-delta" | "removed";

export interface EraHistory {
  era: HistoryEra;
  format: ChartFormat;
  versions: readonly string[];
  shortVersions: readonly string[];
  instruments: readonly Instrument[];
  difficulties: readonly Difficulty[];
  status?: XgSongStatus;
  midRemovals: number[];
  charts: HistoryChart[];
  chartMap: ReadonlyMap<string, HistoryChart>;
  firstVersionId: number;
  lastVersionId: number;
}

export interface SongHistoryRecord {
  musicId: string;
  xg: EraHistory | null;
  classic: EraHistory | null;
}

export interface HistoryDatabase {
  xgVersions: string[];
  xgShortVersions: string[];
  classicVersions: string[];
  classicShortVersions: string[];
  byMusicId: ReadonlyMap<string, SongHistoryRecord>;
}

export function chartLookupKey(instrument: Instrument, difficulty: Difficulty): string {
  return `${instrument}:${difficulty}`;
}

export function formatEraLevel(value: number, era: HistoryEra): string {
  return era === "classic" ? String(Math.round(value)) : (value / 100).toFixed(2);
}

export function formatEraDelta(delta: number, era: HistoryEra): string {
  if (delta === 0) return era === "classic" ? "0" : "0.00";
  const sign = delta > 0 ? "+" : "";
  return era === "classic" ? `${sign}${Math.round(delta)}` : `${sign}${(delta / 100).toFixed(2)}`;
}

export function formatEraDeltaAbs(delta: number, era: HistoryEra): string {
  const abs = Math.abs(delta);
  return era === "classic" ? String(Math.round(abs)) : (abs / 100).toFixed(2);
}

export function barPercentForEra(value: number, era: HistoryEra): number {
  return era === "classic" ? Math.min(100, value) : Math.min(100, value / 10);
}

export function tierShortForEra(tierIdx: number, versionId: number, era: HistoryEra): string {
  if (era === "xg" && versionId < 3) {
    return ["NOV", "REG", "EXP", "MAS"][tierIdx] ?? "MAS";
  }
  return ["BSC", "ADV", "EXT", "MAS"][tierIdx] ?? "MAS";
}

function decodeEraBlock(
  era: HistoryEra,
  rawCharts: RawChart[],
  versions: readonly string[],
  shortVersions: readonly string[],
  status?: XgSongStatus,
  midRemovals: number[] = [],
): EraHistory | null {
  if (!rawCharts.length) return null;
  const format: ChartFormat = era === "xg" ? "sq3" : "sq2";
  const chartMap = new Map<string, HistoryChart>();
  let firstVersionId = versions.length - 1;
  let lastVersionId = 0;

  const charts: HistoryChart[] = rawCharts.map(([partIdx, tierIdx, rawEntries]) => {
    const instrument = PART_INDEX_TO_INSTRUMENT[partIdx];
    const difficulty = TIER_INDEX_TO_DIFFICULTY[tierIdx];
    const byVersion = new Map<number, HistoryChartEntry>();
    let hasRechart = false;

    const entries: HistoryChartEntry[] = rawEntries.map((tuple) => {
      const versionId = tuple[0];
      const value = tuple[1];
      const flags = tuple[2] ?? 0;
      const rechart = (flags & 4) !== 0;
      if (rechart) hasRechart = true;
      const entry: HistoryChartEntry = {
        versionId,
        value,
        conflict: (flags & 1) !== 0,
        midRemoved: (flags & 2) !== 0,
        rechart,
      };
      byVersion.set(versionId, entry);
      return entry;
    });

    const first = entries[0];
    const last = entries[entries.length - 1];
    if (first.versionId < firstVersionId) firstVersionId = first.versionId;
    if (last.versionId > lastVersionId) lastVersionId = last.versionId;

    const chart: HistoryChart = {
      era,
      format,
      instrument,
      difficulty,
      partIdx,
      tierIdx,
      entries,
      byVersion,
      first,
      last,
      netDelta: last.value - first.value,
      hasRechart,
    };
    chartMap.set(chartLookupKey(instrument, difficulty), chart);
    return chart;
  });

  return {
    era,
    format,
    versions,
    shortVersions,
    instruments: era === "xg" ? XG_INSTRUMENTS : CLASSIC_INSTRUMENTS,
    difficulties: era === "xg" ? XG_DIFFICULTIES : CLASSIC_DIFFICULTIES,
    status,
    midRemovals,
    charts,
    chartMap,
    firstVersionId,
    lastVersionId,
  };
}

export function decodeHistoryPayload(raw: RawHistoryPayloadV2): HistoryDatabase {
  const byMusicId = new Map<string, SongHistoryRecord>();

  for (const [musicId, rawXg, rawClassic] of raw.songs) {
    let xg: EraHistory | null = null;
    if (rawXg) {
      const [statusCode, midRemovals, rawCharts] = rawXg;
      const status: XgSongStatus =
        statusCode === 0 ? "active" : statusCode === 1 ? "mid-removed-delta" : "removed";
      xg = decodeEraBlock("xg", rawCharts, raw.xgVersions, raw.xgShortVersions, status, midRemovals);
    }

    let classic: EraHistory | null = null;
    if (rawClassic) {
      const [rawCharts] = rawClassic;
      classic = decodeEraBlock("classic", rawCharts, raw.classicVersions, raw.classicShortVersions);
    }

    if (xg || classic) {
      byMusicId.set(musicId, { musicId, xg, classic });
    }
  }

  return {
    xgVersions: raw.xgVersions,
    xgShortVersions: raw.xgShortVersions,
    classicVersions: raw.classicVersions,
    classicShortVersions: raw.classicShortVersions,
    byMusicId,
  };
}

let historyPromise: Promise<HistoryDatabase> | null = null;

export function loadHistoryData(): Promise<HistoryDatabase> {
  historyPromise ??= fetch(assetUrl("data/history-index.json.gz"))
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`Failed to load history-index.json.gz (HTTP ${response.status})`);
      }
      const bytes = await response.arrayBuffer();
      const raw = await parseMaybeGzipJson<RawHistoryPayloadV2>(bytes);
      return decodeHistoryPayload(raw);
    })
    .catch((error: unknown) => {
      historyPromise = null;
      throw error;
    });
  return historyPromise;
}
