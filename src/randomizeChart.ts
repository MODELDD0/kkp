import type { ChartData, ChartNote } from "./types";

export type RandomMode = "off" | "random" | "s-random" | "random+" | "s-random+";

export interface RandomInvalidMeasure {
  measureIndex: number;
  kind: "forced-original" | "relation-only";
  validPermutationCount: number;
}

type Permutation = readonly [number, number, number, number, number];

// Exact order of the 5! table embedded in the 2021 and 2025 libshare-pj.dll files.
export const GAME_PERMUTATIONS: readonly Permutation[] = [
  [0,1,2,3,4],[0,1,2,4,3],[0,1,3,2,4],[0,1,4,2,3],[0,1,3,4,2],[0,1,4,3,2],
  [0,2,1,3,4],[0,2,1,4,3],[0,2,3,1,4],[0,2,4,1,3],[0,2,3,4,1],[0,2,4,3,1],
  [0,3,2,1,4],[0,4,2,1,3],[0,3,1,2,4],[0,4,1,2,3],[0,3,2,4,1],[0,4,2,3,1],
  [0,3,1,4,2],[0,4,1,3,2],[0,3,4,2,1],[0,4,3,2,1],[0,3,4,1,2],[0,4,3,1,2],
  [1,0,2,3,4],[1,0,2,4,3],[1,0,3,2,4],[1,0,4,2,3],[1,0,3,4,2],[1,0,4,3,2],
  [1,2,0,3,4],[1,2,0,4,3],[1,2,3,0,4],[1,2,4,0,3],[1,2,3,4,0],[1,2,4,3,0],
  [1,3,2,0,4],[1,4,2,0,3],[1,3,0,2,4],[1,4,0,2,3],[1,3,2,4,0],[1,4,2,3,0],
  [1,3,0,4,2],[1,4,0,3,2],[1,3,4,2,0],[1,4,3,2,0],[1,3,4,0,2],[1,4,3,0,2],
  [2,1,0,3,4],[2,1,0,4,3],[2,1,3,0,4],[2,1,4,0,3],[2,1,3,4,0],[2,1,4,3,0],
  [2,0,1,3,4],[2,0,1,4,3],[2,0,3,1,4],[2,0,4,1,3],[2,0,3,4,1],[2,0,4,3,1],
  [2,3,0,1,4],[2,4,0,1,3],[2,3,1,0,4],[2,4,1,0,3],[2,3,0,4,1],[2,4,0,3,1],
  [2,3,1,4,0],[2,4,1,3,0],[2,3,4,0,1],[2,4,3,0,1],[2,3,4,1,0],[2,4,3,1,0],
  [3,1,2,0,4],[3,1,2,4,0],[3,1,0,2,4],[3,1,4,2,0],[3,1,0,4,2],[3,1,4,0,2],
  [3,2,1,0,4],[3,2,1,4,0],[3,2,0,1,4],[3,2,4,1,0],[3,2,0,4,1],[3,2,4,0,1],
  [3,0,2,1,4],[3,4,2,1,0],[3,0,1,2,4],[3,4,1,2,0],[3,0,2,4,1],[3,4,2,0,1],
  [3,0,1,4,2],[3,4,1,0,2],[3,0,4,2,1],[3,4,0,2,1],[3,0,4,1,2],[3,4,0,1,2],
  [4,1,2,3,0],[4,1,2,0,3],[4,1,3,2,0],[4,1,0,2,3],[4,1,3,0,2],[4,1,0,3,2],
  [4,2,1,3,0],[4,2,1,0,3],[4,2,3,1,0],[4,2,0,1,3],[4,2,3,0,1],[4,2,0,3,1],
  [4,3,2,1,0],[4,0,2,1,3],[4,3,1,2,0],[4,0,1,2,3],[4,3,2,0,1],[4,0,2,3,1],
  [4,3,1,0,2],[4,0,1,3,2],[4,3,0,2,1],[4,0,3,2,1],[4,3,0,1,2],[4,0,3,1,2],
];

const LCG_MULTIPLIER = 0x41c64e6d;
const LCG_INCREMENT = 0x3039;

