/**
 * Pure helpers of the shell: frame arithmetic between the project and a measured file, labels, row packing and
 * lookups. No DOM, so they can be tested in Node.
 */
import type { Boundary, Box, Canvas, Measure, MotionEvent, Resolved, ResolvedItem, ResolvedMotion, ResolvedSegment, ResolvedTransition } from '../../types';
import type { PreviewState } from '../protocol';
export type Source = 'render' | 'reference';
export type Selection = {
    kind: 'segment';
    id: string;
} | {
    kind: 'slot';
    id: string;
    name: string;
} | {
    kind: 'item';
    id: string;
} | {
    kind: 'audio';
    id: string;
} | {
    kind: 'boundary';
    source: Source;
    index: number;
} | {
    kind: 'event';
    source: Source;
    shot: number;
    index: number;
};
/** Frame rate of the timeline: the project's, else the first measurement's. */
export declare const timelineFps: (s: PreviewState) => number;
/** A frame of a measured file (at its own rate) as a frame of the timeline; fractional, for drawing. */
export declare const toTimeline: (f: number, sourceFps: number, fps: number) => number;
/** The frame of a measured file shown at timeline frame n: the one under the middle of frame n. */
export declare const toSource: (n: number, fps: number, sourceFps: number) => number;
/** Length of the timeline in frames: the project's, else the longest measurement's. */
export declare const timelineFrames: (s: PreviewState) => number;
export declare const clampFrame: (n: number, frames: number) => number;
export declare const segmentAt: (r: Resolved, n: number) => ResolvedSegment | undefined;
/** Items on screen at frame n (frames start .. end-1), nearest last. */
export declare const itemsAt: (r: Resolved, n: number) => ResolvedItem[];
export declare const transitionLabel: (t: ResolvedTransition) => string;
export declare const motionLabel: (m: ResolvedMotion) => string;
export declare const boundaryLabel: (b: Boundary) => string;
export declare const eventLabel: (e: MotionEvent) => string;
/** Every motion event of a measurement with its shot and index, in time order. */
export declare const allEvents: (m: Measure) => {
    shot: number;
    index: number;
    event: MotionEvent;
}[];
/** Events whose change runs at timeline frame n. */
export declare const eventsAt: (m: Measure, n: number, fps: number) => MotionEvent[];
/**
 * Greedy rows for intervals (start .. end-1): each goes into the first row whose last interval ended before it.
 * Rows past maxRows are folded into the last row, so a crowded lane stays readable in height.
 */
export declare const packRows: <T>(spans: readonly {
    start: number;
    end: number;
    value: T;
}[], maxRows: number) => {
    row: number;
    start: number;
    end: number;
    value: T;
}[];
/** Second ticks of the ruler: a step from a fixed list so that there are at most about 12 labels. */
export declare const rulerTicks: (frames: number, fps: number) => {
    frame: number;
    label: string;
}[];
/**
 * The guide drawn by the safe-area overlay. Portrait: what the short-video apps leave free of their captions and
 * buttons, about 8% at the top, 20% at the bottom, 6% on the left and 12% on the right (the column of buttons).
 * Landscape and square: the 5% title-safe margin of broadcast practice.
 */
export declare const safeArea: (c: Canvas) => Box;
export declare const formatTime: (n: number, fps: number) => string;
export declare const sameSelection: (a: Selection | null, b: Selection | null) => boolean;
/** The value a selection points at (resolved values for the project, measured values for a measurement). */
export declare const selectionValue: (s: PreviewState, sel: Selection) => unknown;
/** A short title for a selection. */
export declare const selectionTitle: (sel: Selection) => string;
