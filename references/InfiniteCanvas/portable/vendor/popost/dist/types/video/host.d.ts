/**
 * What the video engine needs from the place it runs in, beyond files and a browser: local programs (ffmpeg, and the
 * tools the user names in the environment) and scratch directories on the real disk. A host over a virtual disk has
 * neither, and the video commands say so instead of failing half-way.
 */
import { type CpuBudget } from '../cpu-budget';
import type { LocalPrograms, Runtime } from '../runtime';
/** A video command was run where it cannot work, or a program it needs is missing. The message says what to do. */
export declare class VideoUnavailableError extends Error {
    name: string;
}
export declare const programsOf: (rt: Runtime) => LocalPrograms;
/**
 * The CPU budget of the video engine: POPOST_CPUS when it is set in the runtime's environment, else what the host
 * reports (the Node runtime: the affinity and the cgroup quota of the process; see cpu-budget.ts). Everything that
 * decides how much runs at once derives from it; nothing in the engine asks the machine for its processor count.
 */
export declare const cpuBudgetOf: (rt: Runtime) => CpuBudget;
/**
 * Parts that each keep several processors busy (describe's measurement, reader and transcriber) run side by side from
 * this budget up, and one after another below it. Measured on a 30 s clip with both tools: side by side 27 s on four
 * processors; one after another 37 s on two and 53 s on one.
 */
export declare const SIDE_BY_SIDE_FROM = 4;
export declare const partsSideBySide: (rt: Runtime) => boolean;
/**
 * How many heavy jobs of a batch (an ffmpeg each: frames to cut out, pictures to make, files to read) run at once:
 * one per two processors of the budget, at least one. Each job's own threads come from the budget too.
 */
export declare const heavyJobs: (rt: Runtime) => number;
/**
 * `f` over `items` with at most `limit` running at once; the results in the order of the items. After a failure no
 * new item starts, and the first failure is thrown once the running ones have ended.
 */
export declare const mapLimit: <T, R>(items: readonly T[], limit: number, f: (item: T, i: number) => Promise<R>) => Promise<R[]>;
/** Runs `work` with a new scratch directory and removes the directory afterwards, also when `work` throws. */
export declare const withTempDir: <T>(rt: Runtime, prefix: string, work: (dir: string) => Promise<T>) => Promise<T>;
/**
 * A tool the user named in an environment variable (`POPOST_OCR_CMD`, `POPOST_ASR_CMD`, `POPOST_TTS_CMD`,
 * `POPOST_GEN_CMD`): the program and its leading arguments, split on spaces. `undefined` when the variable is unset.
 */
export declare const toolCommand: (rt: Runtime, variable: string) => string[] | undefined;
