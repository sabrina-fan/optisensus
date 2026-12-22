/**
 * The pictures describe writes beside its text, and when a label does not explain them. A label such as "slide cover
 * right 50f" can stand for an effect no standard transition makes (an object that flies across and pulls the next
 * picture in behind a curved edge), and three frames a shot, cut at the boundaries, never show it. So every effect is
 * shown as consecutive frames in one picture: the opening, every shot from just before the change into it to its end,
 * and every change that is not a plain cut frame by frame. A label the frames do not fit is said to be one, and a very
 * short shot that is part of an effect is shown and named with its transition. Pure: look/sheets.ts draws the sheets.
 */
import type { Boundary, Measure } from '../types';
import type { SheetSpec } from '../look/sheets';
/** The opening: its first seconds, so many frames a second. */
export declare const OPENING_SECONDS = 3;
export declare const OPENING_PER_SECOND = 6;
/** A shot's sheet: at most this many frames, from LEAD_IN seconds before the change into it to its last frame. */
export declare const SHOT_FRAMES = 12;
export declare const LEAD_IN = 0.1;
/** A transition's sheet: AROUND seconds either side of its mixed frames; every frame up to EVERY_FRAME, else every second
 *  (or more, so that the sheet holds at most MOST_FRAMES). */
export declare const AROUND = 0.2;
export declare const EVERY_FRAME = 16;
export declare const MOST_FRAMES = 24;
/**
 * A label does not explain the frames when its model leaves a fifth of the change unexplained (the residual of fits.ts;
 * our own and ffmpeg's transitions stay under 0.15, moving content included), a moving edge stands a tenth of the frame
 * apart across its travel (a curved edge, or one a shape leads: a straight one is in one place), or the measurement was
 * unsure. Shaped wipes are read on 48 blocks, whose soft edges leave about a quarter (POOR_REGION); a zoom's scaled blend
 * tries a few scales only (POOR_ZOOM); a switched kind counts the frames no reading explains (POOR_SWITCH).
 */
export declare const POOR_RESIDUAL = 0.2;
export declare const POOR_REGION = 0.3;
export declare const POOR_ZOOM = 0.45;
export declare const POOR_SWITCH = 0.34;
export declare const BENT = 0.1;
/** Whether the label of a transition does not explain its frames (a cut, or a kind without a fit, never). */
export declare const fitsPoorly: (b: Boundary) => boolean;
/** A very short shot: at most this long (seconds). Its ground is flat when its largest colour covers FLAT of it. */
export declare const SHORT_SHOT = 1;
/**
 * Very short shots that belong to the transition after them (shot k to transition k), by index: a shot of at most
 * SHORT_SHOT seconds on a flat ground with a moving element, right before a change that is not a plain cut, is most
 * likely part of one effect that crosses the boundary (a shape that flies in and pulls the next picture behind it),
 * not a designed picture of its own.
 */
export declare const joinedShots: (m: Measure) => Set<number>;
export declare const OPENING_FILE = "opening.jpg";
/** The sheet of shot n (from 1). */
export declare const shotSheetFile: (n: number) => string;
/** The sheet of the transition into shot n (from 1). */
export declare const transitionFile: (n: number) => string;
/** n frames spread evenly from lo to hi (both kept), or every frame when there are no more than n. */
export declare const spreadFrames: (lo: number, hi: number, n: number) => number[];
/** Every frame from lo to hi; every second past EVERY_FRAME, or as many as keep the sheet at MOST_FRAMES. */
export declare const transitionFrames: (lo: number, hi: number) => number[];
export interface PictureSheet extends SheetSpec {
    kind: 'opening' | 'shot' | 'transition';
    /** The shot (from 1) the sheet shows, or the one the transition leads into. */
    shot?: number;
    /** A transition's sheet that starts with the very short shot before it (joinedShots): that shot's number. */
    with?: number;
}
/** The sheets describe writes for a measured video: the opening, one per shot, one per change that is not a plain cut. */
export declare const pictureSheets: (m: Measure) => PictureSheet[];
