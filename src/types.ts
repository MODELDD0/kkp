export type ChartFormat = "sq2" | "sq3";
export type Instrument = "guitar" | "bass" | "open" | "drum";
export type Difficulty = "basic" | "advanced" | "extreme" | "master";

export interface SongMetadata {
  musicId: string;
  title: string;
  artist: string;
  bpm: number;
  bpm2: number;
  hasLongNotes: boolean;
}

export interface TempoEvent {
  realTick: number;
  microsecondsPerQuarter: number;
}

export type PhraseKind = "intro" | "phrase" | "special" | "solo" | "outro";

export interface PhraseMarker {
  addressMilliseconds: number;
  realTick: number;
  timeSeconds: number;
  typeCode: number;
  kind: PhraseKind;
  label: string;
}

export interface ChartNote {
  realTick: number;
  timeSeconds: number;
  sampleCode: number;
  sampleName: string | null;
  recordIndex: number;
  musicalTick: number | null;
  holdTicks: number | null;
  holdMusicalTicks: number | null;
  lane: number | null;
  fretMask: number | null;
  open: boolean;
  wail: boolean;
  wailDirection: "up" | "down" | null;
}

export interface ChartData {
  id: string;
  format: ChartFormat;
  formatLabel: string;
  instrument: Instrument;
  difficulty: Difficulty;
  difficultyShort: string;
  officialLevel: string;
  sourceFile: string;
  chartIdHex: string;
  noteCount: number;
  endTick: number;
  barLines: number[];
  beatLines: number[];
  tempoEvents: TempoEvent[];
  notes: ChartNote[];
}

export interface ViewerData {
  schemaVersion: number;
  ticksPerSecond: number;
  pixelsPerSecond: number;
  measuresPerColumn: number;
  song: SongMetadata;
  phrases: PhraseMarker[];
  charts: ChartData[];
  availableCharts?: ChartSummary[];
}

export type SongStatus = "available" | "pending" | "placeholder" | "missing" | "error";

export interface ChartSummary {
  id: string;
  format: ChartFormat;
  instrument: Instrument;
  difficulty: Difficulty;
  difficultyShort: string;
  officialLevel: string;
  noteCount: number;
}

export type DifficultyMatrix = Record<
  ChartFormat,
  Record<Instrument, Record<Difficulty, string>>
>;

export interface CatalogSong {
  musicId: string;
  title: string;
  artist: string;
  bpm: number;
  status: SongStatus;
  formats: DifficultyMatrix;
  charts: ChartSummary[];
}

export interface CatalogData {
  schemaVersion: number;
  generatedAt: string;
  songs: CatalogSong[];
}
