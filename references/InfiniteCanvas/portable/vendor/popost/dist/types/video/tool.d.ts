/**
 * Running a tool the user named in the environment (POPOST_OCR_CMD, POPOST_ASR_CMD, POPOST_TTS_CMD): its own words,
 * then the arguments of its contract. The engine knows nothing about the model behind a tool; it hands the tool files
 * and reads the file the tool writes, so the tools in skills/popost/tools/video/ and a user's own work the same way.
 */
import type { Runtime } from '../runtime';
import { VideoUnavailableError } from './host';
/** A tool could not be started, failed, or wrote something that is not in its format. The message says what to check. */
export declare class ToolError extends VideoUnavailableError {
    name: string;
}
/** The last `n` lines of a program's standard error, on one line. */
export declare const lastLines: (stderr: string, n: number) => string;
/** Threads a tool gets when the user did not say: measured, a text reader gains little beyond four. */
export declare const TOOL_THREADS = 4;
/**
 * The environment the engine adds for a tool it starts: POPOST_TOOL_THREADS, the threads it may use. The user's own
 * setting wins; else `threads` (a caller that runs several copies divides the budget), else the CPU budget, at most
 * TOOL_THREADS. The tools in skills/popost/tools/video/ read it (threads.py), so they need no setting of their own.
 */
export declare const toolEnv: (rt: Runtime, threads?: number) => Record<string, string>;
/**
 * Runs the tool named in `variable` with `args` after its own words, to its end. Its standard output is not kept: a
 * tool writes its result to a file. Throws a ToolError with the last lines of its standard error when it cannot be
 * started or exits with an error. `what` names the tool in messages, e.g. "The text reader".
 */
export declare const runTool: (rt: Runtime, variable: string, what: string, args: readonly string[], o?: {
    threads?: number;
}) => Promise<void>;