function buildPermutationStarts(seed: number): Uint8Array {
  let state = seed >>> 0;
  const next = () => {
    const source = state === 0 ? LCG_MULTIPLIER : state;
    const first = (Math.imul(source, LCG_MULTIPLIER) + LCG_INCREMENT) >>> 0;
    const second = (Math.imul(first, LCG_MULTIPLIER) + LCG_INCREMENT) >>> 0;
    state = second;
    return ((((first << 1) >>> 0) & 0x7fff0000) | ((second >>> 15) & 0xffff)) >>> 0;
  };

  next();
  const starts = new Uint8Array(256);
  for (let index = 0; index < starts.length; index += 1) {
    next(); // The first table (values 1..5) is consumed even though non-Hyper modes do not use it.
    starts[index] = Math.floor(next() / 10) % 128;
  }
  return starts;
}

function applyPermutation(mask: number, permutationId: number): number {
  const permutation = GAME_PERMUTATIONS[permutationId] ?? GAME_PERMUTATIONS[0];
  let result = 0;
  for (let sourceLane = 0; sourceLane < 5; sourceLane += 1) {
    if (mask & (1 << sourceLane)) result |= 1 << permutation[sourceLane];
  }
  return result;
}

function isEligible(note: ChartNote): boolean {
  return !note.open && note.fretMask != null && note.fretMask !== 0;
}

function chordIsValid(mask: number, strict: boolean): boolean {
  const red = Boolean(mask & 0x01);
  const green = Boolean(mask & 0x02);
  const blue = Boolean(mask & 0x04);
  const yellow = Boolean(mask & 0x08);
  const purple = Boolean(mask & 0x10);

  // This outer check remains active for RANDOM+ / S-RANDOM+.
  if (red && purple) return false;
  if (!strict) return true;

  // Normal RANDOM only permits these wide chords when every intermediate fret is filled.
  if (red && yellow && !(green && blue)) return false;
  if (green && purple && !(blue && yellow)) return false;
  return true;
}

function transitionIsValid(previousMask: number | null, previousTick: number | null, mask: number, tick: number, strict: boolean): boolean {
  if (previousMask == null || previousTick == null) return true;
  const delta = tick - previousTick;
  if (delta < 150) {
    if ((previousMask & 0x01) && (mask & 0x10)) return false;
    if ((previousMask & 0x10) && (mask & 0x01)) return false;
  }
  if (strict && delta < 70) {
    if ((previousMask & 0x01) && (mask & 0x08)) return false;
    if ((previousMask & 0x08) && (mask & 0x01)) return false;
    if ((previousMask & 0x02) && (mask & 0x10)) return false;
    if ((previousMask & 0x10) && (mask & 0x02)) return false;
  }
  return true;
}

function validatePermutation(notes: readonly ChartNote[], permutationId: number, strict: boolean, previousMask: number | null, previousTick: number | null): boolean {
  let priorMask = previousMask;
  let priorTick = previousTick;
  for (const note of notes) {
    const mask = applyPermutation(note.fretMask ?? 0, permutationId);
    if (!chordIsValid(mask, strict) || !transitionIsValid(priorMask, priorTick, mask, note.realTick, strict)) return false;
    priorMask = mask;
    priorTick = note.realTick;
  }
  return true;
}

function findMeasureIndex(tick: number, barLines: readonly number[]): number {
  let low = 0;
  let high = barLines.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (barLines[middle] <= tick) low = middle + 1;
    else high = middle - 1;
  }
  return Math.max(0, Math.min(Math.max(0, barLines.length - 2), high));
}

function notesByMeasure(chart: ChartData): ChartNote[][] {
  const count = Math.max(1, chart.barLines.length - 1);
  const result = Array.from({ length: count }, () => [] as ChartNote[]);
  for (const note of chart.notes) {
    if (isEligible(note)) result[findMeasureIndex(note.realTick, chart.barLines)].push(note);
  }
  return result;
}

function choosePermutation(start: number, isValid: (permutationId: number) => boolean): number {
  for (let attempt = 0; attempt < GAME_PERMUTATIONS.length; attempt += 1) {
    const permutationId = (start + attempt) % GAME_PERMUTATIONS.length;
    // libshare accepts identity when it is the initial draw, but skips it during retries.
    if (attempt > 0 && permutationId === 0) continue;
    if (isValid(permutationId)) return permutationId;
  }
  return 0;
}

