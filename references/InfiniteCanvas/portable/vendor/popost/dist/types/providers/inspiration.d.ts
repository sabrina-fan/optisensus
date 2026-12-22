import type { Runtime } from '../runtime';
import { PopostClient } from './api';
import { type JsonRecord } from './base';
import { type ImportPlan } from './inspiration-plan';
/** What would be uploaded and sent, with the key shown as `$ENV_NAME`; nothing is sent. */
export declare const dryRun: (client: PopostClient, plan: ImportPlan) => JsonRecord;
/** Uploads the local images, then creates the inspiration. `uploaded` is filled as files go up, so a failure can say what did. */
export declare const runImport: (rt: Runtime, client: PopostClient, plan: ImportPlan, uploaded: JsonRecord[]) => Promise<JsonRecord>;
export interface ImportCall {
    readonly file: string;
    readonly note?: string;
    readonly clientId?: string;
    readonly allowIncomplete: boolean;
    readonly dryRun: boolean;
    readonly config?: string;
}
/** Runs the whole import for one call; prints one JSON document and returns the exit code (0, 1 refused / network, 2 input / environment). */
export declare const importInspiration: (rt: Runtime, call: ImportCall) => Promise<number>;
