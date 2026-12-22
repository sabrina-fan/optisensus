import type { Project } from '../core/project';
import type { Runtime } from '../runtime';
/** Input the user can fix (Python `ValueError`): printed as `{"ok": false, "error": …}`, exit 2. */
export declare class JobError extends Error {
    name: string;
}
export declare const JOB_ID: RegExp;
export interface JobProvider {
    channel: string;
    model?: string | null;
    [key: string]: unknown;
}
export interface Job {
    id: string;
    purpose: string;
    count: number;
    provider: JobProvider;
    prompt: string;
    refs: string[];
    status: string;
    aspect: string;
    refHashes: Record<string, string>;
    quoteId?: string;
    /** A run went out, or may have, and was charged or left its outcome unknown. A run refused before it reached the provider, or refused by the platform without a charge, does not set it. */
    runAttempted?: boolean;
    /** The quote id of the newest run that was charged or whose outcome is unknown: its ledger record says whether a retry is allowed (see retry.ts). */
    attemptedQuoteId?: string;
    /** The generation that is being made (`image run --no-wait`): its quote and task; status is `submitted` meanwhile (pending.ts). */
    pending?: {
        quoteId: string;
        taskId?: string;
        task?: string;
        wasAttempted?: boolean;
    };
    result?: unknown;
    asset?: unknown;
    inspection?: string;
    tool?: string | null;
    [key: string]: unknown;
}
/** An operating-system error (Python `OSError`): a missing or unreadable file. */
export declare const isOsError: (error: unknown) => error is Error & {
    code: string;
};
export declare const jobFile: (project: Project, id: string) => string;
export declare const saveJob: (rt: Runtime, path: string, job: Job) => Promise<void>;
export declare const loadJob: (rt: Runtime, path: string) => Promise<Job>;
/**
 * Where a job stands, for the commands that must not touch a job that already cost something:
 * `prepared` (nothing asked of the platform), `quoted` (priced, never charged: a run refused before it reached the
 * platform, or refused by it without a charge, leaves the job here), `submitted` (a run went out and was charged, or its
 * outcome is unknown), `completed` (its picture is registered with the project).
 */
export type JobState = 'prepared' | 'quoted' | 'submitted' | 'completed';
export declare const jobState: (job: Job) => JobState;
