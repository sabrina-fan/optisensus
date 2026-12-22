import type { Runtime } from '../../runtime';
import type { BeatTimes } from '../generate/dialogue';
import { type TakeLimit } from '../generate/takes';
import type { Problem } from '../types';
/** The files of a list that exist in the project or are among its agreed clips: their requests are not rewritten. */
export declare const settledFiles: (rt: Runtime, dir: string, requests: readonly unknown[]) => Promise<Set<string>>;
/** The longest clip to plan for: the caller's number, else the video model's own entry, else the bound of a list. */
export declare const takeLimit: (rt: Runtime, asked?: number) => Promise<TakeLimit>;
/**
 * What materials tells a list that orders clips apart where one take would do (generate/takes.ts, takeProblems): the
 * model's longest clip is read only when the list has such clips, and then the finding is an error.
 */
export declare const takeFindings: (rt: Runtime, requests: unknown, dir: string, times: BeatTimes | undefined) => Promise<Problem[]>;
export declare const takeCommands: {
    takes: import("../../workflow/subcommands").Subcommand;
};
