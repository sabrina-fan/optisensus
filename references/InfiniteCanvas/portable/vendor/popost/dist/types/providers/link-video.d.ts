import type { Runtime } from '../runtime';
import { type PopostClient } from './api';
/** The server keeps source videos up to this size. */
export declare const MAX_VIDEO_BYTES: number;
export interface SavedVideo {
    readonly file: string;
    readonly path: string;
    readonly mimeType: string;
    readonly sha256: string;
    readonly bytes: number;
}
export type VideoOutcome = {
    readonly saved: SavedVideo;
} | {
    readonly missing: {
        readonly code: string;
        readonly error: string;
    };
}
/** the caller may not fetch videos (the web Agent): nothing to report */
 | {
    readonly skipped: true;
};
/** MP4 / QuickTime / WebM from the first bytes; `claimed` only decides between MP4 and QuickTime without an `ftyp` box. */
export declare const sniffVideoMime: (head: Uint8Array, claimed: string) => string | null;
/** Downloads the video of a parsed video post into `outDir`. `retry` is what the user is told to do about a failed download. */
export declare const downloadVideo: (rt: Runtime, client: PopostClient, inspirationId: string, outDir: string, retry: string) => Promise<VideoOutcome>;
