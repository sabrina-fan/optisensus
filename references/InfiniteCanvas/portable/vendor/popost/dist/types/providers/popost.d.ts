import type { Runtime } from '../runtime';
import { PopostClient } from './api';
import { BaseImageProvider, type CheckResult, type JsonRecord, type ModelRow, type ProviderInit, type SubmitRequest } from './base';
export declare const PROVIDER_NAME = "popost";
/**
 * How long a generation request is waited for, in seconds; private config `generationTimeoutSec` overrides it. The platform
 * answers only when the picture is done: a request may first wait up to 180 s for a free generation slot, then run up to
 * 360 s of upstream attempts, then save and settle (about 570 s together), and the platform cuts a request off at 600 s
 * (refunding it). Giving up earlier leaves a generation that goes on, succeeds and charges for a picture nobody received.
 * So the default is that 600 s plus a minute for the answer to arrive; it is long only in the rare worst case, a normal
 * generation answers in well under two minutes.
 */
export declare const GENERATION_TIMEOUT_SEC = 660;
export interface PopostQuote {
    model: string;
    label: string;
    n: number;
    creditsPerImage: number;
    totalCredits: number;
    balance: number | null;
    sufficient: boolean | null;
    mock: boolean;
}
export declare class PopostProvider extends BaseImageProvider {
    readonly name = "popost";
    /** Platform credits: the single-request hard cap applies. */
    readonly official = true;
    readonly refLimit = 10;
    aspects: readonly string[];
    /** Set by the CLI (`--task-dir`, the quote directory's sibling `tasks/`); config `taskDir` is the fallback. */
    taskDir: string | null;
    private clientInstance;
    private rows;
    private readonly store;
    private readonly mockState;
    constructor(rt: Runtime, init?: ProviderInit);
    get client(): PopostClient;
    models(): Promise<ModelRow[]>;
    private fetchModels;
    private rowFor;
    pinnedModel: () => string | null;
    platformDefault: () => Promise<string | null>;
    private overridden;
    /**
     * The model actually used (`null`: let the platform decide). Once a default is known, switching needs an explicit
     * override. `offline` judges by private config only (dry-run, re-checking a confirmed quote): no platform lookup.
     */
    private resolveModel;
    resolveQuotedModel(model: string | null | undefined): Promise<string | null>;
    /** `recheck`: re-verifying a confirmed quote; the model lock then follows private config only, not platform drift. */
    quote(request?: {
        model?: string | null;
        aspect?: string;
        count?: number;
        refs?: readonly unknown[] | null;
        recheck?: boolean;
    }): Promise<PopostQuote | JsonRecord>;
    private quoteFrom;
    private mockQuote;
    submit(prompt: string, request?: SubmitRequest): Promise<JsonRecord>;
    private dryRunPlan;
    private mockSubmit;
    /** What every paid request goes through before it is sent: the live model, its limits, the reference pictures inline. */
    private ready;
    private newTask;
    private timeoutSec;
    /** POST /images/generations: waits for the pictures. */
    private generate;
    /**
     * POST /images/tasks: answers once the generation has started. The answer may already be done (a replay, or a fast
     * one); a task still being made is saved as `running` with its platform id. A server without the endpoint gets the
     * synchronous call, under the same key.
     */
    private startTask;
    /** Reads a task sent without waiting from the platform, and saves its pictures or its failure once it is done. */
    private refresh;
    private saveResult;
    private refPreview;
    /** Local files go inline as base64 (never as paths); a file changed since the quote is refused. */
    private encodeRefs;
    /** A task still being made is read from the platform first; any other is answered from its record alone. */
    status: (taskId: string) => Promise<JsonRecord>;
    result(taskId: string): Promise<string[]>;
    /** The links of a task's pictures last an hour: a download that fails is tried once more with fresh links from the platform. */
    materialize: (taskId: string, outDir: string, filename?: string) => Promise<JsonRecord[]>;
    check(): Promise<CheckResult>;
    private checkMock;
}
