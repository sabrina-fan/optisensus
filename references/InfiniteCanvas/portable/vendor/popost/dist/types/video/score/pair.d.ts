/**
 * Pairing helpers: boundaries by time, shots by overlap, motion events by time and place. All greedy and one to one,
 * best first, ties broken by index, so the result is deterministic. Times are seconds (the videos may differ in
 * frame rate).
 */
import type { Box, Measure, MotionEvent } from '../types';
export interface Pair {
    r: number;
    o: number;
    d: number;
}
/** Greedy one-to-one matching of candidate pairs, smallest d first. */
export declare const matchGreedy: (cands: Pair[]) => Pair[];
export declare const fpsOf: (m: Measure) => number;
/** Boundaries whose takeover frames are within tol seconds, the other's moved back by offset. d = |difference| in seconds. */
export declare const pairBoundaries: (ref: Measure, other: Measure, tol: number, offset?: number) => Pair[];
/** How far the other video's boundaries may be moved, all together, to pair with the reference's (seconds). */
export declare const MAX_OFFSET = 0.5;
/**
 * The one shift of the other video (seconds, later is positive) that pairs the most boundaries within tol, from the
 * differences between boundaries at most MAX_OFFSET apart; the smallest of equals. 0 unless the shift pairs more than
 * none does and at least half of the fewer boundaries (two at least): a shift of the whole video, not one boundary that
 * happens to fall near another. A render that starts a few frames late pairs nothing within two frames otherwise.
 */
export declare const boundaryOffset: (ref: Measure, other: Measure, tol: number) => number;
export declare const intervalIoU: (a: [number, number], b: [number, number]) => number;
/** Shots that overlap in time by at least half (IoU), best overlap first. d = 1 - IoU. */
export declare const pairShots: (ref: Measure, other: Measure) => Pair[];
export declare const boxIoU: (a: Box, b: Box) => number;
export interface TimedEvent {
    e: MotionEvent;
    t0: number;
    t1: number;
}
export declare const allEvents: (m: Measure) => TimedEvent[];
/** Events whose starts are within 0.5 s and whose boxes overlap (IoU at least 0.2). d mixes the two. */
export declare const pairEvents: (ref: TimedEvent[], other: TimedEvent[]) => Pair[];
/** Precision, recall and F1 of a pairing; both empty counts as perfect. */
export declare const prf: (pairs: number, nRef: number, nOther: number) => {
    precision: number;
    recall: number;
    f1: number;
};
