import type { Runtime } from '../../runtime';
import type { FootageFacts, SpeechBasis } from '../types';
/** How the source's YUV values are to be read: the matrix and the range of its colour tags. */
export interface FootageColour {
    matrix: 'bt709' | 'bt601' | 'bt2020';
    range: 'tv' | 'pc';
}
/**
 * The colour matrix and range of the first video stream, from ffmpeg's description of it, e.g.
 * "yuv420p(tv, bt709, progressive)" or "yuvj420p(pc, bt470bg/unknown/unknown)". An untagged source is read as BT.709
 * when it is HD (either side at least 720 pixels) and as BT.601 below, as players do; ffmpeg alone would read every
 * untagged source as BT.601, which moves saturated colours of HD footage by up to about 20 levels.
 */
export declare const colourOf: (stderr: string, width: number, height: number) => FootageColour;
/** Size, rate, exact frame count, sound and colour of a video file. Throws an FfmpegError when it is not a video ffmpeg reads. */
export declare const readFootage: (rt: Runtime, file: string, options?: {
    strictSpeechRoot?: string;
}) => Promise<{
    facts: FootageFacts;
    colour: FootageColour;
    native: boolean;
}>;
/**
 * When a person speaks in a clip made with speech, from its receipt beside it (<file>.speech.json, generate/speech.ts),
 * and on what basis: the measured stretches of speech when the clip as it is now was transcribed (sound/speech-check.ts;
 * a measurement of other bytes, made before the clip was made again, does not count), else the slot of every line, or
 * the whole clip for a receipt without lines. undefined for a clip without a receipt.
 */
export declare const speechReading: (rt: Runtime, file: string, seconds: number) => Promise<{
    spans: [number, number][];
    basis: SpeechBasis;
} | undefined>;
/** The spans of speechReading: what the mix and the narration read. */
export declare const speechSpans: (rt: Runtime, file: string, seconds: number) => Promise<[number, number][] | undefined>;
/** Bumped whenever the pictures an extraction writes would change, so that old caches are not reused. */
export declare const EXTRACT_VERSION = 2;
export interface ExtractJob {
    /** Absolute path of the video. */
    file: string;
    /** Absolute cache directory of this file at this size. */
    dir: string;
    /** Source frames needed, ascending. */
    frames: readonly number[];
    width: number;
    height: number;
    colour: FootageColour;
}
/**
 * Writes the pictures of the needed frames that the cache directory does not have yet: one ffmpeg pass over the range
 * of the missing frames, decoded in order (frame numbers are the source's own, 0-based). Pictures are written to a
 * temporary directory and moved into place, so a picture in the cache is always complete.
 */
export declare const extractFrames: (rt: Runtime, job: ExtractJob) => Promise<{
    extracted: number;
    reused: number;
}>;
/** Bumped whenever the pictures an interpolation writes would change (its filter or settings), so that old caches are not reused. */
export declare const INTERPOLATE_VERSION = 1;
/** The interpolated pictures of one use (resample 'interpolate', header of types.ts): picture j at source position in + j * fps * speed / canvasFps. */
export interface InterpolateJob {
    file: string;
    dir: string;
    in: number;
    speed: number;
    canvasFps: number;
    /** How many of the first pictures are made: 0 .. count-1. */
    count: number;
    width: number;
    height: number;
    colour: FootageColour;
    /** The source's own size, rate and frame count. */
    source: {
        width: number;
        height: number;
        fps: number;
        frames: number;
    };
}
/**
 * Writes the pictures 0 .. count-1 of an interpolated use into its cache directory, unless all are there already: one
 * ffmpeg pass from "in", into a temporary directory, moved into place. When the interpolator gives fewer pictures than
 * asked (it stops a little early at the very end of some files), the last one it gave stands for the rest: they lie
 * on the source's last frames.
 */
export declare const interpolateFrames: (rt: Runtime, job: InterpolateJob) => Promise<{
    extracted: number;
    reused: number;
}>;
