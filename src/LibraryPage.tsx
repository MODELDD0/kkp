import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { BackToTopButton } from "./BackToTopButton";
import { useLibraryTableLayout } from "./useLibraryTableLayout";
import { loadLibraryState, saveLibraryState } from "./libraryState";
import { loadLibraryView, saveLibraryView } from "./libraryViewState";
import type { LibraryCatalog, LibrarySong } from "./libraryIndex";
import {
  EMPTY_SEARCH,
  libraryQuery,
  readLibraryPreferences,
  type LibraryEdition,
  type SearchCondition,
  type SearchMode,
} from "./libraryPreferences";
import type { SongHistoryRecord } from "./historyData";
import { chartHash, libraryHash } from "./routing";
import { GAME_VERSIONS, VALID_VERSION_IDS } from "./versions";
import type { ChartFormat, Difficulty, Instrument } from "./types";

const SQ3_INSTRUMENTS: Instrument[] = ["drum", "guitar", "bass"];
const SQ2_INSTRUMENTS: Instrument[] = ["drum", "guitar", "bass", "open"];
const DIFFICULTIES: Difficulty[] = ["basic", "advanced", "extreme", "master"];
const SQ2_DIFFICULTIES: Difficulty[] = ["basic", "advanced", "extreme"];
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
const PAGE_SIZE = 60;

type SortDirection = "asc" | "desc";

function normalized(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase();
}

function usePinchZoom<T extends HTMLElement>(
  viewport: RefObject<HTMLDivElement | null>,
  content: RefObject<T | null>,
) {
  const zoom = useRef(1);
  const gesture = useRef<{ startDistance: number; startZoom: number; contentX: number; contentY: number } | null>(null);

  useEffect(() => {
    const node = viewport.current;
    const target = content.current;
    if (!node || !target) return;

    const distance = (touches: TouchList) => Math.hypot(
      touches[0].clientX - touches[1].clientX,
      touches[0].clientY - touches[1].clientY,
    );
    const center = (touches: TouchList) => ({
      x: (touches[0].clientX + touches[1].clientX) / 2,
      y: (touches[0].clientY + touches[1].clientY) / 2,
    });
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      const point = center(event.touches);
      gesture.current = {
        startDistance: Math.max(1, distance(event.touches)),
        startZoom: zoom.current,
        contentX: (node.scrollLeft + point.x - rect.left) / zoom.current,
        contentY: (node.scrollTop + point.y - rect.top) / zoom.current,
      };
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
    const end = (event: TouchEvent) => {
      if (event.touches.length < 2) gesture.current = null;
    };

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
  }, [content, viewport]);
}

function matchesSearch(
  song: LibrarySong,
  condition: SearchCondition,
  format: ChartFormat,
  selectedParts: Instrument[],
  selectedDifficulties: Difficulty[],
) {
  if (condition.mode === "version") {
    const selected = condition.query.trim();
    if (!selected) return true;
    return String(song.firstVer) === selected;
  }

  if (condition.mode === "title" || condition.mode === "artist") {
    const needle = normalized(condition.query.trim());
    if (!needle) return true;
    return normalized(condition.mode === "title" ? song.title : song.artist).includes(needle);
  }

  const minimum = condition.minimum.trim() === "" ? null : Number(condition.minimum);
  const maximum = condition.maximum.trim() === "" ? null : Number(condition.maximum);
  if (minimum === null && maximum === null) return true;
  if ((minimum !== null && !Number.isFinite(minimum)) || (maximum !== null && !Number.isFinite(maximum))) return false;

  return song.charts?.some((chart) => {
    if (
      chart.format !== format ||
      !selectedParts.includes(chart.instrument) ||
      !selectedDifficulties.includes(chart.difficulty)
    ) return false;
    const level = Number(chart.officialLevel);
    return Number.isFinite(level) && level > 0 &&
      (minimum === null || level >= minimum) &&
      (maximum === null || level <= maximum);
  }) ?? false;
}

