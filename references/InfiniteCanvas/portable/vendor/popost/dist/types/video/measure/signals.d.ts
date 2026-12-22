/**
 * Per-frame signals of a video's thumbnails, computed once and shared by the boundary detector, the rhythm and the
 * scorer's inputs. Index i compares frame i with frame i - 1 (index 0 holds 0).
 */
import type { Thumbs } from './pixels';
/** Side of the square blocks averaged into the "small" picture used for distances (pixels of the thumbnail). */
export declare const BLOCK = 4;
export interface Signals {
    n: number;
    fps: number;
    /** Block means (rgb, BLOCK x BLOCK pixels each) of every frame: the picture with noise and tiny motion averaged out. */
    small: Float32Array[];
    sw: number;
    sh: number;
    /** Hellinger distance (0..1) of the colour histograms of frame i and frame i - 1. */
    hist: Float32Array;
    /** Mean absolute gray difference to the previous frame, levels. */
    pix: Float32Array;
    /** Share of pixels that changed noticeably since the previous frame. */
    chg: Float32Array;
    /** Share of the 6 x 8 grid's cells in which more than half of the pixels changed. */
    blk: Float32Array;
    /** Share of the 6 x 8 grid's cells in which at least 2% of the pixels changed: how widely a change is spread. */
    spread: Float32Array;
    /** The changed pixels' bounding box, its smaller side as a share of the frame's (0 when nothing changed). */
    extent: Float32Array;
    /** Cut score: 0.6 x hist + 0.4 x min(1, 4 x pix / 255). */
    score: Float32Array;
    luma: Float32Array;
    /** Lowest and highest of the three channel means: near white has a high low, near black a low high. */
    lowCh: Float32Array;
    highCh: Float32Array;
    /** Standard deviation of the gray picture. */
    gstd: Float32Array;
    /** Largest per-channel standard deviation: near 0 for a flat colour. */
    flat: Float32Array;
    /** Mean absolute gradient across (x) and down (y): sharpness. */
    dx: Float32Array;
    dy: Float32Array;
}
export declare const computeSignals: (t: Thumbs) => Signals;
/** Distance of two frames' small pictures, in levels (mean over blocks and channels). */
export declare const dist: (s: Signals, i: number, j: number) => number;
/** Detail (sum of the gradients) of frame i. */
export declare const detail: (s: Signals, i: number) => number;
/** Flat black or white (each channel's mean under 40, or over 215): the colour a fade passes through. A flat cream or
 *  navy card is a shot, not a fade. */
export declare const viaOf: (s: Signals, m: number) => "black" | "white" | undefined;
