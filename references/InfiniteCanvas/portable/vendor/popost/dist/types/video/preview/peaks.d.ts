import type { Runtime } from '../../runtime';
/** How many peaks a waveform has, across the whole file: as many as the page drew when it decoded the file itself. */
export declare const PEAK_COUNT = 500;
export declare const PEAKS_DIR = ".cache/peaks";
/** `count` peaks of the blocks, each the largest block of its share of the file, in 0..1 to three places. */
export declare const binPeaks: (blocks: Float32Array, count?: number) => number[];
/** The peaks of a file's first sound (the first channel, as the page read it), or none when it has no sound. */
export declare const soundPeaks: (rt: Runtime, file: string, count?: number) => Promise<number[]>;
/**
 * The peaks of the project's files, one file at a time (a timeline asks for several at once), each measured once:
 * remembered here by path, size and date for the session, and on disk by content hash for the next one.
 */
export declare const createPeaks: (rt: Runtime, projectDir: string) => {
    get: (file: string) => Promise<number[]>;
};
export type Peaks = ReturnType<typeof createPeaks>;
