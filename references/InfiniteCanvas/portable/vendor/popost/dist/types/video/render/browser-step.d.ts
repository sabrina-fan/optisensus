/** A browser protocol call has no implicit deadline, unlike navigation. Keep a stopped renderer observable. */
export declare class BrowserStepTimeoutError extends Error {
    name: string;
}
export declare const browserStep: <T>(stage: string, run: () => Promise<T>, ms?: number) => Promise<T>;
