/**
 * Spans placed by a line a clip says ("beat", or "line" and "of"; types.ts Span), turned into spans placed by a segment
 * once the lengths are settled (timeline/follow.ts). A line is where the play of the clip that says it shows it: a
 * segment's footage or a window, through its "in" and speed as footage is mapped (types.ts header), from the first
 * frame it is heard to the last, minus lead and plus hold. "beat" finds the line in whichever clip says it, in the
 * first play that shows it; "line" with "of" is the n-th line of the clip that segment or window plays. A line that was
 * not heard is placed at the slot it was asked for, and one warning says so. A caption never runs into the next one.
 */
import type { FootageInfo, Problem, Project, ResolvedSaid, Span } from '../types';
import type { SaidTable } from './follow';
export declare const isLineSpan: (s: Span | undefined) => boolean;
/** Whether any item, cue or sound of the project is placed by a line. */
export declare const hasLineSpans: (project: Project) => boolean;
/** Every heard line of the clips where a play shows it, in timeline frames, in a project whose lengths are settled. */
export declare const heardLines: (project: Project, footage: Readonly<Record<string, FootageInfo>>, said: SaidTable) => ResolvedSaid[];
/** Every line span of a project whose lengths are settled, as a span of a segment. footage: the clips' rates. */
export declare const placeLines: (project: Project, o: {
    footage: Readonly<Record<string, FootageInfo>>;
    said: SaidTable;
}) => {
    project: Project;
    problems: Problem[];
};
