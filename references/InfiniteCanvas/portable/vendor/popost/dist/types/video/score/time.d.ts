/**
 * The time-structure dimensions: structure (boundaries and shot lengths), transitions, camera and motion. Each
 * returns a DimensionScore whose detail a person can read; n = 0 leaves the dimension out of the composite.
 */
import type { DimensionScore, Measure } from '../types';
/** Boundaries paired within the tolerance (seconds): F1, how close the paired ones are, and shot lengths. */
export declare const structure: (ref: Measure, other: Measure, tol: number) => DimensionScore;
/**
 * For paired boundaries: the kind (with half credit for look-alikes), the overlap of the spans, the parameters.
 * Boundaries pair by time after structure's offset, as structure pairs them. When that pairs fewer than half of the
 * reference's, they pair in order by share of the length (compareShots' pairing, then fillGaps), and each span is
 * compared with the other's moved onto it: a render re-timed to its voice still shows the reference's transitions in
 * their places, and pairing by time alone scored it 0 with nothing paired. Structure keeps judging the timing.
 */
export declare const transitions: (ref: Measure, other: Measure, tol: number) => DimensionScore;
/** Zoom and pan per paired shot, where both cameras could be read. */
export declare const camera: (ref: Measure, other: Measure) => DimensionScore;
/**
 * Motion events paired by time and box: precision and recall, then per pair the start time (half the pair's score;
 * one frame of the reference is free) and the rest: kind, how, direction, ease and length.
 */
export declare const motion: (ref: Measure, other: Measure) => DimensionScore;
