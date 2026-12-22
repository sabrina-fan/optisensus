/**
 * A small argparse-compatible parser: the CLI keeps the flags, defaults, choices and exit codes of the Python Skill it
 * replaces (`--flag value`, `--flag=value`, store_true flags, `nargs='+'` lists, required options, choices, `-h/--help`,
 * usage errors on stderr with exit code 2).
 */
import type { Runtime } from './runtime';
export type OptionKind = 'string' | 'int' | 'number' | 'flag' | 'list' | 'append';
export interface OptionSpec {
    /** Long flag, e.g. `--quote-id`; the value is read back by `quoteId` or `quote-id`. */
    readonly flag: string;
    readonly kind?: OptionKind;
    readonly required?: boolean;
    readonly default?: string | number | boolean;
    readonly choices?: readonly string[];
    readonly help?: string;
    readonly metavar?: string;
}
export interface PositionalSpec {
    readonly name: string;
    readonly choices?: readonly string[];
    /** Defaults to true. */
    readonly required?: boolean;
    /** The last positional only: it takes every remaining argument, read back with `list` (argparse's nargs='+', or '*' when not required). */
    readonly variadic?: boolean;
    readonly help?: string;
}
export interface CommandSpec {
    readonly prog: string;
    readonly description?: string;
    readonly positionals?: readonly PositionalSpec[];
    readonly options?: readonly OptionSpec[];
}
type Value = string | number | boolean | string[];
export declare class UsageError extends Error {
}
export declare class ParsedArgs {
    private readonly values;
    readonly help: boolean;
    constructor(values: ReadonlyMap<string, Value>, help: boolean);
    private get;
    /** A string option or positional; `undefined` when absent and without a default. */
    string(name: string): string | undefined;
    /** A required string option (the parser has already rejected a missing one). */
    req(name: string): string;
    number(name: string): number | undefined;
    flag(name: string): boolean;
    list(name: string): string[];
    has(name: string): boolean;
}
export declare const parseArgs: (argv: readonly string[], spec: CommandSpec) => ParsedArgs;
export declare const formatUsage: (spec: CommandSpec) => string;
export declare const formatHelp: (spec: CommandSpec) => string;
/**
 * Parse `argv` for `spec` and run `body`. `-h/--help` prints the help (exit 0); a usage error prints usage and the
 * message to stderr (exit 2), as argparse does.
 */
export declare const withArgs: (argv: readonly string[], spec: CommandSpec, rt: Runtime, body: (args: ParsedArgs) => Promise<number>) => Promise<number>;
export {};
