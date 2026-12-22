/**
 * `image run` for several quoted jobs (`--quote-id q1,q2,q3`, or `--all-quoted`), side by side. Each job is exactly the
 * single run it would have been: its own quote, idempotency key, ledger entry and job file, and an unknown outcome is
 * never resubmitted. The pool only starts them together and collects one result per job; a job that fails neither
 * cancels nor retries the others. With `noWait` every job returns while its picture is being made (`pending`), and the
 * same batch later picks them up: `--all-quoted` takes the jobs being made too.
 */
import type { Project } from '../core/project';
import { type BatchCall, type BatchResult } from './batch-jobs';
export declare const runBatch: (project: Project, dir: string, target: readonly string[] | "all-quoted", call: BatchCall) => Promise<BatchResult>;
