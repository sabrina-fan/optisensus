/**
 * `image quote` for several jobs (`--id a,b,c`, or `--all`): one free quote per job, taken side by side, then one list with
 * every quote id and the total the user is asked to authorize. A failed quote stays that job's own; the others keep theirs.
 */
import type { Project } from '../core/project';
import { type BatchCall, type BatchResult } from './batch-jobs';
export declare const quoteBatch: (project: Project, dir: string, target: readonly string[] | "all", call: BatchCall) => Promise<BatchResult>;
