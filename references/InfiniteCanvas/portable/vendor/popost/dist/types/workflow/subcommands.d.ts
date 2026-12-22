/** A command group with sub-commands, parsed like argparse's `add_subparsers`: unknown or missing ones exit 2. */
import { type CommandSpec, type ParsedArgs } from '../args';
import type { Runtime } from '../runtime';
export interface Subcommand {
    spec: Omit<CommandSpec, 'prog'>;
    /** `argv` is what follows the sub-command name, for the few commands that care about flag order. */
    run: (args: ParsedArgs, rt: Runtime, argv: readonly string[]) => Promise<number>;
}
export declare const runSubcommand: (prog: string, table: Readonly<Record<string, Subcommand>>, argv: readonly string[], rt: Runtime) => Promise<number>;
