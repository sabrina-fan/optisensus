/**
 * The one place that finds and runs ffmpeg. The engine needs ffmpeg only (no ffprobe): POPOST_FFMPEG, then PATH.
 */
import type { Runtime } from '../../runtime';
import type { Probe } from '../types';
export declare class FfmpegError extends Error {
    readonly stderr: string;
    constructor(message: string, stderr: string);
}
export declare const ffmpegPath: (rt: Runtime) => string;
export interface RunResult {
    code: number;
    stdout: Uint8Array;
    stderr: string;
}
/**
 * A run's arguments with its threads taken from the CPU budget, so that no ffmpeg sizes its pools by the machine:
 * `-threads` before every input (decoding) and before the output (the encoder, x264 in a render), and the global
 * `-filter_threads` and `-filter_complex_threads` for the filters. A run with no input (`-version`) is left alone,
 * and so is any of these options the caller set itself. Decoding and filtering give the same pictures with any number
 * of threads; an x264 encode does not promise the same bytes for a different count.
 */
export declare const withThreads: (args: readonly string[], cpus: number) => string[];
/**
 * Runs ffmpeg with -hide_banner, threads from the CPU budget (withThreads) and a priority below the CLI's. stdin:
 * bytes to pipe in. Resolves whatever the exit code; see runFfmpegOk.
 *
 * o.lowPriority false: an encoder that drains Chrome's frames (render, capture) runs at the priority of Chrome, which
 * the CLI cannot lower. Below it, the encoder waits whenever Chrome draws: on one processor a render of the showcase
 * took 218 s with the encoder lowered and 53 s with both at the same priority.
 */
export declare const runFfmpeg: (rt: Runtime, args: string[], stdin?: Uint8Array | AsyncIterable<Uint8Array>, onStdout?: (chunk: Uint8Array) => void, o?: {
    lowPriority?: boolean;
}) => Promise<RunResult>;
export declare const runFfmpegOk: (rt: Runtime, args: string[], stdin?: Uint8Array | AsyncIterable<Uint8Array>) => Promise<RunResult>;
/** True when ffmpeg can be run. Tests that need it skip when this is false. Asked once per runtime and ffmpeg path. */
export declare const hasFfmpeg: (rt: Runtime) => Promise<boolean>;
/** Packet presentation time, not container/audio tail length or a variable stream's nominal frame rate. */
export declare const packetClock: (crc: string) => {
    frames: number;
    duration?: number;
    fps?: number;
};
/**
 * Size, frame rate, frame count and duration of a video file. The frame count is exact: the packets of the video
 * stream are listed without decoding (one line each from the framecrc muxer) and counted.
 */
export declare const probe: (rt: Runtime, file: string) => Promise<Probe>;
