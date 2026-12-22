/**
 * What the loop's commands (template, plan, materials, retarget, readback, look, eval) share: the failures of their
 * library code that the caller can fix, reported as `{"ok": false, "error": …}` with exit code 2.
 */
import type { OptionSpec, ParsedArgs } from '../../args';
import { type Body } from './shared';
/** A template that cannot be read, an evaluation set that cannot be found: the message says what to do. */
/** --fit-tempo of the spoken commands: retarget --speak, plan, template fill --speak and template check. */
export declare const FIT_TEMPO: OptionSpec;
/** The cap --fit-tempo gives, or undefined when it is not given or is 1; a cap out of range is refused. */
export declare const fitTempoOf: (args: ParsedArgs) => number | undefined;
export declare const looping: (body: Body) => Body;
