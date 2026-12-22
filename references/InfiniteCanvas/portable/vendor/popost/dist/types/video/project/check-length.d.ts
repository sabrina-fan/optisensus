/**
 * The finished length of a video made from a reference, against the reference's. A re-make that runs more than
 * LENGTH_TOLERANCE longer or shorter than its reference is not the video that was asked for, however good its shots:
 * an error, with the shots that add (or lose) most, at check, preflight and render. The reference's length is what
 * the template kept of it (its end card and the platform's mark are not in reference.facts.json), else the measured
 * file's. Only a length the user asked for changes what the video is held to (length-asked.ts): a table that maps
 * the reference's clock to the new one says where things moved, not that the user wanted a longer video.
 */
import type { Problem } from '../types';
import { type LengthAsked } from './length-asked';
/** The reference's shots as the project's record keeps them (template/facts.ts). */
export interface ShotLength {
    index: number;
    segment: string;
    frames: number;
}
/** What of a resolved timeline the check reads. */
export interface TimelineLength {
    canvas: {
        fps: number;
    };
    frames: number;
    segments: readonly {
        id: string;
        start: number;
        end: number;
    }[];
}
export interface LengthInput {
    timeline: TimelineLength;
    /** The reference's shots with the frame rate of their clock, when the project keeps them. */
    shots?: {
        fps: number;
        shots: readonly ShotLength[];
    };
    /** The reference's length in seconds when only that is known. */
    referenceSeconds?: number;
    asked?: LengthAsked;
}
/** The error of a video that runs too far from the length it is held to; [] for a project made from no reference. */
export declare const finishedLengthProblems: (i: LengthInput) => Problem[];
