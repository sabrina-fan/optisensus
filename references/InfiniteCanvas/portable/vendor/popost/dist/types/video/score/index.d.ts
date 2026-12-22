/**
 * scoreMeasures: two measurements compared dimension by dimension (design section 13.1). The videos may differ in
 * size and frame rate: everything is compared in seconds, boundaries within toleranceFrames of the reference's
 * frame rate (default 2). A dimension with nothing to compare (n = 0) is left out of the composite.
 */
import type { Dimension, Measure, Score } from '../types';
export interface ScoreOptions {
    weights?: Partial<Record<Dimension, number>>;
    toleranceFrames?: number;
}
export declare const scoreMeasures: (reference: Measure, other: Measure, opts?: ScoreOptions) => Score;
/** A small plain-text table: one line per dimension, then the composite. */
export declare const formatScore: (score: Score) => string;
