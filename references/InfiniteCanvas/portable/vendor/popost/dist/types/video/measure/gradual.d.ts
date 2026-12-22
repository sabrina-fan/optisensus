/**
 * Gradual transitions: "a steady picture A, a ramp, a steady picture B" over windows of about 0.15 to 1.7 seconds.
 * A window qualifies when its two ends are different pictures, the picture holds still just outside it, most of the
 * frame changes, the frames inside move from A to B, and neither a camera move, a change of light nor a hard cut inside a
 * moving shot explains it.
 */
import type { Thumbs } from './pixels';
import type { Signals } from './signals';
export interface Ramp {
    /** Last steady frame before the ramp and first steady frame after it (the window's ends). */
    s: number;
    e: number;
}
/** Share of blocks of the small pictures of frames i and j whose colour moved by more than 10 levels. */
export declare const changedShare: (s: Signals, i: number, j: number) => number;
/** Progress of frame m from picture s (0) to picture e (1), by distance. */
export declare const progressAt: (s: Signals, a: number, b: number, m: number) => number;
/**
 * Same scene under different light: per channel, picture b is a gain and an offset of picture a (residual under 15%
 * of the change). Only asked when both ends have detail; between two flat colours light and a dissolve look alike.
 */
export declare const sameScene: (t: Thumbs, sg: Signals, i: number, j: number) => boolean;
export declare const findRamps: (t: Thumbs, sg: Signals) => Ramp[];
