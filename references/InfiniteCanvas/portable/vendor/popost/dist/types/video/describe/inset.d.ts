/**
 * A constant frame around the content: a decorated ground with a border, a title strip, or black bars, that every shot
 * (or most of them) shows while the picture inside it changes. A model that is not told re-creates such a video full
 * frame. Read from a few frames of each shot: a pixel belongs to the frame when it keeps its colour from shot to shot;
 * the frame is the bands of such pixels along the edges, and the content is the box inside them, where the pictures
 * change right up to its edges. A shared plain ground behind designed shots is no frame: what changes on it does not
 * fill a rectangle. Nothing is reported unless every one of these facts holds. Captions are drawn over the frame: the
 * pixels of the reader's caption and title lines count as the frame's, or captions on the black under a picture (a
 * new line every shot) stop the bottom band at their rows and no frame is found. Where they sit is reported with it.
 *
 * A frame whose ground moves (an animated backdrop on both sides, the same through the video) has no pixels that keep
 * their colour, and is found the other way round (findMovingInset): the ground changes slowly and smoothly and does
 * not jump where the content cuts, while the content does.
 */
import type { Runtime } from '../../runtime';
import type { TextTrack } from '../text/types';
import type { Box, Measure, Probe } from '../types';
export interface Inset {
    /** 'bars': the ground is black (a picture of other proportions letterboxed); 'frame': a designed ground. */
    kind: 'frame' | 'bars';
    /** Where the content sits, [x, y, width, height]: fractions of the canvas, and canvas pixels. */
    box: Box;
    pixels: Box;
    /** How many shots show the frame, of the shots looked at (those long enough to sample). */
    shots: number;
    of: number;
    /** The ground's main colours, with the share of the frame's pixels each covers. */
    colours: {
        hex: string;
        share: number;
    }[];
    /** Where the caption band sits: on the frame below or above the content, or over it; absent without captions. */
    captions?: 'below' | 'above' | 'over';
    /** Text that stays on the frame through the video (a title strip): the reader's watermark lines outside the box. */
    constantText?: number;
    /** Titles on the frame outside the box (the reader's title lines there), which may change from shot to shot. */
    titles?: number;
    /** The ground moves on its own through the video (an animated backdrop): it changes between samples but not at the content's cuts. */
    moving?: true;
}
/** Where describe writes it, beside measure.json; template save reads it from there. */
export declare const INSET_FILE = "inset.json";
/** Frames of a video sampled for the frame, with their numbers. */
export interface InsetSamples {
    width: number;
    height: number;
    frames: {
        frame: number;
        rgb: Uint8Array;
    }[];
}
/**
 * Which frames are sampled (every every-th from the first) and how wide. describe's pictures are drawn at the same
 * width (about 340 x 190 for 16:9, wide enough to read a caption), so that one pass decodes both (parts.ts).
 */
export declare const insetPlan: (p: Probe) => {
    every: number;
    width: number;
};
/** One pass of ffmpeg over the video: a few frames a second at a small size, in colour. */
export declare const insetSamples: (rt: Runtime, video: string) => Promise<InsetSamples>;
/** The frame around the content, or undefined when the facts do not show one. Needs two shots or more. text: what the reader read, when it did. */
export declare const findInset: (s: InsetSamples, m: Measure, text?: TextTrack) => Inset | undefined;
/**
 * The frame around the content when its ground moves, or undefined. The samples just before and just after each
 * boundary that the samples reach within a second are compared: the content jumps there; a pixel of the ground does
 * not jump more than it changes between two samples inside a shot. The ground is the bands of such pixels along the
 * edges (and the reader's caption and title lines, drawn over it), the content the box inside them, jumping right up
 * to its edges; a good part of the ground must move, and it must hold over most of the cuts.
 */
export declare const findMovingInset: (s: InsetSamples, m: Measure, text?: TextTrack) => Inset | undefined;
/**
 * The frame around the content, whichever way it shows: on a moving ground first (that reading needs a good part of
 * the ground to move, and a slow ground can still pass the constant reading's tolerance along two sides only, with the
 * box too tall), else constant.
 */
export declare const frameOf: (s: InsetSamples, m: Measure, text?: TextTrack) => Inset | undefined;
/**
 * The facts of a frame in one line, and what to do about it: for REFERENCE.md and TEMPLATE.md. total: the reference's
 * shots. A designed frame is drawn once by a scene and the clips go into its box; black bars are space around a
 * picture of other proportions, not a design.
 */
export declare const insetText: (i: Inset, total: number) => string;
