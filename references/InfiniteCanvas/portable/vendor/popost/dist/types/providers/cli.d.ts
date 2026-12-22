import type { CommandMain, Runtime } from '../runtime';
import type { JsonRecord } from './base';
import { type Globals } from './cli-config';
import { type GenerateArgs } from './cli-generate';
import { type QuoteArgs } from './cli-quote';
export type CliCommand = {
    readonly name: 'quote';
    readonly args: QuoteArgs;
} | {
    readonly name: 'generate';
    readonly args: GenerateArgs;
} | {
    readonly name: 'status';
    readonly args: {
        taskId: string;
        raw: boolean;
    };
} | {
    readonly name: 'download';
    readonly args: {
        taskId: string;
        outDir: string;
    };
} | {
    readonly name: 'models';
} | {
    readonly name: 'check';
} | {
    readonly name: 'inventory';
    readonly args: {
        file: string[];
    };
};
export interface CliInvocation {
    readonly provider?: string;
    readonly config?: string;
    readonly globals: Globals;
    readonly command: CliCommand;
}
export interface CliOutcome {
    readonly code: number;
    readonly result: JsonRecord;
}
export declare const noGlobals: Globals;
/**
 * Runs one invocation. Refusals come back as `{ok: false, code, error}` with that code; anything unexpected (a bug, a
 * broken file system) is thrown. Everything in the result is scrubbed of credential values.
 */
export declare const executeCli: (rt: Runtime, invocation: CliInvocation) => Promise<CliOutcome>;
/** `popost provider cli [--provider P] [--config F] <command> [options]`. */
export declare const main: CommandMain;
