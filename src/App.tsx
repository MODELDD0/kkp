import { useCallback, useEffect, useMemo, useState } from "react";
import { ChartViewer } from "./ChartViewer.tsx";
import { LibraryPage } from "./LibraryPage.tsx";
import { SongHistoryDrawer } from "./SongHistoryDrawer.tsx";
import { loadLibraryData, loadSongPackage, type LoadedLibrary } from "./chartLoader.ts";
import {
  loadHistoryData,
  type HistoryDatabase,
  type HistoryEra,
} from "./historyData.ts";
import type { LibraryEdition } from "./libraryPreferences.ts";
import { parseHashRoute, type AppRoute, type SongRoute } from "./routing.ts";
import type { ChartSummary, Difficulty, Instrument, ViewerData } from "./types.ts";

interface DrawerTarget {
  musicId: string;
  title: string;
  artist: string;
  edition: LibraryEdition;
  era: HistoryEra;
  instrument: Instrument;
  difficulty: Difficulty;
}

function SongView({
  library,
  route,
  historyDb,
  onOpenSongHistory,
}: {
  library: LoadedLibrary;
  route: SongRoute;
  historyDb: HistoryDatabase | null;
  onOpenSongHistory: (target: DrawerTarget) => void;
}) {
  const [pkg, setPkg] = useState<ViewerData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setPkg(null);
    setError("");
    loadSongPackage(route.musicId, route.format)
      .then((value) => {
        if (active) setPkg(value);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : "Chart loading failed.");
      });
    return () => { active = false; };
  }, [route.format, route.musicId]);

  const songEntry = useMemo(
    () => library.catalog.songs.find((item) => item.musicId === route.musicId),
    [library.catalog.songs, route.musicId],
  );

  const availableCharts = useMemo<ChartSummary[]>(() => {
    if (songEntry?.charts.length) {
      return songEntry.charts.map((item) => ({
        id: `${item.format}-${item.instrument}-${item.difficulty}`,
        format: item.format,
        instrument: item.instrument,
        difficulty: item.difficulty,
        difficultyShort: item.difficulty.slice(0, 3).toUpperCase(),
        officialLevel: item.officialLevel,
        noteCount: 0,
      }));
    }
    if (!pkg) return [];
    return pkg.charts.map((item) => ({
      id: item.id,
      format: item.format,
      instrument: item.instrument,
      difficulty: item.difficulty,
      difficultyShort: item.difficultyShort,
      officialLevel: item.officialLevel,
      noteCount: item.noteCount,
    }));
  }, [pkg, songEntry]);

  useEffect(() => {
    if (pkg) {
      document.title = `${pkg.song.title} · GITADORA Chart Library`;
    }
    return () => {
      document.title = "GITADORA Chart Library";
    };
  }, [pkg]);

  if (error) {
    return (
      <main className="chart-message">
        <strong>{error}</strong>
        <a href="#/">Return to library</a>
      </main>
    );
  }
  if (!pkg) {
    return <main className="chart-message" role="status">Loading chart...</main>;
  }

  const selectedChart = pkg.charts.find(
    (candidate) =>
      candidate.format === route.format &&
      candidate.instrument === route.instrument &&
      candidate.difficulty === route.difficulty,
  );
  if (!selectedChart) {
    return (
      <main className="chart-message">
        <strong>Chart is unavailable.</strong>
        <a href="#/">Return to library</a>
      </main>
    );
  }

  const singleChartViewerData: ViewerData = {
    ...pkg,
    charts: [selectedChart],
    availableCharts,
  };

  const historyRecord = historyDb?.byMusicId.get(route.musicId) ?? null;
  const rawEdition = new URLSearchParams(route.query).get("edition");
  const currentEdition: LibraryEdition = rawEdition === "omni" ? "omni" : "delta-ac";

  return (
    <ChartViewer
      viewerData={singleChartViewerData}
      availableCharts={availableCharts}
      routeQuery={route.query}
      historyRecord={historyRecord}
      onOpenFullHistory={
        historyRecord
          ? () => {
              onOpenSongHistory({
                musicId: route.musicId,
                title: pkg.song.title,
                artist: pkg.song.artist,
                edition: currentEdition,
                era: selectedChart.format === "sq2" ? "classic" : "xg",
                instrument: selectedChart.instrument,
                difficulty: selectedChart.difficulty,
              });
            }
          : undefined
      }
    />
  );
}

export function App() {
  const [library, setLibrary] = useState<LoadedLibrary | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [route, setRoute] = useState<AppRoute>(() =>
    parseHashRoute(window.location.hash, window.location.search),
  );
  const [historyDb, setHistoryDb] = useState<HistoryDatabase | null>(null);
  const [drawerTarget, setDrawerTarget] = useState<DrawerTarget | null>(null);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute(window.location.hash, window.location.search));
      setDrawerTarget(null);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    let active = true;
    loadLibraryData()
      .then((value) => {
        if (active) setLibrary(value);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : "Library loading failed.");
      });
    return () => { active = false; };
  }, [attempt]);

  // Quietly load history index in background once library is ready (non-blocking)
  useEffect(() => {
    if (!library || historyDb) return;
    let active = true;
    loadHistoryData()
      .then((db) => {
        if (active) setHistoryDb(db);
      })
      .catch(() => {
        // History is an optional enhancement; keep library fully usable if unavailable.
      });
    return () => { active = false; };
  }, [historyDb, library]);

  const openSongHistory = useCallback(
    (target: DrawerTarget) => {
      if (!historyDb?.byMusicId.has(target.musicId)) return;
      setDrawerTarget(target);
    },
    [historyDb],
  );

  const drawerRecord = useMemo(
    () => (drawerTarget && historyDb ? historyDb.byMusicId.get(drawerTarget.musicId) ?? null : null),
    [drawerTarget, historyDb],
  );

  const drawerLibrarySong = useMemo(() => {
    if (!library || !drawerTarget) return null;
    return library.catalog.songs.find((item) => item.musicId === drawerTarget.musicId) ?? null;
  }, [drawerTarget, library]);

  if (error) {
    return (
      <main className="chart-message" role="alert">
        <strong>{error}</strong>
        <button
          type="button"
          onClick={() => {
            setError("");
            setAttempt((value) => value + 1);
          }}
        >
          Retry
        </button>
      </main>
    );
  }

  if (!library) {
    return <main className="chart-message" role="status">Loading library...</main>;
  }

  return (
    <>
      {route.kind === "song" ? (
        <SongView
          library={library}
          route={route}
          historyDb={historyDb}
          onOpenSongHistory={openSongHistory}
        />
      ) : (
        <LibraryPage
          catalog={library.catalog}
          deltaAcMusicIds={library.deltaAcMusicIds}
          initialQuery={route.query}
          historyByMusicId={historyDb?.byMusicId}
          onOpenSongHistory={(song, edition, format, preferredInstrument, preferredDifficulty) => {
            openSongHistory({
              musicId: song.musicId,
              title: song.title,
              artist: song.artist,
              edition,
              era: format === "sq2" ? "classic" : "xg",
              instrument: preferredInstrument,
              difficulty: preferredDifficulty,
            });
          }}
        />
      )}

      {drawerTarget && drawerRecord && (
        <SongHistoryDrawer
          record={drawerRecord}
          title={drawerTarget.title}
          artist={drawerTarget.artist}
          librarySong={drawerLibrarySong}
          edition={drawerTarget.edition}
          initialEra={drawerTarget.era}
          initialInstrument={drawerTarget.instrument}
          initialDifficulty={drawerTarget.difficulty}
          onClose={() => setDrawerTarget(null)}
        />
      )}
    </>
  );
}
