import { BaseImageProvider, type CheckResult, type JsonRecord, type ModelRow } from './base';
export declare const MANUAL_NAME = "manual";
export declare const HOST_NAME = "host";
export declare class ManualProvider extends BaseImageProvider {
    readonly name = "manual";
    readonly generative = false;
    models(): Promise<ModelRow[]>;
    check(): Promise<CheckResult>;
    /** Registers files the user supplied: existence and content sha256; a missing file is an error, never invented. */
    inventory(files: readonly string[]): Promise<JsonRecord[]>;
}
export declare class HostProvider extends BaseImageProvider {
    readonly name = "host";
    readonly generative = false;
    models(): Promise<ModelRow[]>;
    check(): Promise<CheckResult>;
}
