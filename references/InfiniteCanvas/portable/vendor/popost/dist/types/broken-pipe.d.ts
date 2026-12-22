interface ErrorSource {
    on(event: 'error', listener: (error: NodeJS.ErrnoException) => void): unknown;
}
export interface PipeGuard {
    /** Ends the process with this code. */
    readonly exit: (code: number) => void;
    /** The code the command set so far (`process.exitCode`). */
    readonly exitCode: () => number;
    /** Best-effort one-line report for an unexpected stream error. */
    readonly report: (text: string) => void;
}
export declare const guardBrokenPipe: (streams: readonly ErrorSource[], guard: PipeGuard) => void;
export {};
