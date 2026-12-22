import { BaseImageProvider, type CheckResult, type JsonRecord, type ModelRow, type SubmitRequest } from './base';
export declare const PROVIDER_NAME = "custom";
export declare class CustomHttpProvider extends BaseImageProvider {
    readonly name = "custom";
    readonly mode: string;
    private readonly baseUrl;
    private readonly syncCache;
    constructor(...args: ConstructorParameters<typeof BaseImageProvider>);
    private section;
    /** Secret values this channel may send; error texts are scrubbed of them before they are shown or written down. */
    private secretValues;
    private redact;
    private authHeaders;
    models(): Promise<ModelRow[]>;
    private discoverModels;
    check(): Promise<CheckResult>;
    /** A 4xx is a refusal (no order made); a 5xx, a network error or a timeout leaves the order's state unknown. */
    private call;
    submit(prompt: string, request?: SubmitRequest): Promise<JsonRecord>;
    private dryRunPlan;
    private submitTemplate;
    private sizeOf;
    /** Local references travel only as data URIs (their content), never as filesystem paths. */
    private ocBody;
    private ocSubmit;
    private httpSubmit;
    private mockFile;
    private mockTasks;
    private mockSubmit;
    /** A mock task is "running" until first polled, then completes. */
    private mockStatus;
    status(taskId: string): Promise<JsonRecord>;
    wait: (taskId: string, intervalSec?: number, timeoutSec?: number) => Promise<JsonRecord>;
    result(taskId: string): Promise<string[]>;
    materialize(taskId: string, outDir: string, filename?: string): Promise<JsonRecord[]>;
}
