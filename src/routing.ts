import type { ChartFormat, Difficulty, Instrument } from "./types.ts";
import { libraryReturnHref, type LibraryEdition } from "./libraryPreferences.ts";

export interface LibraryRoute {
  kind: "library";
  query: string;
}

export interface SongRoute {
  kind: "song";
  musicId: string;
  format: ChartFormat;
  instrument: Instrument;
  difficulty: Difficulty;
  query: string;
}

export type AppRoute = LibraryRoute | SongRoute;

const SONG_PATH_PATTERN = /^\/song\/(\d{4})\/(sq[23])\/(drum|guitar|bass|open)\/(basic|advanced|extreme|master)$/;

export function parseHashRoute(hash: string, fallbackSearch = ""): AppRoute {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const queryStart = raw.indexOf("?");
  const pathname = queryStart >= 0 ? raw.slice(0, queryStart) : raw;
  const hashQuery = queryStart >= 0 ? raw.slice(queryStart) : "";

  const normalizedPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const match = normalizedPath.match(SONG_PATH_PATTERN);
  if (match) {
    return {
      kind: "song",
      musicId: match[1],
      format: match[2] as ChartFormat,
      instrument: match[3] as Instrument,
      difficulty: match[4] as Difficulty,
      query: hashQuery,
    };
  }

  return {
    kind: "library",
    query: hashQuery || fallbackSearch,
  };
}

export function libraryHash(query: string): string {
  if (!query || query === "?") return "#/";
  return query.startsWith("?") ? `#/${query}` : `#/?${query}`;
}

export function chartHash(
  musicId: string,
  format: ChartFormat,
  instrument: Instrument,
  difficulty: Difficulty,
  edition: LibraryEdition,
): string {
  return `#/song/${musicId}/${format}/${instrument}/${difficulty}?edition=${edition}`;
}

export function libraryReturnHash(routeQuery: string, savedHref: string | null): string {
  const relative = libraryReturnHref(routeQuery, savedHref);
  return `#${relative}`;
}

export function assetUrl(relativePath: string): string {
  const clean = relativePath.replace(/^\/+/, "");
  return new URL(clean, document.baseURI).toString();
}
