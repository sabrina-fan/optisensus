/**
 * Video footage as pictures: which source frame a use of a video material shows at project frame n, the file name of
 * that frame's picture, and every frame the timeline shows (what the build step extracts). A use with resample
 * 'interpolate' shows pictures of its own sequence instead, one per project frame (header of types.ts). DOM-free and
 * pure: the page runtime, the build step, check and the tests share it, so they agree on every frame.
 */
import type { Resolved, ResolvedFootage, ResolvedPlay } from '../types';
/** File names of lossless frame pictures: the source frame with at least this many digits, then ".png". */
export declare const FRAME_DIGITS = 6;
/**
 * The source frame shown at project frame n (the mapping in the header of types.ts): with i = n - play.start,
 * in + round(i * fps * speed / canvasFps), clamped to the source's last frame; "in" for i <= 0.
 */
export declare const sourceFrame: (play: Pick<ResolvedPlay, "start" | "in" | "speed">, source: Pick<ResolvedFootage, "fps" | "frames">, canvasFps: number, n: number) => number;
/**
 * The exact source position a use shows at frame n: in + max(0, i) * fps * speed / canvasFps, clamped to the last
 * frame, for resample 'interpolate'; the source frame of the mapping for 'nearest'. An overlay indexes what it follows
 * by it, so a mark stands still when the picture repeats and glides with an interpolated one.
 */
export declare const sourcePosition: (play: Pick<ResolvedPlay, "start" | "in" | "speed" | "resample">, source: Pick<ResolvedFootage, "fps" | "frames">, canvasFps: number, n: number) => number;
/** The key of an interpolated use's sequence among its footage's: uses with the same in and speed share the pictures. */
export declare const sequenceKey: (play: Pick<ResolvedPlay, "in" | "speed">) => string;
/**
 * L of the header: how many pictures an interpolated use has, one per project frame from its start up to the last one
 * whose position is still inside the source. The small tolerance keeps a position that lands on the last frame inside.
 */
export declare const sequenceLength: (play: Pick<ResolvedPlay, "in" | "speed">, source: Pick<ResolvedFootage, "fps" | "frames">, canvasFps: number) => number;
/** Picture j of an interpolated use at frame n: i clamped to 0 .. L-1. */
export declare const sequenceIndex: (play: Pick<ResolvedPlay, "start" | "in" | "speed">, source: Pick<ResolvedFootage, "fps" | "frames">, canvasFps: number, n: number) => number;
/** The picture of a source frame, relative to the project directory. */
export declare const framePath: (dir: string, frame: number) => string;
/** The URL of the picture a play shows at frame n, or undefined when its pictures have not been made (no dir). */
export declare const frameUrl: (r: Resolved, play: ResolvedPlay, n: number) => string | undefined;
/** Every play of the timeline with the frames on which it is visible: a base on its whole visible range, an item on start .. end-1. */
export declare const playsOf: (r: Resolved) => {
    play: ResolvedPlay;
    first: number;
    last: number;
}[];
/** The source frames each video material's 'nearest' uses show somewhere on the timeline, ascending: exactly what has to be extracted. */
export declare const usedFrames: (r: Resolved) => Map<string, number[]>;
/** One interpolated sequence the timeline shows: its material, its key, a use it is made for and how many of its first pictures are shown. */
export interface UsedSequence {
    material: string;
    key: string;
    play: ResolvedPlay;
    count: number;
}
/** The interpolated sequences the timeline shows, each with the number of its first pictures it needs (the build step makes those). */
export declare const usedSequences: (r: Resolved) => UsedSequence[];
/**
 * How a 'nearest' use paces its source over project frames first .. last, up to where its source runs out: frames
 * counted, repeats (frames that show the same source frame as the frame before), skips (source frames never shown
 * between two frames) and whether the pace is even (every source frame held as long and every step as long: 15 fps on
 * a 30 fps canvas is even, 24 fps is not). An uneven pace is what stutters on steady motion.
 */
export interface Cadence {
    frames: number;
    repeats: number;
    skips: number;
    even: boolean;
}
export declare const cadenceOf: (play: Pick<ResolvedPlay, "start" | "in" | "speed">, source: Pick<ResolvedFootage, "fps" | "frames">, canvasFps: number, first: number, last: number) => Cadence;
