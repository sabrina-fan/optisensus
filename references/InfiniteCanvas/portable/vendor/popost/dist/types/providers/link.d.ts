import type { Runtime } from '../runtime';
export declare const NOTE_MAX = 2000;
export declare const TIMEOUT_MAX_SEC = 3600;
/** The default wait: as long as the platform lets a parse run (15 minutes) before it fails the task. */
export declare const TIMEOUT_DEFAULT_SEC = 900;
export interface LinkOptions {
    readonly out?: string;
    readonly timeoutSec: number;
    readonly noDownload: boolean;
    /** keep a video post to its cover and text: do not fetch the original video */
    readonly noVideo?: boolean;
    readonly libraryOnly?: boolean;
    readonly config?: string;
}
export interface ParseCall extends LinkOptions {
    readonly url: string;
    readonly note?: string;
    readonly dryRun: boolean;
    readonly confirm?: boolean;
    readonly maxCredits?: number;
}
export interface StatusCall extends LinkOptions {
    readonly taskId: string;
}
/** `popost link parse URL`: creates the task (or joins it), waits, downloads and writes the bundle. */
export declare const parseLink: (rt: Runtime, call: ParseCall) => Promise<number>;
/** `popost link status TASK_ID`: the same wait and download for a task that exists; never creates or charges. */
export declare const linkStatus: (rt: Runtime, call: StatusCall) => Promise<number>;
