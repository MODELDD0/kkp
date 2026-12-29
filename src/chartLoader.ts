import { decodeLibraryIndex, type LibraryCatalog, type LibraryIndex } from "./libraryIndex.ts";
import { assetUrl } from "./routing.ts";
import type {
  ChartData,
  ChartFormat,
  ChartNote,
  Difficulty,
  Instrument,
  PhraseKind,
  PhraseMarker,
  SongMetadata,
  TempoEvent,
  ViewerData,
} from "./types.ts";

export interface EncodedSharedFieldsV2 {
  et?: number;
  bl?: number[];
  bt?: number[];
  te?: number[];
}

export interface EncodedChartV2 {
  id: string;
  f: ChartFormat;
  fl: string;
  i: Instrument;
  d: Difficulty;
  ds: string;
  lv: string;
  sf: string;
  hx: string;
  nc: number;
  dt: number[];
  dr?: number[];
  v: number[];
  si: number[];
  h?: number[];
  et?: number;
  bl?: number[];
  bt?: number[];
  te?: number[];
}

export type EncodedPhraseV2 = [number, number, number, PhraseKind, string];

export interface CompactPackageV2 {
  v: 2;
  tps: number;
  pps: number;
  mpc: number;
  s: SongMetadata;
  p: EncodedPhraseV2[];
  sc: number[];
  sn: Array<string | null>;
  sf: EncodedSharedFieldsV2;
  c: EncodedChartV2[];
}

export interface CompactPackageV1 extends Omit<ViewerData, "charts"> {
  packageVersion: number;
  format: ChartFormat;
  sharedChartFields: Partial<ChartData>;
  charts: Array<Partial<ChartData> & Pick<ChartData, "id" | "format" | "instrument" | "difficulty">>;
}

export type AnyCompactPackage = CompactPackageV2 | CompactPackageV1;

function deltaDecode(values: number[]): number[] {
  if (!values.length) return [];
  const out = new Array<number>(values.length);
  let acc = 0;
  for (let i = 0; i < values.length; i += 1) {
    acc += values[i];
    out[i] = acc;
  }
  return out;
}

function decodeTempos(encoded: number[]): TempoEvent[] {
  const out: TempoEvent[] = [];
  let tick = 0;
  for (let i = 0; i < encoded.length; i += 2) {
    tick += encoded[i];
    out.push({ realTick: tick, microsecondsPerQuarter: encoded[i + 1] });
  }
  return out;
}

function isCompactPackageV2(raw: AnyCompactPackage): raw is CompactPackageV2 {
  return "v" in raw && raw.v === 2;
}

