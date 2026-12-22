import type { Runtime } from '../../runtime';
import { type OnStage } from '../progress';
import type { Transcriber, Transcript } from '../speech/types';
import { type CaptionContrast } from './contrast';
import type { TextReader, TextTrack } from '../text/types';
import type { Resolved } from '../types';
/** Where the transcript of the last readback is kept, in the project. */
export declare const TRANSCRIPT_CACHE = "readback.transcript.json";
/** Frames read first, spread over the video, to see how much text a frame holds before the rest is read. */
export declare const FIRST_LOOK = 8;
export declare const textFactor: (linesPerFrame: number) => number;
/** About how long readback takes, in seconds, to ten. */
export declare const readbackEstimate: (o: {
    frames: number;
    soundSeconds: number;
    cpus: number;
    together: boolean;
    text?: number;
}) => number;
/** Whether the project keeps a transcript of this sound (the render's WAV as the transcribers hear it): hearing it again is free. */
export declare const keptFor: (rt: Runtime, dir: string, language?: string) => (wav: Uint8Array, fps: number) => Promise<boolean>;
/** The render's sound as the transcriber hears it, and its transcript: the kept one when the sound is the same. */
export declare const hear: (rt: Runtime, o: {
    video: string;
    cacheFile: string;
    transcriber: Transcriber;
    language?: string;
    onStage?: OnStage;
}) => Promise<{
    transcript?: Transcript;
    reused: boolean;
}>;
/**
 * A reader that reads FIRST_LOOK frames spread over its first list before the rest, and says how much text they held;
 * the samples are the same as reading the list at once (each frame is read on its own).
 */
export declare const lookingFirst: (reader: TextReader, onFirst: (linesPerFrame: number) => void) => TextReader;
export interface ReadbackRun {
    text: TextTrack;
    transcript?: Transcript;
    /** Every caption against what is behind it, per shot (contrast.ts). */
    contrast: CaptionContrast[];
    /**
     * What was done: the frames read and how many frames a reading stands for, how many of them had the bytes of a frame
     * the last readback read (their lines were taken from it), whether the transcript was the kept one, seconds of each part.
     */
    took: {
        frames: number;
        step: number;
        textReused: number;
        transcriptReused?: boolean;
        seconds: {
            text: number;
            speech?: number;
            contrast: number;
        };
        expected: number;
    };
}
/** Reads and hears a render for readback, side by side when the CPU budget has room; progress on o.write. */
export declare const runReadback: (rt: Runtime, o: {
    dir: string;
    video: string;
    resolved: Resolved;
    reader: TextReader;
    transcriber?: Transcriber;
    language?: string;
    write?: (line: string) => void;
    everyMs?: number;
}) => Promise<ReadbackRun>;
