/**
 * Argument handling shared by the provider commands: argparse-style sub-commands, values that start with `-`, and the
 * two custom argparse types of provider_cli.py (`aspect_arg`, `idempotency_arg`).
 */
import { type CommandSpec, type ParsedArgs } from '../args';
import type { Runtime } from '../runtime';
/**
 * argparse takes a token that starts with `-` but contains a space as a value, not as an option (`--prompt "- one thing"`,
 * `--prompt "--ar 3:4 a cat"`). The shared parser sees it as an unknown option, so such a value is glued to its flag
 * (`--prompt=...`) first. Only single-value options are affected; flags and lists keep the shared parser's behaviour.
 */
export declare const joinSpacedValues: (argv: readonly string[], spec: Omit<CommandSpec, "prog">) => string[];
/** The custom argparse types, applied after parsing: a bad value is a usage error (exit 2) like in argparse. */
export declare const checkCustomTypes: (args: ParsedArgs) => void;
/** Like `withArgs`, with spaced values joined and the custom types checked. */
export declare const withProviderArgs: (argv: readonly string[], spec: CommandSpec, rt: Runtime, body: (args: ParsedArgs) => Promise<number>) => Promise<number>;
export interface SubcommandEntry {
    readonly spec: Omit<CommandSpec, 'prog'>;
    readonly run: (args: ParsedArgs) => Promise<number>;
}
/** argparse's `add_subparsers(required=True)`: a missing or unknown sub-command is a usage error (exit 2). */
export declare const runSubcommand: (prog: string, table: Readonly<Record<string, SubcommandEntry>>, argv: readonly string[], rt: Runtime, extraHelp?: string) => Promise<number>;