function isRotationOrReflection(permutationId: number): boolean {
  const permutation = GAME_PERMUTATIONS[permutationId];
  for (let shift = 0; shift < 5; shift += 1) {
    if (permutation.every((lane, index) => lane === (index + shift) % 5)) return true;
    if (permutation.every((lane, index) => lane === (shift - index + 10) % 5)) return true;
  }
  return false;
}

export function randomizeChart(chart: ChartData, mode: RandomMode, seed: number): ChartData {
  if (mode === "off" || chart.format !== "sq3" || (chart.instrument !== "guitar" && chart.instrument !== "bass")) return chart;

  const strict = mode === "random" || mode === "s-random";
  const perNote = mode === "s-random" || mode === "s-random+";
  const starts = buildPermutationStarts(seed);
  const transformed = new Map<number, number>();
  let previousMask: number | null = null;
  let previousTick: number | null = null;

  if (perNote) {
    let noteCounter = 0;
    for (const note of chart.notes) {
      if (!isEligible(note)) continue;
      const permutationId = choosePermutation(
        starts[noteCounter & 0xff] % GAME_PERMUTATIONS.length,
        (candidate) => {
          const mask = applyPermutation(note.fretMask ?? 0, candidate);
          return chordIsValid(mask, strict) && transitionIsValid(previousMask, previousTick, mask, note.realTick, strict);
        },
      );
      const mask = applyPermutation(note.fretMask ?? 0, permutationId);
      transformed.set(note.recordIndex, mask);
      previousMask = mask;
      previousTick = note.realTick;
      noteCounter += 1;
    }
  } else {
    const measures = notesByMeasure(chart);
    for (let measureIndex = 0; measureIndex < measures.length; measureIndex += 1) {
      const notes = measures[measureIndex];
      if (!notes.length) continue;
      const permutationId = choosePermutation(
        starts[(measureIndex + 1) & 0xff] % GAME_PERMUTATIONS.length,
        (candidate) => validatePermutation(notes, candidate, strict, previousMask, previousTick),
      );
      for (const note of notes) {
        const mask = applyPermutation(note.fretMask ?? 0, permutationId);
        transformed.set(note.recordIndex, mask);
        previousMask = mask;
        previousTick = note.realTick;
      }
    }
  }

  return {
    ...chart,
    notes: chart.notes.map((note) => transformed.has(note.recordIndex) ? { ...note, fretMask: transformed.get(note.recordIndex)! } : note),
  };
}

export function analyzeRandomInvalidMeasures(chart: ChartData): RandomInvalidMeasure[] {
  if (chart.format !== "sq3" || (chart.instrument !== "guitar" && chart.instrument !== "bass")) return [];

  const measures = notesByMeasure(chart);
  const result: RandomInvalidMeasure[] = [];
  let possiblePreviousMasks = new Set<number | null>([null]);
  let previousTick: number | null = null;

  for (let measureIndex = 0; measureIndex < measures.length; measureIndex += 1) {
    const notes = measures[measureIndex];
    if (!notes.length) continue;

    const validIds = new Set<number>();
    const nextMasks = new Set<number>();
    for (const priorMask of possiblePreviousMasks) {
      for (let permutationId = 0; permutationId < GAME_PERMUTATIONS.length; permutationId += 1) {
        if (!validatePermutation(notes, permutationId, true, priorMask, previousTick)) continue;
        validIds.add(permutationId);
        nextMasks.add(applyPermutation(notes.at(-1)!.fretMask ?? 0, permutationId));
      }
    }

    if (validIds.size === 0) {
      result.push({ measureIndex, kind: "forced-original", validPermutationCount: 0 });
      nextMasks.add(notes.at(-1)!.fretMask ?? 0);
    } else if ([...validIds].every(isRotationOrReflection)) {
      result.push({ measureIndex, kind: "relation-only", validPermutationCount: validIds.size });
    }

    possiblePreviousMasks = nextMasks;
    previousTick = notes.at(-1)!.realTick;
  }

  return result;
}
