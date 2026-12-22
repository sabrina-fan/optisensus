/**
 * Decoding a video into raw thumbnails with ffmpeg: every frame (or every k-th, or at a set rate) scaled to a small
 * width, as gray8 or rgb24 bytes, one Uint8Array per frame. The measurement works on these; nothing else decodes video.
 */
import type { Runtime } from '../../runtime';
import type { Probe } from '../types';
import type { FootageColour } from './footage';
/** Refuse to decode more than this many bytes of frames: about 600 MB. */
export declare const MAX_DECODE_BYTES: number;
export interface DecodeOptions {
    /** Width of the decoded frames in pixels; the height keeps the proportions, rounded to an even number. */
    width: number;
    /** true: one byte per pixel (gray8). false: three (rgb24). */
    gray: boolean;
    /** Resample to this rate with ffmpeg's fps filter. Absent: every source frame is kept (or every 'every'-th). */
    fps?: number;
    /** Keep only every k-th source frame (counted from startFrame), so decoded frame i is source frame startFrame + i * k. */
    every?: number;
    /** First source frame to decode (0-based). */
    startFrame?: number;
    /** How many source frames to read from startFrame (before 'every' or 'fps' thins them out). */
    frameCount?: number;
    /** The file's probe, when the caller already has it (saves one pass over the file). */
    probe?: Probe;
    /** Override of MAX_DECODE_BYTES. */
    maxBytes?: number;
    /** How to read the source's YUV (matrix and range), when the caller already knows it (readColour). */
    colour?: FootageColour;
}
export interface Decoded {
    width: number;
    height: number;
    /** Rate of the decoded frames: the source rate, the source rate divided by 'every', or 'fps'. */
    fps: number;
    frames: Uint8Array[];
}
/** Output size for a source size and a requested width: the height in proportion, both rounded to even numbers. */
export declare const thumbSize: (srcW: number, srcH: number, width: number) => {
    width: number;
    height: number;
};
/** The matrix and range to read a video's YUV with: its colour tags, or BT.709 for an untagged HD source (colourOf). */
export declare const readColour: (rt: Runtime, file: string, p: Probe) => Promise<FootageColour>;
/** Source frame count: probe's count, or duration x rate when probe could not count (ffmpeg 7 prints no frame= line for a stream copy). */
export declare const sourceFrames: (p: Probe) => number;
/**
 * Decodes a video to raw thumbnails. Every source frame is kept unless 'every' or 'fps' is given (-fps_mode
 * passthrough, so no frame is duplicated or dropped to make a constant rate). Throws before decoding when the frames
 * would take more than about 600 MB.
 */
export declare const decodeFrames: (rt: Runtime, file: string, opts: DecodeOptions) => Promise<Decoded>;
/** Writes source frame 'frame' (0-based) of a video as a PNG or JPEG (by the extension of 'out'), optionally scaled to a width. */
export declare const extractFrame: (rt: Runtime, file: string, frame: number, out: string, width?: number) => Promise<void>;
/**
 * The same pictures as extractFrame, decoded together in source-frame order. Repeated or unsorted requests retain
 * their frame identity through the returned map. No timestamp seek, rate conversion or quality change is used.
 * The caller owns outDir; a missing requested frame is an error, never silently relabelled as another frame.
 */
export declare const extractFrames: (rt: Runtime, file: string, frames: readonly number[], outDir: string, width?: number) => Promise<Map<number, string>>;
