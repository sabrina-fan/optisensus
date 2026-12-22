/**
 * measureCurve: one element in one region over one range of frames, measured on demand at a larger size than the
 * full pass: when it starts and stops changing, how (scale, slide, fade), its direction, overshoot and easing.
 */
import type { Runtime } from '../../runtime';
import type { Box, Direction, Ease } from '../types';
export interface CurveOptions {
    /** Native frames: the element is at rest on startFrame (before) and on endFrame (after). */
    startFrame: number;
    endFrame: number;
    /** Region to look at, fractions of the frame; it should hold the element's whole path. */
    box: Box;
    /** Decode width; default 360 pixels. */
    width?: number;
}
export interface Curve {
    /** First frame that differs from startFrame, and one past the first frame in the final state (native frames). */
    start: number;
    end: number;
    /** end - start: the length to give a motion preset. */
    frames: number;
    overshoot: number;
    ease: Ease | 'instant';
    direction?: Direction;
    kind: 'scale' | 'slide' | 'fade' | 'unknown';
    /** Progress 0..1 of each frame from start - 1 to end - 1. */
    progress: number[];
}
export declare const measureCurve: (rt: Runtime, file: string, opts: CurveOptions) => Promise<Curve>;
