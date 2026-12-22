import type { Runtime } from '../runtime';
/** How many times a download is tried in all. */
export declare const DOWNLOAD_TRIES = 3;
/** The pauses before the second and the third try. */
export declare const DOWNLOAD_PAUSES_MS: readonly number[];
/** How long one try may take, to the last byte. */
export declare const DOWNLOAD_TRY_MS = 120000;
export interface PaidDownload {
    /** What is downloaded, as a message names it: "the music". */
    readonly what: string;
    /** The last sentence of the error: what the user can do now. */
    readonly again: string;
    /** The largest answer taken, in bytes. */
    readonly maxBytes: number;
    /** How long one try may take, in ms (DOWNLOAD_TRY_MS). */
    readonly tryMs?: number;
}
/** The bytes at the signed `url`, tried again after a failure on the way; see the file header. */
export declare const downloadPaid: (rt: Runtime, url: string, o: PaidDownload) => Promise<Uint8Array>;
