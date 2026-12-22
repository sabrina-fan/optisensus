/**
 * The opening an overlay leaves over its footage, checked like a window (check-window.ts). A segment that plays a clip
 * full frame and draws over it a scene that paints all but a rectangle shows the clip through that rectangle only:
 * a window the tools did not know of, since video.json says only "footage with an overlay". The opening is measured
 * from the overlay at a few moments (render/openings.ts); a declared one (Overlay.opening) stands in when nothing can
 * measure it, and is held against what was measured. Check says how much of the clip the opening hides, on which
 * sides, at which moments, and names the sheet that shows it (frame --item, render/window-sheet.ts).
 */
import type { Runtime } from '../../runtime';
import type { Box, Problem, Project, Resolved } from '../types';
import { type OpeningAt } from '../render/openings';
import { type Window } from '../timeline/clock';
import { type WindowView } from './window-view';
/** The opening of segment k's overlay at the moments asked for: measured, or declared where it could not be. */
export interface SegmentOpening {
    k: number;
    window: Window;
    scene: string;
    at: OpeningAt[];
    /** The opening the overlay declares (Overlay.opening). */
    declared?: Box;
    /** Why some moments could not be measured (the declared opening stands in for them when there is one). */
    error?: string;
}
/** Whether a segment's overlay frames its footage at the moments known: an opening smaller than the canvas, or none at all. */
export declare const opens: (o: SegmentOpening | undefined) => boolean;
/**
 * The openings of the overlays over picture and footage bases, at frames (segment index -> frames of the video;
 * default: openingMoments, five a segment). root: the project directory, absolute. browser false: what the cache holds.
 */
export declare const overlayOpenings: (rt: Runtime, root: string, project: Project, r: Resolved, o?: {
    browser?: boolean;
    frames?: ReadonlyMap<number, readonly number[]>;
}) => Promise<Map<number, SegmentOpening>>;
/** Whether an opening changes place or size over its moments (the whole canvas counts as a place): a window that moves. */
export declare const openingMoves: (o: SegmentOpening | undefined) => boolean;
/** "37.4, 39.6 and 41.8 s". */
export declare const secondsList: (frames: readonly number[], fps: number) => string;
/** The views of a segment's window through its opening at every moment known (render/openings.ts), in frame order. */
export declare const openingViews: (r: Resolved, o: SegmentOpening, size: {
    width: number;
    height: number;
}) => WindowView[];
/**
 * The problems of the openings: an opening that shows less than 1 - cut of its clip's width or height (or nothing of
 * it) at some moment, with its sides and moments; an opening that is not where the overlay declares it; an overlay
 * that could not be measured and declares nothing. typed: the project directory as the user typed it, for the fix.
 * bySubject: the segments whose base is checked by its subject instead of by how much it hides.
 */
export declare const openingProblems: (r: Resolved, openings: ReadonlyMap<number, SegmentOpening>, sizes: ReadonlyMap<number, {
    width: number;
    height: number;
}>, typed: string, cut: number, bySubject?: ReadonlySet<number>) => Problem[];
