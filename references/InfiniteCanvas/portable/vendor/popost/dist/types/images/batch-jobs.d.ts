/**
 * What `image quote` and `image run` share when they take several jobs at once: reading the job files, the bounded
 * pool that runs them side by side, and how a failure of one job is reported without touching the others.
 */
import type { Project } from '../core/project';
import type { Runtime } from '../runtime';
import { type Job } from './jobs';
/**
 * How many jobs go out at once unless told otherwise, and the most that may. The platform lets a user have four generations
 * in flight (a fifth is refused outright, or made to wait, depending on the caller), so a larger pool would only turn
 * jobs into refusals.
 */
export declare const DEFAULT_CONCURRENCY = 4;
export declare const MAX_CONCURRENCY = 4;
/** What a batch command takes besides the jobs themselves. */
export interface BatchCall {
    readonly config?: string;
    readonly acceptUnknownCost: boolean;
    readonly concurrency: number;
    /** run: return while the pictures are being made (pending); the same batch later picks them up. */
    readonly noWait?: boolean;
}
/** The one JSON document a batch prints, and its exit code. */
export interface BatchResult {
    readonly document: Record<string, unknown>;
    readonly code: number;
}
export interface Entry {
    readonly id: string;
    readonly path: string;
    readonly job: Job;
}
/** Every job file of the project, by id. */
export declare const readEntries: (project: Project) => Promise<Entry[]>;
/** `a=quote, b=quote` for the jobs that hold a quote, for the messages that tell the caller which quote ids exist. */
export declare const boundQuotes: (entries: readonly Entry[]) => string;
/** `a,b,c` as a list of distinct ids; anything else about them is the caller's to check. */
export declare const splitList: (value: string, what: string) => string[];
/** The exit code and message of a job that failed with `error`: an input the caller can fix is 2, a bug is 1. */
export declare const failureOf: (error: unknown) => {
    code: number;
    message: string;
};
/**
 * Runs `work` for every item, at most `limit` at a time, and returns the results in the order of the items. `work` must
 * not throw (it reports a failure as its result), so one job can never cancel another. After the host cancelled, no
 * further item is started and `cancelled` stands in for its result.
 */
export declare const runPool: <T, R>(rt: Runtime, items: readonly T[], limit: number, work: (item: T) => Promise<R>, cancelled: (item: T) => R) => Promise<R[]>;
/** The worst exit code of the failures (1 refused, 2 environment or input), or 0 when there are none. */
export declare const worstCode: (codes: readonly number[]) => number;
/** A batch has one billing service. Quote/run other services separately instead of adding their units. */
export declare const requireSingleProvider: (entries: readonly Entry[]) => void;