export function decodeCompactPackage(raw: AnyCompactPackage): ViewerData {
  if (isCompactPackageV2(raw)) {
    const tps = raw.tps;
    const sampleCodes = deltaDecode(raw.sc);
    const sampleNames = raw.sn;

    const sharedEndTick = raw.sf.et;
    const sharedBarLines = raw.sf.bl ? deltaDecode(raw.sf.bl) : undefined;
    const sharedBeatLines = raw.sf.bt ? deltaDecode(raw.sf.bt) : undefined;
    const sharedTempoEvents = raw.sf.te ? decodeTempos(raw.sf.te) : undefined;

    const phrases: PhraseMarker[] = raw.p.map(([addressMilliseconds, realTick, typeCode, kind, label]) => ({
      addressMilliseconds,
      realTick,
      timeSeconds: addressMilliseconds / 1000,
      typeCode,
      kind,
      label,
    }));

    const charts: ChartData[] = raw.c.map((ec) => {
      const isDrum = ec.i === "drum";
      const count = ec.dt.length;
      const holdsMap = new Map<number, number>();
      if (ec.h) {
        for (let i = 0; i < ec.h.length; i += 2) {
          holdsMap.set(ec.h[i], ec.h[i + 1]);
        }
      }

      const notes = new Array<ChartNote>(count);
      let tick = 0;
      let rec = 0;
      let si = 0;
      for (let i = 0; i < count; i += 1) {
        tick += ec.dt[i];
        rec = ec.dr ? rec + ec.dr[i] : i;
        si += ec.si[i];
        const v = ec.v[i];

        let lane: number | null = null;
        let fretMask: number | null = null;
        let open = false;
        let wail = false;
        let wailDirection: "up" | "down" | null = null;

        if (isDrum) {
          lane = v === -1 ? null : v;
        } else {
          fretMask = (v & 512) !== 0 ? null : v & 31;
          open = (v & 32) !== 0;
          if ((v & 64) !== 0) {
            wail = true;
            wailDirection = "up";
          } else if ((v & 128) !== 0) {
            wail = true;
            wailDirection = "down";
          } else if ((v & 256) !== 0) {
            wail = true;
          }
        }

        notes[i] = {
          realTick: tick,
          timeSeconds: tick / tps,
          sampleCode: sampleCodes[si],
          sampleName: sampleNames[si],
          recordIndex: rec,
          musicalTick: null,
          holdTicks: holdsMap.get(i) ?? null,
          holdMusicalTicks: null,
          lane,
          fretMask,
          open,
          wail,
          wailDirection,
        };
      }

      return {
        id: ec.id,
        format: ec.f,
        formatLabel: ec.fl,
        instrument: ec.i,
        difficulty: ec.d,
        difficultyShort: ec.ds,
        officialLevel: ec.lv,
        sourceFile: ec.sf,
        chartIdHex: ec.hx,
        noteCount: ec.nc,
        endTick: ec.et ?? sharedEndTick ?? 0,
        barLines: ec.bl ? deltaDecode(ec.bl) : (sharedBarLines ?? []),
        beatLines: ec.bt ? deltaDecode(ec.bt) : (sharedBeatLines ?? []),
        tempoEvents: ec.te ? decodeTempos(ec.te) : (sharedTempoEvents ?? []),
        notes,
      };
    });

    return {
      schemaVersion: 1,
      ticksPerSecond: raw.tps,
      pixelsPerSecond: raw.pps,
      measuresPerColumn: raw.mpc,
      song: raw.s,
      phrases,
      charts,
    };
  }

  return {
    schemaVersion: raw.schemaVersion,
    ticksPerSecond: raw.ticksPerSecond,
    pixelsPerSecond: raw.pixelsPerSecond,
    measuresPerColumn: raw.measuresPerColumn,
    song: raw.song,
    phrases: raw.phrases,
    charts: raw.charts.map((chart) => ({ ...raw.sharedChartFields, ...chart }) as ChartData),
  };
}

export async function parseMaybeGzipJson<T>(bytes: ArrayBuffer): Promise<T> {
  const view = new Uint8Array(bytes);
  if (view.length >= 2 && view[0] === 0x1f && view[1] === 0x8b) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("当前浏览器不支持 DecompressionStream，请升级到现代浏览器（Chrome / Edge / Firefox / Safari）。");
    }
    const stream = new Blob([view]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).json() as Promise<T>;
  }
  const text = new TextDecoder().decode(view);
  return JSON.parse(text) as T;
}

async function fetchStaticJson<T>(relativePath: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(assetUrl(relativePath), { signal });
  if (!response.ok) {
    throw new Error(`Failed to load ${relativePath} (HTTP ${response.status})`);
  }
  const bytes = await response.arrayBuffer();
  return parseMaybeGzipJson<T>(bytes);
}

export interface LoadedLibrary {
  catalog: LibraryCatalog;
  deltaAcMusicIds: ReadonlySet<string>;
}

let libraryPromise: Promise<LoadedLibrary> | null = null;

export function loadLibraryData(): Promise<LoadedLibrary> {
  libraryPromise ??= Promise.all([
    fetchStaticJson<LibraryIndex>("data/library-index.json.gz"),
    fetchStaticJson<string[]>("data/delta-ac-music-ids.json"),
  ])
    .then(([index, deltaIds]) => ({
      catalog: decodeLibraryIndex(index),
      deltaAcMusicIds: new Set(deltaIds),
    }))
    .catch((error: unknown) => {
      libraryPromise = null;
      throw error;
    });
  return libraryPromise;
}

const packageCache = new Map<string, Promise<ViewerData>>();

export function loadSongPackage(musicId: string, format: ChartFormat): Promise<ViewerData> {
  const key = `${musicId}/${format}`;
  const cached = packageCache.get(key);
  if (cached) return cached;

  const promise = fetchStaticJson<AnyCompactPackage>(`data/songs/${musicId}/${format}.json.gz`)
    .then((pkg) => decodeCompactPackage(pkg))
    .catch((error: unknown) => {
      packageCache.delete(key);
      throw error;
    });

  packageCache.set(key, promise);
  return promise;
}
