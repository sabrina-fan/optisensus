/** Failures of the cloud sync that the platform did not report itself; `code` is what the editor and the CLI show. */
export declare class CloudError extends Error {
    readonly code: string;
    name: string;
    constructor(code: string, message: string);
}
