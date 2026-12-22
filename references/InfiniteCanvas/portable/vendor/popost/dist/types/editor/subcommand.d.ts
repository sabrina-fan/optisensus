/**
 * Run another CLI command in the same runtime and read its JSON answer, so the editor server and `export --final` use
 * the `package`, `unpack` and `build` commands through their public contract instead of their internals.
 */
import type { Runtime } from '../runtime';
export interface SubcommandResult {
    readonly code: number;
    /** The JSON document the command printed, or `null` when it printed none. */
    readonly json: Record<string, unknown> | null;
}
export declare const runSubcommand: (rt: Runtime, argv: readonly string[]) => Promise<SubcommandResult>;
