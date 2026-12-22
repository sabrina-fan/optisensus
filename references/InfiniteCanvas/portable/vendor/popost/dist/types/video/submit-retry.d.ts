import type { Runtime } from '../runtime';
/** How many times such a request is sent in all. */
export declare const SUBMIT_TRIES = 3;
/** The pause before the second try; each next pause is twice the one before (2 s, then 4 s). */
export declare const SUBMIT_PAUSE_MS = 2000;
/** What the error of the last try ends with. */
export declare const SAFE_AGAIN = "Running the same command again is safe: if the request went through, its key answers it again without a second charge.";
export interface SubmitRetry {
    readonly tries?: number;
    readonly pauseMs?: number;
    /** A refusal that says the request sent before is still being worked on (a later try only). */
    readonly stillWorking?: (error: unknown) => boolean;
}
/** Sends `send` until it answers, while its outcome stays unknown, at most `tries` times; see the file header. */
export declare const sendIdempotent: <T>(rt: Runtime, send: () => Promise<T>, o?: SubmitRetry) => Promise<T>;
