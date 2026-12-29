import type { ChartFormat, Difficulty, Instrument } from "./types";

export type LibraryEdition = "delta-ac" | "omni";
export type SearchMode = "title" | "level" | "artist" | "version";
export interface SearchCondition {
  mode: SearchMode;
  query: string;
  minimum: string;
  maximum: string;
}
export interface LibraryPreferences {
  edition: LibraryEdition;
  searches: SearchCondition[];
  format: ChartFormat;
  selectedParts: Instrument[];
  selectedDifficulties: Difficulty[];
  sortInstrument: Instrument;
  sortDifficulty: Difficulty;
  direction: "asc" | "desc";
}
export const EMPTY_SEARCH: SearchCondition = { mode: "title", query: "", minimum: "", maximum: "" };
const PARAMETER_KEYS = ["edition", "q", "format", "parts", "part", "levels", "level", "sortPart", "difficulty", "direction", "search1Mode", "search1", "search1Min", "search1Max", "search2Mode", "search2", "search2Min", "search2Max"];
const text = (value: unknown) => typeof value === "string" ? value : "";
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

function searchCondition(value: unknown): SearchCondition {
  const entry = record(value);
  const mode: SearchMode =
    entry.mode === "artist" || entry.mode === "level" || entry.mode === "version"
      ? entry.mode
      : "title";
  return { mode, query: text(entry.query), minimum: text(entry.minimum), maximum: text(entry.maximum) };
}

export function readLibraryPreferences(query: string, saved: unknown): LibraryPreferences {
  const params = new URLSearchParams(query);
  const hasUrlState = PARAMETER_KEYS.some((key) => params.has(key));
  const stored = record(saved);
  // Explicit links are self-contained; legacy links represented the full OMNI library.
  let source: Record<string, unknown> = stored;
  if (hasUrlState) {
    const searches = [searchCondition({ mode: params.get("search1Mode"), query: params.get("search1") ?? params.get("q"), minimum: params.get("search1Min"), maximum: params.get("search1Max") })];
    if (["title", "artist", "level", "version"].includes(params.get("search2Mode") ?? "")) {
      searches.push(searchCondition({ mode: params.get("search2Mode"), query: params.get("search2"), minimum: params.get("search2Min"), maximum: params.get("search2Max") }));
    }
    const selection = (key: string, legacy: string) => {
      const value = params.get(key) ?? params.get(legacy);
      return value === null || value === "all" ? undefined : value.split(",");
    };
    source = { edition: params.get("edition") ?? "omni", searches, format: params.get("format"), selectedParts: selection("parts", "part"), selectedDifficulties: selection("levels", "level"), sortInstrument: params.get("sortPart"), sortDifficulty: params.get("difficulty"), direction: params.get("direction") };
  }
  const format = source.format === "sq2" ? "sq2" : "sq3";
  const parts: Instrument[] = format === "sq2" ? ["drum", "guitar", "bass", "open"] : ["drum", "guitar", "bass"];
  const levels: Difficulty[] = format === "sq2" ? ["basic", "advanced", "extreme"] : ["basic", "advanced", "extreme", "master"];
  function selected<T extends string>(value: unknown, allowed: T[]): T[] {
    return Array.isArray(value) ? allowed.filter((item) => value.includes(item)) : allowed;
  }
  return {
    edition: source.edition === "omni" ? "omni" : "delta-ac",
    searches: Array.isArray(source.searches) && source.searches.length ? source.searches.slice(0, 2).map(searchCondition) : [{ ...EMPTY_SEARCH }],
    format,
    selectedParts: selected(source.selectedParts, parts),
    selectedDifficulties: selected(source.selectedDifficulties, levels),
    sortInstrument: parts.includes(source.sortInstrument as Instrument) ? source.sortInstrument as Instrument : "drum",
    sortDifficulty: levels.includes(source.sortDifficulty as Difficulty) ? source.sortDifficulty as Difficulty : format === "sq2" ? "extreme" : "master",
    direction: source.direction === "asc" || (!hasUrlState && source.descending === false) ? "asc" : "desc",
  };
}

export function libraryQuery(preferences: LibraryPreferences): string {
  const params = new URLSearchParams({ edition: preferences.edition });
  preferences.searches.forEach((search, index) => {
    const key = index + 1;
    params.set(`search${key}Mode`, search.mode);
    if (search.query) params.set(`search${key}`, search.query);
    if (search.minimum) params.set(`search${key}Min`, search.minimum);
    if (search.maximum) params.set(`search${key}Max`, search.maximum);
  });
  params.set("format", preferences.format);
  params.set("parts", preferences.selectedParts.join(","));
  params.set("levels", preferences.selectedDifficulties.join(","));
  params.set("sortPart", preferences.sortInstrument);
  params.set("difficulty", preferences.sortDifficulty);
  params.set("direction", preferences.direction);
  return `?${params}`;
}

export function libraryReturnHref(query: string, savedHref: string | null): string {
  const params = new URLSearchParams(savedHref?.startsWith("/?") ? savedHref.slice(2) : "edition=omni");
  const edition = new URLSearchParams(query).get("edition");
  if (edition === "delta-ac" || edition === "omni") params.set("edition", edition);
  return `/?${params}`;
}
