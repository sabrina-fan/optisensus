/**
 * Image jobs sent without waiting (`image run --no-wait`): the generation goes out, the run returns while popost.ai makes
 * the picture (exit code 4), and the job remembers which quote is being made (`pending`, status `submitted`). Every later
 * `image run` or `image status` of the job picks that generation up instead of sending anything: the provider CLI reads
 * the task (`pickUp`: it never submits), saves the picture and settles the ledger, and the job follows the ledger.
 *
 * The ledger is the truth: a job is being made while its quote's ledger record says `submitted`, whatever the job file
 * says (a run cut off before the job was saved is found by its bound quote). When the generation ended, the job takes
 * the end the ledger records: `consumed` makes it `generated`; `refunded` (the task failed and its credits came back)
 * opens it again as an uncharged refusal does; `failed` (the platform still holds the credits) and an unsaved picture
 * close it as a charged run does (retry.ts).
 */
import type { Project } from '../core/project';
import type { CliOutcome } from '../providers/cli';
import { type Job } from './jobs';
/** What the job keeps of its generation that is being made. */
export interface PendingRun {
    readonly quoteId: string;
    readonly taskId?: string;
    /** The platform's task id, as the pending answer names it. */
    readonly task?: string;
    /** The job's attempt mark before this run set it (retry.ts recordRun). */
    readonly wasAttempted?: boolean;
}
/**
 * The quote whose generation is being made for `job`, or `null`. A job whose note names a quote that has ended since (it
 * was picked up some other way, or the job was not saved after the pickup) takes that end first.
 */
export declare const pendingQuote: (project: Project, job: Job, path: string) => Promise<string | null>;
/** The job after a run whose generation is being made: status `submitted`, the quote and task it waits for. */
export declare const markPending: (project: Project, job: Job, path: string, quoteId: string, outcome: CliOutcome, wasAttempted: boolean | undefined) => Promise<void>;
/**
 * The job after a pickup (or after finding that its generation ended): it follows what the ledger now says of `quoteId`.
 * `outcome` is the pickup's answer when there was one: its materials are the picture's place.
 */
export declare const followLedger: (project: Project, job: Job, path: string, quoteId: string, outcome: CliOutcome | null) => Promise<void>;
/** What to run next while a job's picture is being made, said with the image commands. */
export declare const pendingNext: (dir: string, id: string) => string;
/** A job whose picture is being made is not quoted again or replaced: it is picked up first. */
export declare const beingMade: (dir: string, id: string, quoteId: string, asked: "quote" | "prepare") => string;
