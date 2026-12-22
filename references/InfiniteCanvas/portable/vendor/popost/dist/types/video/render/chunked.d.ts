/**
 * A whole render in chunks (render/chunks.ts): the chunks whose key the project keeps are copied, the others drawn
 * and kept, and the picture of all of them is put together with the sound in one last ffmpeg run that copies it.
 */
import type { Runtime } from '../../runtime';
import type { Resolved, ResolvedAudio } from '../types';
import type { ImageFormat, Session } from './session';
export interface ChunkedJob {
    sessions: Session[];
    /** The project directory, absolute. */
    root: string;
    image: ImageFormat;
    quality: number;
    crf: number;
    threads?: number;
    /** The sound of the whole video, each src absolute, and whether it is wanted. */
    audio: readonly ResolvedAudio[];
    audioEnabled?: boolean;
    /** The file to write. */
    out: string;
    /** false: every chunk is drawn, in a folder of its own that goes when the render ends (no reuse, or caches off). */
    keep: boolean;
    onProgress?: (frame: number, total: number) => void;
}
/**
 * The shots a set of drawn frame ranges shows, in timeline order: what a review after a fix needs to look at again (the
 * frames of the other shots are the copied chunks, the same pictures as before).
 */
export declare const shotsIn: (r: Resolved, ranges: readonly [number, number][]) => string[];
export interface ChunkedResult {
    /** How many chunks there were, how many were kept ones, and, when some were kept, which shots the drawn ones show. */
    chunks: {
        total: number;
        reused: number;
        drawnShots?: string[];
    };
    /** The key of every frame (frameKey), when the chunks are kept by key: the state of each shot's picture (render/units.ts). */
    keys?: string[];
}
/** Renders the whole video of the pages into job.out in chunks. */
export declare const renderInChunks: (rt: Runtime, job: ChunkedJob) => Promise<ChunkedResult>;
