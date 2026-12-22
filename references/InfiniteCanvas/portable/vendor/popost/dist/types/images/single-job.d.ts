/**
 * Which job a single-job `image` action (quote, run, complete, status) means: the one `--id` names; for a run without
 * `--id`, the job that holds the quote (a quote names its job, so the material jobs of a project that has no composition
 * job run by their quote alone); otherwise the composition job, which is only the default for the composition job. A job
 * that is not there is answered with the jobs that are, never with a raw "no such file".
 */
import type { Project } from '../core/project';
import { type Job } from './jobs';
export interface JobRef {
    readonly id: string;
    readonly path: string;
    readonly job: Job;
}
export interface JobTarget {
    readonly action: string;
    readonly id?: string;
    readonly quoteId?: string;
}
export declare const resolveJob: (project: Project, target: JobTarget) => Promise<JobRef>;
