import * as ledger from '../providers/ledger';
import type { Project } from '../core/project';
import { type Job } from './jobs';
/** What `image run` was given that decides whether this run may be a retry. */
export interface RetryCall {
    readonly quoteId?: string;
    readonly idempotencyKey?: string;
}
/** The ledger the job's quotes and runs use (`image` passes it to the provider CLI as `--ledger`). */
export declare const ledgerPathOf: (project: Project) => string;
/**
 * The platform said no and nothing was charged: the ledger records it `ambiguous` all the same, with `charged: false`. A
 * task that failed after it was sent without waiting and whose credits came back (`refunded`) counts the same.
 */
export declare const refusedUncharged: (attempt: ledger.Attempt) => boolean;
/**
 * The idempotency key a run of `job` must carry, or `undefined` for a run that takes none: a first run, or the run of a
 * job whose last attempt never reached the ledger or was refused without a charge. Throws `JobError` for a run that is
 * not allowed: a job whose attempt was charged or is unknown and has no recorded key, an attempt's own quote id, or a
 * key that is not the attempt's.
 */
export declare const submissionKey: (project: Project, job: Job, call: RetryCall) => Promise<string | undefined>;
/** Jobs written before `attemptedQuoteId` existed: when one is quoted again after a run, the quote it was bound to is the attempt's. */
export declare const adoptLegacyAttempt: (job: Job) => void;
/**
 * What the job remembers of a run that did not deliver. `wasAttempted` is the job's mark before this run set it. The run
 * counts only when it left a ledger record that is not an uncharged refusal: that quote becomes the job's attempt. A run
 * refused before anything was sent has no record, and one the platform refused is `charged: false`; both put the job back
 * as it was, so an earlier ambiguous attempt that a retry still needs is neither hidden nor replaced by them.
 */
export declare const recordRun: (project: Project, job: Job, path: string, quoteId: string | undefined, wasAttempted: boolean | undefined) => Promise<void>;
