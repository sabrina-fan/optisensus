/**
 * Image provider protocol (port of providers/base.py): capabilities, pricing, submission, status and materialization.
 * Local references are hashed; an ambiguous submission never retries automatically.
 */
import type { Runtime } from '../runtime';
import { sha256File } from '../core/util';
export type JsonRecord = Record<string, unknown>;
export declare const isRecord: (value: unknown) => value is JsonRecord;
/** A JSON number (Python `isinstance(v, (int, float)) and not bool`). */
export declare const isNumber: (value: unknown) => value is number;
export declare const isInt: (value: unknown) => value is number;
export interface Ref {
    kind: string;
    value: string;
    sha256: string | null;
}
/** One row of a live model list. `credits` is the unit price in the provider's own unit; `null` means unknown. */
export interface ModelRow {
    value: string;
    label: string;
    credits: number | string | null | undefined;
    known: boolean;
    free?: boolean;
    aspectRatios?: string[];
    maxReferenceImages?: number;
    maxImagesPerRequest?: number;
    isDefault?: boolean;
    description?: string;
}
/** Submission parameters bound by the caller (idempotency key, confirmed total); providers that do not know them ignore them. */
export interface SubmitOptions {
    idempotencyKey?: string;
    maxCredits?: string | null;
    /** popost: start the generation and return without waiting for it (`status` reads it later). */
    noWait?: boolean;
}
/** What `submit` takes besides the prompt; `aspect` defaults to `1:1` and `count` to 1. */
export interface SubmitRequest {
    aspect?: string;
    refs?: readonly unknown[] | null;
    model?: string | null;
    count?: number;
    options?: SubmitOptions;
}
export interface ProviderInit {
    config?: JsonRecord;
    dryRun?: boolean;
    mock?: boolean;
    mockDir?: string | null;
}
export type CheckResult = readonly [ok: boolean, measured: boolean, message: string];
/** Strings or `{kind, value, sha256}` objects as an ordered list of refs, keeping the given order. */
export declare const normalizeRefs: (refs: readonly unknown[] | null | undefined) => Ref[];
/** http(s) download; `file://` only copies a local file (self tests, no network); other schemes are refused. */
export declare const downloadUrl: (rt: Runtime, url: string, dest: string, timeoutSec?: number) => Promise<void>;
export { sha256File };
/** Abstract image provider. Non-generative ones (manual, host) only implement `check` / `inventory`. */
export declare abstract class BaseImageProvider {
    readonly rt: Runtime;
    abstract readonly name: string;
    readonly generative: boolean;
    defaultModel: string | null;
    readonly refLimit: number;
    aspects: readonly string[];
    config: JsonRecord;
    dryRun: boolean;
    readonly mock: boolean;
    readonly mockDir: string | null;
    constructor(rt: Runtime, init?: ProviderInit);
    /** `[{value,label,credits,known}]`; prices are read live. */
    abstract models(): Promise<ModelRow[]>;
    /** Preflight: `[ok, measured, message]`, never prints credentials. */
    abstract check(): Promise<CheckResult>;
    modelCredits(model: string): Promise<number | string>;
    /**
     * The quote-time model gate: lets everything through by default; paid, locked channels override it with the same
     * allow-list the submission uses, so a quote that passes cannot be refused at confirm time.
     */
    resolveQuotedModel(model: string | null | undefined): Promise<string | null>;
    submit(_prompt: string, _request?: SubmitRequest): Promise<JsonRecord>;
    status(_taskId: string): Promise<JsonRecord>;
    result(_taskId: string): Promise<string[]>;
    materialize(_taskId: string, _outDir: string, _filename?: string): Promise<JsonRecord[]>;
    /** Polls until the task completes or fails; only providers that submit asynchronously have it. */
    wait?(taskId: string, intervalSec: number, timeoutSec: number): Promise<JsonRecord>;
    /** Shared argument checks of the BYOK channel. */
    validateSubmitArgs(prompt: string, aspect: string, refs: readonly unknown[] | null | undefined, count: number | null | undefined): {
        refs: Ref[];
        count: number;
    };
}
