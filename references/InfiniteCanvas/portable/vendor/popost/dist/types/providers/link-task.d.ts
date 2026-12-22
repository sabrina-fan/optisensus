/**
 * Parse-link tasks of the popost.ai platform (`POST /links/parse`, `GET /links/parse?id=`): reading a task out of an
 * answer defensively, and waiting for it. Nothing here writes files or decides what to print.
 */
import type { Runtime } from '../runtime';
import type { PopostClient } from './api';
import { type JsonRecord } from './base';
import { PopostApiError } from './errors';
export declare const POLL_INTERVAL_MS = 2000;
/** Consecutive failed polls (network, 5xx) after which waiting stops; the task may still finish on the platform. */
export declare const MAX_POLL_FAILURES = 5;
/** A rate-limited poll waits as long as the platform says (this much when it does not say), at most the maximum. */
export declare const RATE_LIMIT_WAIT_MS = 10000;
export declare const RATE_LIMIT_WAIT_MAX_MS = 60000;
export declare const TASK_ID: RegExp;
declare const STATUSES: readonly ["pending", "running", "succeeded", "failed"];
export type LinkStatus = (typeof STATUSES)[number];
export interface LinkTask {
    readonly id: string;
    readonly status: LinkStatus;
    /** `false`: the link was already in the library and was reused; `null`: the answer did not say. */
    readonly created: boolean | null;
    /** Net credits charged right now (0 after a refund or when reused); `null`: the answer did not say. */
    readonly chargedCredits: number | null;
    readonly post: JsonRecord | null;
    readonly error: {
        readonly code: string | null;
        readonly message: string | null;
    } | null;
}
/** The `task` of an answer's `data`, or `null` when it has no usable id or status. Other fields are read only if well-formed. */
export declare const taskOf: (data: unknown) => LinkTask | null;
/** `GET /links/parse?id=`; the task of the answer must be the one asked for. */
export declare const fetchTask: (client: PopostClient, id: string, timeoutSec?: number) => Promise<LinkTask>;
export type WaitResult = {
    readonly kind: 'done';
    readonly task: LinkTask;
} | {
    readonly kind: 'timeout';
    readonly task: LinkTask | null;
} | {
    readonly kind: 'gave-up';
    readonly task: LinkTask | null;
    readonly error: PopostApiError;
};
/**
 * Polls until the task succeeded or failed, `timeoutSec` has passed, or too many polls in a row failed. `first` is the
 * task the POST returned: it is checked before anything is polled and the first poll comes one interval later; without
 * it (`link status`) the first poll is at once. A rate-limited poll backs off for as long as the platform asks and does
 * not count as a failure. The clock and the waiting come from the runtime. A final answer that is not transient (bad
 * key, unknown id, ...) is thrown to the caller.
 */
export declare const waitForTask: (rt: Runtime, client: PopostClient, id: string, first: LinkTask | null, timeoutSec: number) => Promise<WaitResult>;
export {};
