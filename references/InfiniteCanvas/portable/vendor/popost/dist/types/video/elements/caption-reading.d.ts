import type { Problem, Project } from '../types';
import type { ReadingFacts } from './findings';
/** What the reading's captions say of a fill: marked words in the shots with a highlight, and captionReveal. */
export declare const captionFillProblems: (rf: ReadingFacts, fill: {
    captions?: unknown;
    captionReveal?: unknown;
}) => Problem[];
/** The same for a project (video check), from its caption tracks, when the record says the shots' segments. */
export declare const captionProjectProblems: (rf: ReadingFacts, project: Project) => Problem[];
