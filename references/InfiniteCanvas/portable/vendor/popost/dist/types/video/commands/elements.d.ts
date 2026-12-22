import type { Runtime } from '../../runtime';
import type { LabelCounts } from '../elements/status';
import { type Elements } from '../elements/types';
import type { TextTrack } from '../text/types';
import type { Measure, Problem, Unrecovered } from '../types';
import { type Commands } from './shared';
/**
 * The reading in a describe directory, checked against its measurement: undefined when there is no elements.json;
 * otherwise the well-formed part with every problem. A file that is not JSON is a failure with what to do.
 */
export declare const readingIn: (rt: Runtime, dir: string, m: Measure, text: TextTrack | undefined) => Promise<{
    elements: Elements;
    problems: Problem[];
    summary: string[];
    labels: LabelCounts;
} | undefined>;
/**
 * The one list of what was not recovered of a described reference: what describe wrote into its directory
 * (unrecovered.json), then what the reader appended in elements.json. Empty when neither is there.
 */
export declare const unrecoveredIn: (rt: Runtime, dir: string, elements?: Elements) => Promise<Unrecovered[]>;
export declare const elementsCommands: Commands;
