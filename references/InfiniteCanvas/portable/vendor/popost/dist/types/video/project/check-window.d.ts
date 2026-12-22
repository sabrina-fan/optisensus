/**
 * Windows that crop much of their picture: a clip or picture item (or a footage or picture base) with "fit": "cover"
 * in a box of other proportions than its own keeps only part of it (a 16:9 clip in a portrait box keeps less than
 * half its width). Nothing fails, and what the shot is meant to show can be cut off at the box's edge. Check says how much is cut on which sides, and
 * names the sheet that shows the window as it is drawn and the field that moves the crop (focus). An overlay that
 * leaves an opening over its footage makes a window too (check-opening.ts).
 */
import type { Runtime } from '../../runtime';
import type { FootageInfo, Problem, Project, Resolved } from '../types';
import { type Window } from '../timeline/clock';
import { type SegmentOpening } from './check-opening';
import { type SubjectWindow } from './check-subject';
/**
 * More than this share of the picture's width or height cut off by a window is worth a look. A 16:9 clip in a square
 * box keeps 56% of its width, which a centred subject survives; in a 3:4 box it keeps 42%, in a 9:16 box 32%.
 */
export declare const WINDOW_CUT = 0.5;
/** The size of a window's picture: a clip's from what the build read, a picture's read from its file; undefined when unknown. */
export declare const sizeOf: (rt: Runtime, root: string, w: Window, facts: Readonly<Record<string, FootageInfo>>) => Promise<{
    width: number;
    height: number;
} | undefined>;
/**
 * The windows of a timeline as the checks see them (check-subject.ts subjectWindows): with their openings (measured
 * in Chrome unless browser is false, then from what was measured before), their pictures' sizes and the cast their
 * files show. root: the project directory, absolute.
 */
export declare const timelineWindows: (rt: Runtime, root: string, project: Project, r: Resolved, facts: Readonly<Record<string, FootageInfo>>, o?: {
    browser?: boolean;
}) => Promise<{
    windows: SubjectWindow[];
    openings: Map<number, SegmentOpening>;
}>;
/**
 * One warning per cover window (a clip or picture item, or a footage or picture base) that keeps less than
 * 1 - WINDOW_CUT of its picture's width or height; windows that show the same file in the same box the same way (one
 * clip cut into pieces) share it. A base whose overlay leaves an opening over it is checked as that opening instead
 * (check-opening.ts). A window whose use names its subject, or that shows a person of the cast, is checked by its
 * subject instead (check-subject.ts): a cut, a subject far off the middle or tiny, or no subject named. root: the
 * project directory, absolute; typed: as the user typed it, for the command in the fix. A base's camera crops
 * further; this counts its fit only.
 */
export declare const windowProblems: (rt: Runtime, root: string, typed: string, project: Project, r: Resolved, facts: Readonly<Record<string, FootageInfo>>, o?: {
    browser?: boolean;
}) => Promise<Problem[]>;
