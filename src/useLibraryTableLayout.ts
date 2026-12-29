import { useLayoutEffect, useRef } from "react";

const MIN_SONG_COLUMN_WIDTH = 286;
const MIN_CHART_COLUMN_WIDTH = 58;

export function useLibraryTableLayout(fullColumnCount: number, layoutKey: unknown) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const songColumnRef = useRef<HTMLTableCellElement>(null);
  const scrollbarRef = useRef<HTMLDivElement>(null);
  const scrollbarContentRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const table = tableRef.current;
    const songColumn = songColumnRef.current;
    const scrollbar = scrollbarRef.current;
    const scrollbarContent = scrollbarContentRef.current;
    if (!viewport || !table || !songColumn || !scrollbar || !scrollbarContent) return;

    let frame = 0;
    let syncingScroll = false;
    const updateScrollbar = () => {
      const scrollWidth = viewport.scrollWidth;
      scrollbarContent.style.width = `${scrollWidth}px`;
      scrollbar.hidden = scrollWidth <= viewport.clientWidth + 1;
      if (!syncingScroll) scrollbar.scrollLeft = viewport.scrollLeft;
    };
    const applyWidths = (remeasureSongColumn: boolean) => {
      if (remeasureSongColumn) {
        table.style.setProperty("--song-column-width", `${MIN_SONG_COLUMN_WIDTH}px`);
        table.style.removeProperty("--chart-column-width");
      }

      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const songWidth = Math.max(MIN_SONG_COLUMN_WIDTH, Math.ceil(songColumn.getBoundingClientRect().width));
        const availableWidth = Math.max(0, viewport.clientWidth - 1);
        const chartWidth = Math.max(MIN_CHART_COLUMN_WIDTH, (availableWidth - songWidth) / fullColumnCount);
        table.style.setProperty("--song-column-width", `${songWidth}px`);
        table.style.setProperty("--chart-column-width", `${chartWidth}px`);
        updateScrollbar();
      });
    };

    const syncFromTable = () => {
      if (syncingScroll) return;
      syncingScroll = true;
      scrollbar.scrollLeft = viewport.scrollLeft;
      syncingScroll = false;
    };
    const syncFromScrollbar = () => {
      if (syncingScroll) return;
      syncingScroll = true;
      viewport.scrollLeft = scrollbar.scrollLeft;
      syncingScroll = false;
    };

    applyWidths(true);
    const observer = new ResizeObserver(() => applyWidths(false));
    observer.observe(viewport);
    observer.observe(table);
    viewport.addEventListener("scroll", syncFromTable, { passive: true });
    scrollbar.addEventListener("scroll", syncFromScrollbar, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      viewport.removeEventListener("scroll", syncFromTable);
      scrollbar.removeEventListener("scroll", syncFromScrollbar);
    };
  }, [fullColumnCount, layoutKey]);

  return { viewportRef, tableRef, songColumnRef, scrollbarRef, scrollbarContentRef };
}
