/**
 * Renders a project directory: a video (frames piped from Chrome into one ffmpeg process, audio mixed in the same
 * process), one frame as PNG, or a session that keeps a page open for many frames.
 */
import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
import { type ImageFormat } from './session';
import { type PictureUnit } from './units';
export { checkLayout } from './layout';
export interface RenderVideoOptions {
    source?: unknown;
    outputFps?: number;
    bitrate?: number;
    audioEnabled?: boolean;
    /** The project directory and the output file, as the user typed them (against rt.cwd). */
    projectDir: string;
    out: string;
    scale?: number;
    /** First frame (default 0) and end frame, exclusive (default: the video's length). */
    from?: number;
    to?: number;
    crf?: number;
    /** Threads of the encoder (and of ffmpeg's inputs); absent: the CPU budget's. See EncodeJob.threads. */
    encoderThreads?: number;
    onProgress?: (frame: number, total: number) => void;
    /**
     * Screenshot format piped to ffmpeg. Default png: measured as fast as JPEG at quality 92 (3.9 vs 3.7 ms per frame at
     * 180x320, 18.2 vs 18.8 at 540x960) and lossless, where the JPEG route lost 39.5 dB / 42.7 dB PSNR against it.
     */
    image?: ImageFormat;
    /**
     * Pages (each its own Chrome) that draw frames side by side. A frame is a pure function of its number, so the
     * video is the same for any count. Default: POPOST_RENDER_PAGES, or by the size of the job (pagesFor).
     */
    pages?: number;
    /** false: a screenshot of every frame, also where the picture does not change (to check the reuse against). */
    reuse?: boolean;
}
export interface RenderVideoResult {
    frames: number;
    width: number;
    height: number;
    fps: number;
    ms: number;
    /** Pages that drew, and how many frames were a screenshot returned again because the picture had not changed. */
    pages: number;
    reused: number;
    /** What the finished sound lacks, for the answer (warnings): the music ending before the video. Whole renders with sound only. */
    problems: Problem[];
    /**
     * A whole render's chunks (render/chunked.ts), how many were copied from the render before and, when any was, the
     * shots (segment ids) the drawn ones show: the ones a review after a fix opens again.
     */
    chunks?: {
        total: number;
        reused: number;
        drawnShots?: string[];
    };
    /** A whole render: its shots and transitions with the state of each one's picture (render/units.ts), for the record of reviews, and its windows that show a person. */
    units?: PictureUnit[];
    /** Windows that must say more of what they show (render/window-units.ts): such a render is not delivered. */
    unplaced?: string[];
    /** A whole render: what was removed of the frame cache once the video was written (cache/frames.ts). */
    framesFreedBytes?: number;
}
/** A frame or a range that the video does not have: the caller asked for it, so the message says what it has. */
export declare class RenderRangeError extends Error {
    name: string;
}
export declare const MAX_PAGES = 4;
/**
 * How many pages draw a job of this size. Asked for (opts.pages or POPOST_RENDER_PAGES): that many, at most 8 and at
 * most one per frame. Otherwise one page per WORK_PER_PAGE, at most MAX_PAGES and a quarter of the CPU budget (one
 * page below eight processors): a page is a whole Chrome that draws in software, and the encoder needs processors too. Measured on 8 busy cores at
 * 1280x720 with video bases: 52 ms per frame with one page, 34 with two, 40 with four.
 */
export declare const pagesFor: (rt: Runtime, job: {
    frames: number;
    width: number;
    height: number;
    pages?: number;
}) => number;
export declare const renderVideo: (rt: Runtime, opts: RenderVideoOptions) => Promise<RenderVideoResult>;
export interface Renderer {
    width: number;
    height: number;
    frames: number;
    /** PNG of frame n. */
    /** PNG unless asked for JPEG (LOOK_JPEG_QUALITY): a frame to look at, about a fifth of the bytes. */
    frame(n: number, format?: ImageFormat): Promise<Buffer>;
    close(): Promise<void>;
}
/** Keeps one page open for many frames. Every frame is a screenshot of its own unless opts.reuse is true. */
export declare const openRenderer: (rt: Runtime, projectDir: string, opts?: {
    scale?: number;
    reuse?: boolean;
    lazyScenes?: boolean;
}) => Promise<Renderer>;
/**
 * The quality of a frame written as JPEG to be looked at. Every picture an agent opens is sent to its model, so a
 * frame to look at is a JPEG (a fifth to a tenth of the PNG's bytes, the same picture to the eye); a PNG stays for
 * exact pixels.
 */
export declare const LOOK_JPEG_QUALITY = 85;
/** JPEG for a file named .jpg or .jpeg, else PNG. */
export declare const frameFormatOf: (file: string) => ImageFormat;
/**
 * The scale of a frame to look at when none was asked for: the canvas drawn at most at LOOK_MAX_PIXELS (a model scales
 * a larger picture down after it was sent). 1 for a canvas within it, and when video.json cannot be read (the
 * renderer then says what is wrong with the project).
 */
export declare const lookScale: (rt: Runtime, projectDir: string) => Promise<number>;
/** The file of frame n in a directory of frames: f000045.png (or .jpg), so that names sort as the frames do. */
export declare const frameFileName: (n: number, format?: ImageFormat) => string;
/**
 * Several frames of the project, drawn in one browser session (one page load instead of one a frame) into outDir as
 * frameFileName(n), in frame order, each frame once. The page is a pure function of the frame number, so a frame
 * reached by jumping is the one a render draws. A frame the video does not have stops it before anything is drawn.
 */
export declare const renderFrames: (rt: Runtime, opts: {
    projectDir: string;
    frames: readonly number[];
    outDir: string;
    scale?: number;
    format?: ImageFormat;
}) => Promise<{
    width: number;
    height: number;
    files: {
        frame: number;
        out: string;
    }[];
}>;
/** Writes one frame: JPEG for an out named .jpg or .jpeg, else PNG. projectDir and out: as the user typed them (against rt.cwd). */
export declare const renderFrame: (rt: Runtime, opts: {
    projectDir: string;
    frame: number;
    out: string;
    scale?: number;
}) => Promise<{
    width: number;
    height: number;
}>;
