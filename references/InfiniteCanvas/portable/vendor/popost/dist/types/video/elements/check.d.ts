import type { TextTrack } from '../text/types';
import type { Boundary, Box, Measure, Problem } from '../types';
import type { ReadElements } from './read';
import { type LabelCounts } from './status';
/** The share of box a that box b covers. */
export declare const covered: (a: Box, b: Box) => number;
/** A measured change in the words describe writes: "slide cover right". */
export declare const measuredLabel: (b: Boundary) => string;
/** The problems of a reading against the measurement (its shape's problems first) and one line per shot. */
export declare const checkElements: (r: ReadElements, m: Measure, text?: TextTrack) => {
    problems: Problem[];
    summary: string[];
    labels: LabelCounts;
};
