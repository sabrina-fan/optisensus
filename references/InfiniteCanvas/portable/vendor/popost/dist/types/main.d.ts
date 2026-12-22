/**
 * `popost <command> …`: the command table of the Python `studio.py`, same names, flags, JSON output and exit codes.
 * Each group lives in its own module under `commands/` and exports a `CommandMain`.
 */
import type { Runtime } from './runtime';
/**
 * Run one CLI invocation; returns the exit code. Never throws: an unexpected error is reported as JSON, exit 1. Messages
 * are in the language of `rt.env` (`i18n.ts`) for this invocation only.
 */
export declare const run: (argv: readonly string[], rt: Runtime) => Promise<number>;
