import type { CatalogData, CatalogSong, ChartFormat, Difficulty, DifficultyMatrix, Instrument } from "./types.ts";

const FORMATS: ChartFormat[] = ["sq2", "sq3"];
const PARTS: Instrument[] = ["drum", "guitar", "bass", "open"];
const LEVELS: Difficulty[] = ["basic", "advanced", "extreme", "master"];
const slots = FORMATS.flatMap((format) => PARTS.flatMap((instrument) => LEVELS.map((difficulty) => ({ format, instrument, difficulty }))));
type Cell = [number, string];
export type LibraryIndex = [string, string, string, CatalogSong["status"], Cell[], Cell[], number?][];
export type LibrarySong = Pick<CatalogSong, "musicId" | "title" | "artist" | "status" | "formats"> & {
  firstVer: number;
  charts: Pick<CatalogSong["charts"][number], "format" | "instrument" | "difficulty" | "officialLevel">[];
};
export interface LibraryCatalog { songs: LibrarySong[] }

// Preserve displayed levels separately from chart availability (including missing charts).
export function encodeLibraryIndex(catalog: CatalogData, versions?: ReadonlyMap<string, number>): LibraryIndex {
  return catalog.songs.map((song) => [song.musicId, song.title, song.artist, song.status,
    slots.flatMap(({ format, instrument, difficulty }, index): Cell[] => {
      const value = song.formats?.[format]?.[instrument]?.[difficulty];
      return value ? [[index, value]] : [];
    }),
    song.charts.map((chart) => [slots.findIndex((slot) => slot.format === chart.format && slot.instrument === chart.instrument && slot.difficulty === chart.difficulty), chart.officialLevel]),
    versions?.get(song.musicId) ?? -1,
  ]);
}

export function decodeLibraryIndex(index: LibraryIndex): LibraryCatalog {
  return { songs: index.map(([musicId, title, artist, status, levels, charts, firstVer]) => {
    const formats = Object.fromEntries(FORMATS.map((format) => [format,
      Object.fromEntries(PARTS.map((part) => [part, Object.fromEntries(LEVELS.map((level) => [level, ""]))])),
    ])) as DifficultyMatrix;
    for (const [index, value] of levels) {
      const slot = slots[index];
      formats[slot.format][slot.instrument][slot.difficulty] = value;
    }
    return {
      musicId,
      title,
      artist,
      status,
      firstVer: typeof firstVer === "number" ? firstVer : -1,
      formats,
      charts: charts.map(([index, officialLevel]) => ({ ...slots[index], officialLevel })),
    };
  }) };
}
