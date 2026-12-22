/**
 * Shot boundaries: hard cuts and gradual transitions found on the thumbnails, each with its span (start = last purely
 * old frame, end = first purely new frame, frame = where the new shot takes over) and its kind.
 */
import type { Boundary } from '../types';
import type { Thumbs } from './pixels';
import type { Signals } from './signals';
import type { CutCandidate } from './cuts';
export interface Candidate {
    s: number;
    e: number;
    cuts: CutCandidate[];
    ramp: boolean;
}
/** The merged candidate spans before they are described (for inspection and tests). */
export declare const candidates: (t: Thumbs, sg: Signals) => Candidate[];
/** Finds and describes every boundary of a video from its thumbnails (every frame, in order). */
export declare const detectBoundaries: (t: Thumbs, sg?: Signals) => Boundary[];
