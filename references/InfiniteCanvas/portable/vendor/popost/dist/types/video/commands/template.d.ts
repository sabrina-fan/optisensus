/**
 * `popost video template`: a described reference becomes a template (save), what its shots show is read by a model
 * (see), and a fill is shown its limits (show), checked (check), built into a project (fill) or tried with several
 * fills (test). Each prints one JSON document; a fill with errors prints its problems with exit code 2, each with its
 * place and one fix, and `repair`, the same text the plan step sends back to a model.
 */
import type { OptionSpec } from '../../args';
import { type Commands } from './shared';
export declare const VOICE_ASKED: OptionSpec;
export declare const templateCommands: Commands;
