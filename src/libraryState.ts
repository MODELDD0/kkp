const LIBRARY_STATE_KEY = "sq-chart-library-preferences-v1";

export function loadLibraryState<T>(): Partial<T> {
  try {
    const value = sessionStorage.getItem(LIBRARY_STATE_KEY);
    return value ? JSON.parse(value) as Partial<T> : {};
  } catch {
    return {};
  }
}

export function saveLibraryState(value: unknown) {
  try {
    sessionStorage.setItem(LIBRARY_STATE_KEY, JSON.stringify(value));
  } catch {
    // The viewer remains usable if storage is unavailable.
  }
}
