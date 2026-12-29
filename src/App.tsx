import { useEffect, useMemo, useState } from "react";
import { ChartViewer } from "./ChartViewer";
import { LibraryPage } from "./LibraryPage";
import { loadLibraryData, loadSongPackage, type LoadedLibrary } from "./chartLoader";
import { parseHashRoute, type AppRoute, type SongRoute } from "./routing";
import type { ChartSummary, ViewerData } from "./types";

function SongView({ library, route }: { library: LoadedLibrary; route: SongRoute }) {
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

  return (
    <ChartViewer
      viewerData={singleChartViewerData}
      availableCharts={availableCharts}
      routeQuery={route.query}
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

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute(window.location.hash, window.location.search));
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

  if (route.kind === "song") {
    return <SongView library={library} route={route} />;
  }

  return (
    <LibraryPage
      catalog={library.catalog}
      deltaAcMusicIds={library.deltaAcMusicIds}
      initialQuery={route.query}
    />
  );
}
