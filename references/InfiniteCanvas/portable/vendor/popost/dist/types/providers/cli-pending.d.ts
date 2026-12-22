import { type BaseImageProvider, type JsonRecord } from './base';
import { type Ctx } from './cli-config';
/** The exit code of a generate whose picture is still being made (the same code the video generator uses). */
export declare const PENDING_EXIT = 4;
/** What the ledger keeps of a task that is being made: enough for a later generate to find it. */
export declare const submittedMeta: (submitted: JsonRecord) => JsonRecord;
/** What a generate answers while the picture is being made (with exit code 4): the task, its charge, the next step. */
export declare const pendingAnswer: (quoteId: string, ledgerPath: string, totalCredits: string | null, sent: JsonRecord, note?: string) => JsonRecord;
/** One look at a task, or, when `wait`, looks every few seconds until it is done or the time is up. */
export declare const lookAt: (ctx: Ctx, prov: BaseImageProvider, taskId: string, wait: boolean, timing: {
    name: string;
    interval?: number;
    timeout?: number;
}) => Promise<{
    status: string;
    data: JsonRecord;
    note?: string;
}>;
/**
 * Settles a task the platform says failed, and reports it: `refunded` (its credits came back: the job may be quoted and
 * run again under a new key) or `failed` (the platform still holds them: nothing is generated again until the account
 * has been checked). Called once per task: the ledger then refuses the quote.
 */
export declare const settleFailure: (ctx: Ctx, ledgerPath: string, quoteId: string, taskId: string, data: JsonRecord) => Promise<never>;
