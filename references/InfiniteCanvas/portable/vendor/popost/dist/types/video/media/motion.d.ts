/**
 * How much a stretch of a clip moves, read cheaply: its frames decoded as small gray thumbnails, and the mean absolute
 * difference between each frame and the one before. Check asks it only for a use whose frame rate makes it repeat or
 * skip frames unevenly, to tell a shot that moves (where that stutters) from one that holds still (where it does not).
 */
import type { Runtime } from '../../runtime';
import type { FootageColour } from './footage';
/** Width of the thumbnails: enough to see an object or a camera move, small enough to decode a clip in a fraction of a second. */
export declare const MOTION_WIDTH = 64;
/**
 * Levels (0..255) of mean absolute difference between neighbouring thumbnails from which a step counts as motion.
 * Measured at 64 px wide: a still picture encoded with x264 stays at 0; a slow push in of 0.15% a frame gives about
 * 0.5; a talking head 0.4 to 1; an object dragged across a room 0.8 to 1.6.
 */
export declare const MOVING_LEVEL = 0.25;
/** The differences between neighbouring frames, in levels, in order. */
export declare const frameSteps: (frames: readonly Uint8Array[]) => number[];
/** The q-quantile of a list (q from 0 to 1), the lower neighbour; 0 for an empty list. */
export declare const quantile: (values: readonly number[], q: number) => number;
/**
 * The motion of source frames from .. from+count-1 of a clip: the step difference that a quarter of its steps reach or
 * pass (so a stretch that moves for a quarter of its length counts as moving).
 */
export declare const clipMotion: (rt: Runtime, file: string, from: number, count: number, colour?: FootageColour) => Promise<number>;
