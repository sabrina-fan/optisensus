import type { Runtime } from '../runtime';
import type { JsonRecord } from './base';
export declare const OFFICIAL_CHANNEL = "popost";
export declare const MAX_CREDITS_PER_REQUEST = 200;
export declare const REF_ROLES: readonly ["identity", "style", "action"];
/** Bad input to an adapter function (Python `ValueError`): reported as a `blocked` result, exit 1. */
export declare class AdapterInputError extends Error {
    name: string;
}
export interface RunnerResult {
    readonly code: number;
    readonly stdout: string;
    readonly stderr: string;
}
/** Runs the provider CLI for an argv (what follows `popost provider cli`). `injected` labels results of a test double. */
export type CliRunner = ((argv: readonly string[]) => Promise<RunnerResult>) & {
    injected?: boolean;
};
/** The real runner: the provider CLI in this process, its output captured. */
export declare const processRunner: (rt: Runtime) => CliRunner;
export interface RoleRef {
    path: string;
    role: string;
}
export interface NormalizedRefs {
    refs: RoleRef[];
    identityRefs: RoleRef[];
    hasIdentity: boolean;
}
/** `[{path, role}]` or `[path, role]` pairs, with the role checked. Identity and style references are not interchangeable. */
export declare const normalizeRoleRefs: (refs: readonly unknown[] | null | undefined) => NormalizedRefs;
/** The `--ref` file list the CLI takes: by path, de-duplicated, in order. */
export declare const refsToProviderArgs: (refs: readonly RoleRef[]) => string[];
/** Channel capabilities. The platform channel is `not_tested` unless the caller gives a runner and asks to probe. */
export declare const checkChannels: (runner?: CliRunner) => Promise<JsonRecord>;
export declare const blocked: (reason: string) => JsonRecord;
/** manual: registers a local file (sha256) through the CLI's `inventory`. A missing file is blocked, nothing delegated. */
export declare const registerManual: (rt: Runtime, path: string, runner?: CliRunner) => Promise<JsonRecord>;
export interface QuoteSlot {
    prompt: string;
    aspect?: string;
    refs?: readonly unknown[];
    count?: number;
    provider?: string;
    model?: string | null;
    config?: string | null;
}
/** popost / custom, the first step: a quote, never a charge. */
export declare const quoteSlot: (rt: Runtime, slot: QuoteSlot, runner?: CliRunner) => Promise<JsonRecord>;
/** The second step. `confirm` defaults to false and blocks; this module never sets it itself. */
export declare const confirmGenerate: (rt: Runtime, quoteId: string, outDir: string, options?: {
    confirm?: boolean;
    config?: string | null;
}, runner?: CliRunner) => Promise<JsonRecord>;
/** host: records a result the host really produced. Never marked measured. */
export declare const importHostAsset: (rt: Runtime, path: string, license?: string, attribution?: string) => Promise<JsonRecord>;
/** `popost provider <check|quote|confirm|manual|host-import>`, or `provider cli …`; bad input is a `blocked` result with exit 1. */
export declare const adapterMain: (argv: readonly string[], rt: Runtime) => Promise<number>;
