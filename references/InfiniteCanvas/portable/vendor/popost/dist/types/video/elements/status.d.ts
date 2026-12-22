import type { Measure, Problem, Trajectory } from '../types';
import type { ReadElements } from './read';
/** A length in seconds contradicts the measured one when it is off by more than SECONDS_OFF of it, and by more than SECONDS_SLACK. */
export declare const SECONDS_OFF = 0.3;
export declare const SECONDS_SLACK = 0.2;
/** How long the change into shot n (from 1) lasts in the measurement: its path's whole span when it has one, else its mixed frames. */
export declare const measuredSeconds: (m: Measure, n: number) => {
    seconds: number;
    from: string;
    track?: Trajectory;
} | undefined;
/** The problems of the labels against the measurement. */
export declare const statusProblems: (r: ReadElements, m: Measure, at: (shot: number) => string) => Problem[];
/** A shot with a field labelled "unknown" has an entry in "unrecovered" that says what was assumed instead. */
export declare const unknownProblems: (r: ReadElements, at: (shot: number) => string) => Problem[];
export interface LabelCounts {
    measured: number;
    inferred: number;
    unknown: number;
    unlabelledShots: number[];
}
/** How many fields carry each label, and the shots whose entry carries none. */
export declare const countLabels: (r: ReadElements) => LabelCounts;
