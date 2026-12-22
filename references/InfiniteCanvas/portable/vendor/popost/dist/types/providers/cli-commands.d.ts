/** The read-only and bookkeeping commands of the provider CLI: `status`, `download`, `models`, `check`, `inventory`. */
import type { JsonRecord } from './base';
import { type Ctx } from './cli-config';
/** Reads an existing task id only; for the platform channel it reads the local task record and asks nobody. */
export declare const cmdStatus: (ctx: Ctx, name: string, taskId: string, raw: boolean) => Promise<JsonRecord>;
/** Copies or downloads the result of a finished task again; never regenerates. */
export declare const cmdDownload: (ctx: Ctx, name: string, taskId: string, outDir: string) => Promise<JsonRecord>;
export declare const cmdModels: (ctx: Ctx, name: string) => Promise<JsonRecord>;
/** Capability preflight. A paid channel that is not usable makes `ok` false; the exit code stays 0. Never prints credentials. */
export declare const cmdCheck: (ctx: Ctx, name: string) => Promise<JsonRecord>;
/** The manual channel: registers files the user supplied (existence and sha256). No API, no cost. */
export declare const cmdInventory: (ctx: Ctx, files: readonly string[]) => Promise<JsonRecord>;