function DifficultyCell({
  song,
  format,
  instrument,
  difficulty,
  edition,
}: {
  song: LibrarySong;
  format: ChartFormat;
  instrument: Instrument;
  difficulty: Difficulty;
  edition: LibraryEdition;
}) {
  const value = song.formats?.[format]?.[instrument]?.[difficulty] ?? "";
  const exists = song.charts?.some(
    (chart) =>
      chart.format === format &&
      chart.instrument === instrument &&
      chart.difficulty === difficulty,
  );

  return (
    <td
      className="difficulty-cell"
      data-difficulty={difficulty}
    >
      {exists ? (
        <a href={chartHash(song.musicId, format, instrument, difficulty, edition)}>{value || "•"}</a>
      ) : null}
    </td>
  );
}

export interface LibraryPageProps {
  catalog: LibraryCatalog;
  deltaAcMusicIds: ReadonlySet<string>;
  initialQuery: string;
  historyByMusicId?: ReadonlyMap<string, SongHistoryRecord>;
  onOpenSongHistory?: (
    song: LibrarySong,
    edition: LibraryEdition,
    format: ChartFormat,
    preferredInstrument: Instrument,
    preferredDifficulty: Difficulty,
  ) => void;
}

export function LibraryPage({
  catalog,
  deltaAcMusicIds,
  initialQuery,
  historyByMusicId,
  onOpenSongHistory,
}: LibraryPageProps) {
  const [edition, setEdition] = useState<LibraryEdition>("delta-ac");
  const [searches, setSearches] = useState<SearchCondition[]>([{ ...EMPTY_SEARCH }]);
  const [format, setFormat] = useState<ChartFormat>("sq3");
  const [selectedParts, setSelectedParts] = useState<Instrument[]>(SQ3_INSTRUMENTS);
  const [selectedDifficulties, setSelectedDifficulties] = useState<Difficulty[]>(DIFFICULTIES);
  const [sortInstrument, setSortInstrument] = useState<Instrument>("drum");
  const [sortDifficulty, setSortDifficulty] = useState<Difficulty>("master");
  const [direction, setDirection] = useState<SortDirection>("desc");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [ready, setReady] = useState(false);
  const lastQuery = useRef<string | null>(null);
  const restoredView = useRef<ReturnType<typeof loadLibraryView>>(null);
  const formatInstruments = format === "sq2" ? SQ2_INSTRUMENTS : SQ3_INSTRUMENTS;
  const formatDifficulties = format === "sq2" ? SQ2_DIFFICULTIES : DIFFICULTIES;

  useEffect(() => {
    const restored = readLibraryPreferences(initialQuery, loadLibraryState());
    const query = libraryQuery(restored);
    restoredView.current = loadLibraryView(query);
    lastQuery.current = query;
    setVisibleCount(restoredView.current?.visibleCount ?? PAGE_SIZE);
    setEdition(restored.edition);
    setSearches(restored.searches);
    setFormat(restored.format);
    setSelectedParts(restored.selectedParts);
    setSelectedDifficulties(restored.selectedDifficulties);
    setSortInstrument(restored.sortInstrument);
    setSortDifficulty(restored.sortDifficulty);
    setDirection(restored.direction);
    setReady(true);
  }, [initialQuery]);

  useEffect(() => {
    if (!ready) return;
    setSelectedParts((current) => current.filter((value) => formatInstruments.includes(value)));
    setSelectedDifficulties((current) => current.filter((value) => formatDifficulties.includes(value)));
    if (!formatInstruments.includes(sortInstrument)) setSortInstrument("drum");
    if (!formatDifficulties.includes(sortDifficulty)) setSortDifficulty("extreme");
  }, [formatDifficulties, formatInstruments, format, ready, sortDifficulty, sortInstrument]);

  useEffect(() => {
    if (!ready) return;
    const preferences = { edition, searches, format, selectedParts, selectedDifficulties, sortInstrument, sortDifficulty, direction };
    const query = libraryQuery(preferences);
    const nextHash = libraryHash(query);
    if (window.location.hash !== nextHash) {
      window.history.replaceState(window.history.state, "", nextHash);
    }
    saveLibraryState(preferences);
    try { sessionStorage.setItem("sq-chart-library-return", `/${query}`); } catch { /* Storage is optional. */ }
    if (lastQuery.current !== query) setVisibleCount(PAGE_SIZE);
    lastQuery.current = query;
  }, [direction, edition, format, ready, searches, selectedDifficulties, selectedParts, sortDifficulty, sortInstrument]);

  const editionSongs = useMemo(
    () => edition === "omni" ? catalog.songs : catalog.songs.filter((song) => deltaAcMusicIds.has(song.musicId)),
    [catalog.songs, deltaAcMusicIds, edition],
  );
  const activeSortInstrument = selectedParts.includes(sortInstrument) ? sortInstrument : selectedParts[0] ?? sortInstrument;
  const allPartsSelected = formatInstruments.every((value) => selectedParts.includes(value));
  const allDifficultiesSelected = formatDifficulties.every((value) => selectedDifficulties.includes(value));
  const songs = useMemo(() => {
    const filtered = editionSongs.filter((song) => {
      if (!searches.every((condition) => matchesSearch(song, condition, format, selectedParts, selectedDifficulties))) return false;
      if (allPartsSelected && allDifficultiesSelected) return true;
      return song.charts?.some((chart) =>
        chart.format === format &&
        selectedParts.includes(chart.instrument) &&
        selectedDifficulties.includes(chart.difficulty),
      );
    });
    return filtered.sort((left, right) => {
      const leftHasCharts = (left.charts?.length ?? 0) > 0;
      const rightHasCharts = (right.charts?.length ?? 0) > 0;
      if (leftHasCharts !== rightHasCharts) return leftHasCharts ? -1 : 1;
      const leftValue = Number(left.formats?.[format]?.[activeSortInstrument]?.[sortDifficulty]) || null;
      const rightValue = Number(right.formats?.[format]?.[activeSortInstrument]?.[sortDifficulty]) || null;
      if (leftValue === null && rightValue !== null) return 1;
      if (leftValue !== null && rightValue === null) return -1;
      if (leftValue !== null && rightValue !== null && leftValue !== rightValue) {
        return direction === "asc" ? leftValue - rightValue : rightValue - leftValue;
      }
      return left.title.localeCompare(right.title, "zh-CN", { numeric: true, sensitivity: "base" });
    });
  }, [activeSortInstrument, allDifficultiesSelected, allPartsSelected, editionSongs, direction, format, searches, selectedDifficulties, selectedParts, sortDifficulty]);

  function updateSearch(index: number, patch: Partial<SearchCondition>) {
    setSearches((current) => current.map((condition, conditionIndex) => {
      if (conditionIndex !== index) return condition;
      const next = { ...condition, ...patch };
      if (patch.mode && patch.mode !== condition.mode) {
        if (patch.mode === "version" && !VALID_VERSION_IDS.has(next.query)) {
          next.query = "";
        } else if (condition.mode === "version") {
          next.query = "";
        }
      }
      return next;
    }));
  }

  const shownInstruments = formatInstruments.filter((value) => selectedParts.includes(value));
  const shownDifficulties = formatDifficulties.filter((value) => selectedDifficulties.includes(value));
  const tableStyle = {
    "--full-column-count": formatInstruments.length * formatDifficulties.length,
    "--visible-column-count": shownInstruments.length * shownDifficulties.length,
  } as CSSProperties;
  const fullColumnCount = formatInstruments.length * formatDifficulties.length;
  const tableLayout = useLibraryTableLayout(
    fullColumnCount,
    `${format}:${visibleCount}:${songs.map((song) => song.musicId).join(",")}`,
  );
  usePinchZoom(tableLayout.viewportRef, tableLayout.tableRef);
  useEffect(() => {
    if (!ready || !restoredView.current) return;
    const view = restoredView.current;
    const frame = requestAnimationFrame(() => {
      window.scrollTo(view.scrollX, view.scrollY);
      if (tableLayout.viewportRef.current) tableLayout.viewportRef.current.scrollLeft = view.tableX;
      restoredView.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, tableLayout.viewportRef]);
  const changeFormat = (value: ChartFormat) => {
    setFormat(value);
    setSelectedParts(value === "sq2" ? SQ2_INSTRUMENTS : SQ3_INSTRUMENTS);
    setSelectedDifficulties(value === "sq2" ? SQ2_DIFFICULTIES : DIFFICULTIES);
  };
  const togglePart = (value: Instrument) => setSelectedParts((current) =>
    current.includes(value) ? current.filter((item) => item !== value) : [...current, value],
  );
  const toggleDifficulty = (value: Difficulty) => setSelectedDifficulties((current) =>
    current.includes(value) ? current.filter((item) => item !== value) : [...current, value],
  );
  const availableCount = editionSongs.filter((song) => song.status === "available").length;

  return (
    <main className="library-shell" onClickCapture={(event) => {
      const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#/song/"]');
      if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      saveLibraryView({ query: lastQuery.current ?? "", visibleCount, scrollX: window.scrollX, scrollY: window.scrollY, tableX: tableLayout.viewportRef.current?.scrollLeft ?? 0 });
    }}>
      <header className="library-header">
        <button className="edition-switch" type="button" onClick={() => setEdition((current) => current === "omni" ? "delta-ac" : "omni")} aria-label={`Switch to ${edition === "omni" ? "Delta AC" : "Omni"} library`} title={`Switch to ${edition === "omni" ? "Delta AC" : "Omni"} library`}>
          <h1>GITADORA Chart Library <span className="edition-badges"><span>{edition === "omni" ? "OMNI" : "DELTA AC"}</span></span></h1>
          <p>{editionSongs.length.toLocaleString()} songs · {availableCount.toLocaleString()} songs with charts</p>
        </button>
        <div className="search-builder">
          {searches.map((search, index) => (
            <div className="search-row" key={index}>
              <label className="search-type">
                <span>Search by</span>
                <select value={search.mode} onChange={(event) => updateSearch(index, { mode: event.target.value as SearchMode })}>
                  <option value="title">Song title</option>
                  <option value="level">Level</option>
                  <option value="artist">Artist</option>
                  <option value="version">Version</option>
                </select>
              </label>
              {search.mode === "level" ? (
                <div className="level-search" aria-label="难度范围">
                  <span>Level range</span>
                  <div>
                    <input type="number" min="0" step="0.01" value={search.minimum} onChange={(event) => updateSearch(index, { minimum: event.target.value })} aria-label="最低难度" placeholder="min" />
                    <b>–</b>
                    <input type="number" min="0" step="0.01" value={search.maximum} onChange={(event) => updateSearch(index, { maximum: event.target.value })} aria-label="最高难度" placeholder="max" />
                  </div>
                </div>
              ) : search.mode === "version" ? (
                <label className="search-field version-search">
                  <span>Version</span>
                  <select
                    aria-label="Version"
                    value={search.query}
                    onChange={(event) => updateSearch(index, { query: event.target.value })}
                  >
                    <option value="">All versions</option>
                    {GAME_VERSIONS.map((item) => (
                      <option key={item.id} value={String(item.id)}>{item.label}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="search-field">
                  <span>Search</span>
                  <input type="search" value={search.query} onChange={(event) => updateSearch(index, { query: event.target.value })} placeholder={search.mode === "title" ? "Song title" : "Artist"} autoComplete="off" />
                </label>
              )}
              {index === 0 && searches.length === 1 ? (
                <button className="search-action" type="button" onClick={() => setSearches((current) => [...current, { ...EMPTY_SEARCH }])} aria-label="增加搜索条件" title="增加搜索条件">+</button>
              ) : index === 1 ? (
                <button className="search-action" type="button" onClick={() => setSearches((current) => current.slice(0, 1))} aria-label="删除搜索条件" title="删除搜索条件">−</button>
              ) : null}
            </div>
          ))}
        </div>
      </header>

      <section className="library-controls" aria-label="曲库筛选与排序">
        <div className="control-group">
          <span className="control-label">Format</span>
          <div className="segmented">
            {(["sq3", "sq2"] as ChartFormat[]).map((value) => (
              <button key={value} type="button" className={`segment-button ${format === value ? "is-active" : ""}`} onClick={() => changeFormat(value)}>
                {value === "sq3" ? "XG / SQ3" : "Classic / SQ2"}
              </button>
            ))}
          </div>
        </div>
        <div className="control-group">
          <span className="control-label">Part</span>
          <div className="segmented">
            {formatInstruments.map((value) => (
              <button key={value} type="button" aria-pressed={selectedParts.includes(value)} className={`segment-button ${selectedParts.includes(value) ? "is-active" : ""}`} onClick={() => togglePart(value)}>
                {INSTRUMENT_LABELS[value]}
              </button>
            ))}
          </div>
        </div>
        <div className="control-group">
          <span className="control-label">Chart Level</span>
          <div className="segmented">
            {formatDifficulties.map((value) => (
              <button key={value} type="button" aria-pressed={selectedDifficulties.includes(value)} className={`segment-button ${selectedDifficulties.includes(value) ? "is-active" : ""}`} onClick={() => toggleDifficulty(value)}>
                {DIFFICULTY_LABELS[value]}
              </button>
            ))}
          </div>
        </div>
        <label className="select-control">
          <span>Sort Part</span>
          <select value={sortInstrument} onChange={(event) => setSortInstrument(event.target.value as Instrument)}>
            {formatInstruments.map((value) => <option key={value} value={value}>{INSTRUMENT_LABELS[value]}</option>)}
          </select>
        </label>
        <label className="select-control">
          <span>Sort Level</span>
          <select value={sortDifficulty} onChange={(event) => setSortDifficulty(event.target.value as Difficulty)}>
            {formatDifficulties.map((value) => <option key={value} value={value}>{DIFFICULTY_LABELS[value]}</option>)}
          </select>
        </label>
        <button
          className="sort-direction"
          type="button"
          onClick={() => setDirection(direction === "asc" ? "desc" : "asc")}
          title={direction === "asc" ? "难度升序" : "难度降序"}
          aria-label={direction === "asc" ? "难度升序" : "难度降序"}
        >
          {direction === "asc" ? "↑" : "↓"}
        </button>
      </section>

      <div className="library-result-bar">
        <span>{songs.length.toLocaleString()} results</span>
        <span>{format.toUpperCase()} · {shownInstruments.map((value) => INSTRUMENT_LABELS[value]).join(" / ") || "No parts"} · {shownDifficulties.map((value) => DIFFICULTY_LABELS[value]).join(" / ") || "No levels"}</span>
      </div>

      <div className="library-table-viewport" ref={tableLayout.viewportRef}>
        <table className="song-table" ref={tableLayout.tableRef} style={tableStyle}>
          <colgroup>
            <col className="song-title-column" />
            {shownInstruments.flatMap((instrument) => shownDifficulties.map((difficulty) => <col className="chart-level-column" key={`${instrument}-${difficulty}`} />))}
          </colgroup>
          <thead>
            <tr>
              <th className="song-column" ref={tableLayout.songColumnRef} rowSpan={2}>Song</th>
              {shownInstruments.map((instrument) => <th key={instrument} colSpan={shownDifficulties.length}>{INSTRUMENT_LABELS[instrument]}</th>)}
            </tr>
            <tr>
              {shownInstruments.flatMap((instrument) =>
                shownDifficulties.map((difficulty) => <th key={`${instrument}-${difficulty}`}>{DIFFICULTY_LABELS[difficulty]}</th>),
              )}
            </tr>
          </thead>
          <tbody>
            {songs.slice(0, visibleCount).map((song) => {
              const hasHistory = Boolean(onOpenSongHistory && historyByMusicId?.has(song.musicId));
              return (
                <tr key={song.musicId} data-status={song.status}>
                  <td className="song-cell">
                    {hasHistory ? (
                      <button
                        type="button"
                        className="song-history-trigger"
                        onClick={() => onOpenSongHistory?.(song, edition, format, activeSortInstrument, sortDifficulty)}
                      >
                        <strong>{song.title}</strong>
                        {song.artist ? <span>{song.artist}</span> : null}
                      </button>
                    ) : (
                      <>
                        <strong>{song.title}</strong>
                        {song.artist ? <span>{song.artist}</span> : null}
                      </>
                    )}
                  </td>
                  {shownInstruments.flatMap((instrument) =>
                    shownDifficulties.map((difficulty) => (
                      <DifficultyCell key={`${instrument}-${difficulty}`} song={song} format={format} instrument={instrument} difficulty={difficulty} edition={edition} />
                    )),
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="library-table-scrollbar" ref={tableLayout.scrollbarRef} hidden>
        <div ref={tableLayout.scrollbarContentRef} />
      </div>

      <BackToTopButton />

      {visibleCount < songs.length && (
        <button className="load-more" type="button" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
          Load more
        </button>
      )}
    </main>
  );
}
