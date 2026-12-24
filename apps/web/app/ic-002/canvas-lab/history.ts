import type { CanvasLabDocument, CanvasLabSnapshot } from './model.ts'

export const HISTORY_LIMIT = 10

export type HistoryState<T> = { past: readonly T[]; future: readonly T[] }

export type HistoryOutcome<T> =
  | { ok: true; state: HistoryState<T>; snapshot: T }
  | { ok: false; state: HistoryState<T> }

export function emptyHistory<T>(): HistoryState<T> {
  return { past: [], future: [] }
}

export function snapshotOf(document: CanvasLabDocument): CanvasLabSnapshot {
  return {
    nodes: document.nodes,
    edges: document.edges,
    backgroundMode: document.backgroundMode,
    showImageInfo: document.showImageInfo,
  }
}

export function recordHistory<T>(state: HistoryState<T>, previous: T): HistoryState<T> {
  const past = [...state.past, previous]
  return {
    past: past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past,
    future: [],
  }
}

export function undoHistory<T>(state: HistoryState<T>, current: T): HistoryOutcome<T> {
  const snapshot = state.past[state.past.length - 1]
  if (snapshot === undefined) {
    return { ok: false, state }
  }
  return {
    ok: true,
    snapshot,
    state: {
      past: state.past.slice(0, -1),
      future: [...state.future, current],
    },
  }
}

export function redoHistory<T>(state: HistoryState<T>, current: T): HistoryOutcome<T> {
  const snapshot = state.future[state.future.length - 1]
  if (snapshot === undefined) {
    return { ok: false, state }
  }
  return {
    ok: true,
    snapshot,
    state: {
      past: [...state.past, current],
      future: state.future.slice(0, -1),
    },
  }
}
