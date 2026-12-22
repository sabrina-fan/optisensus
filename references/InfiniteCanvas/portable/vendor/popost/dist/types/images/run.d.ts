import type { Project } from '../core/project';
import { type CliCommand, type CliInvocation, type CliOutcome } from '../providers/cli';
import { type Job, type JobProvider } from './jobs';
export interface JobCall {
    readonly config?: string;
    readonly quoteId?: string;
    /** Only for the retry of an ambiguous attempt, and then it must be that attempt's key (see retry.ts). */
    readonly idempotencyKey?: string;
    readonly confirm: boolean;
    readonly acceptUnknownCost: boolean;
    /** Return while the picture is being made (exit code 4); without it a run waits for the picture. */
    readonly noWait?: boolean;
}
export declare const providerName: (provider: JobProvider) => string;
/** The provider CLI call for a job's channel; the job's own folders hold its quotes and ledger. */
export declare const invocation: (project: Project, provider: JobProvider, call: Pick<JobCall, "config" | "acceptUnknownCost">, command: CliCommand) => CliInvocation;
/**
 * `image status` of a job whose picture is being made: one look at it, and the picture saved when it is done. `null`
 * for any other job (status then only prints the job).
 */
export declare const statusPickUp: (project: Project, job: Job, path: string, call: Pick<JobCall, "config" | "acceptUnknownCost">) => Promise<CliOutcome | null>;
/**
 * Why the quote a run names cannot be submitted (already submitted, gone, unreadable, not open, expired), or `null` when it can.
 * The CLI refuses all of these too, in its own words; saying it here names the job and the command that fixes it.
 */
export declare const quoteProblem: (project: Project, job: Job, quoteId: string) => Promise<string | null>;
/**
 * `quote` or `run` of a job. Returns the CLI's own JSON answer and exit code; the job file records the quote id after a
 * quote and, before a run goes out, that a submission was attempted. A run that then did not deliver keeps that mark only
 * if it was charged or its outcome is unknown (retry.ts): one refused before it reached the provider, or refused by the
 * platform without a charge, leaves the job as it was, to be quoted and run again. A second run after a charge or an
 * unknown outcome is refused until the ledger has been read; the one exception is the retry of an ambiguous attempt, which
 * takes that attempt's idempotency key. A job whose picture is being made (pending.ts) is picked up by a run and refused
 * a quote; nothing new is sent for it.
 */
export declare const quoteOrRun: (project: Project, job: Job, path: string, action: "quote" | "run", call: JobCall) => Promise<CliOutcome>;
export interface CompleteCall {
    readonly file?: string;
    readonly tool?: string;
    readonly note?: string;
}
/** Registers a real image with the project: the composition reference, or a named material asset. */
export declare const completeJob: (project: Project, job: Job, path: string, call: CompleteCall) => Promise<void>;
