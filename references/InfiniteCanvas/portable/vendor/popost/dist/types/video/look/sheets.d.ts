/**
 * Contact sheets of a video: runs of its frames laid out in one picture, each frame with its time under it, so that
 * whoever looks sees an effect across its frames rather than a few moments of a shot. One pass of ffmpeg decodes every
 * frame any sheet needs, picked by number (the measurement's numbering, as extractFrame counts) at the size of a tile;
 * each sheet is drawn as its frames arrive and written as a JPEG once its last frame is in, so memory holds the sheets
 * being drawn, never the decoded video. Frames the caller wants as they are (the frame around the content reads a few
 * a second) come out of the same pass.
 */
import type { Runtime } from '../../runtime';
import type { FootageColour } from '../media/footage';
import type { Probe } from '../types';
export { pickExpression } from '../media/selection';
/** One sheet to draw: where it goes (relative to the output directory) and the frames it shows, in order. */
export interface SheetSpec {
    file: string;
    frames: number[];
    /** Frame ranges (first, last; inclusive) inside a measured transition: their times are written on an orange band. */
    marked?: readonly (readonly [number, number])[];
}
/** A sheet as written: its file, its frames with their times (seconds), and its grid. */
export interface SheetResult {
    file: string;
    frames: number[];
    seconds: number[];
    columns: number;
    rows: number;
    width: number;
    height: number;
}
export interface SheetOptions {
    /** Width of one frame in pixels; the height keeps the video's proportions (thumbSize). */
    width: number;
    outDir: string;
    /** Seconds written under a frame (default: its number over the video's rate). */
    secondsOf?: (frame: number) => number;
    /** Frames to hand back as they are (rgb24 at the tile size), decoded in the same pass. */
    keep?: readonly number[];
    probe?: Probe;
    colour?: FootageColour;
}
export interface SheetsWritten {
    sheets: SheetResult[];
    /** The frames asked for with keep, by number, and their size. */
    kept: Map<number, Uint8Array>;
    size: {
        width: number;
        height: number;
    };
}
/** Rows and columns for n tiles of a given width: as few rows as the widest sheet allows, the tiles spread evenly over them. */
export declare const gridOf: (n: number, tileWidth: number) => {
    columns: number;
    rows: number;
};
/** The time written under a frame: seconds to a hundredth, as "12.34s". */
export declare const timeLabel: (seconds: number) => string;
/**
 * The JPEG quality of every picture written for an agent to look at (sheets here, look's moments and pairs). An agent
 * sends each picture it opens to its model, over the user's connection: q 5 is a quarter fewer bytes than q 3 at the
 * same look (SSIM 0.99 on describe's sheets), full colour resolution kept for coloured text.
 */
export declare const LOOK_JPEG: readonly ["-q:v", "5"];
/**
 * The most pixels a picture to look at keeps: about what a model looks at without scaling it down (Claude about
 * 1.15 megapixels; GPT models scale the short side to 768). A taller sheet (a transition of many frames) is written
 * scaled down to it: the pixels above it would be sent and thrown away.
 */
export declare const LOOK_MAX_PIXELS = 1150000;
/** A sheet's size as written: the drawn size, scaled down to LOOK_MAX_PIXELS when it is larger (even sides). */
export declare const lookSize: (width: number, height: number) => {
    width: number;
    height: number;
};
/** Writes every sheet into outDir in one decoding pass; returns them with their frames and times, and the frames kept. */
export declare const writeSheets: (rt: Runtime, video: string, specs: readonly SheetSpec[], o: SheetOptions) => Promise<SheetsWritten>;
