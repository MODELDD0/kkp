interface LibraryViewState {
  query: string;
  visibleCount: number;
  scrollX: number;
  scrollY: number;
  tableX: number;
}
const KEY = "sq-chart-library-view-v1";
let memory: LibraryViewState | null = null;
export function saveLibraryView(value: LibraryViewState) {
  memory = value;
  try { sessionStorage.setItem(KEY, JSON.stringify(value)); } catch { /* Storage is optional. */ }
}
export function loadLibraryView(query: string): LibraryViewState | null {
  let value = memory;
  try { value = JSON.parse(sessionStorage.getItem(KEY) ?? "null") ?? memory; } catch { /* Use in-memory state. */ }
  if (!value || value.query !== query || !Number.isInteger(value.visibleCount) || value.visibleCount < 60 || value.visibleCount > 10000 ||
    ![value.scrollX, value.scrollY, value.tableX].every((number) => Number.isFinite(number) && number >= 0)) return null;
  return value;
}
