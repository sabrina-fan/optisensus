import type { Project } from '../core/project';
import { type Job } from './jobs';
export interface PrepareCall {
    readonly id: string;
    readonly promptFile: string;
    readonly purpose: string;
    readonly refs: readonly string[];
    readonly aspect?: string;
    readonly config?: string;
}
export interface Prepared {
    readonly path: string;
    readonly job: Job;
    /** The job of an earlier `prepare` that was replaced. */
    readonly replaced: boolean;
    /** What was decided for the caller (aspect, references), one line each. */
    readonly notes: readonly string[];
}
/** Where a `prepare` call writes its job, after the id has been checked: the composition job has the one fixed id. */
export interface JobTarget {
    readonly id: string;
    readonly path: string;
    readonly composition: boolean;
}
/** The job a `prepare` call asks for, and what was decided for the caller; nothing is written. */
export declare const draftJob: (project: Project, call: PrepareCall, target: JobTarget) => Promise<{
    job: Job;
    notes: string[];
}>;
/** Whether two jobs ask for the same picture: same prompt, purpose, ratio, channel and model, and the same reference pictures (by content). */
export declare const sameRequest: (project: Project, a: Job, b: Job) => boolean;
export declare const prepareJob: (project: Project, call: PrepareCall) => Promise<Prepared>;
