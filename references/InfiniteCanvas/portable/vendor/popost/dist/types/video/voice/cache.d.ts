import type { Runtime } from '../../runtime';
/** A kept line: the WAV as the platform made it, its word times (seconds) when it gave them, and the operation that made it. */
export interface KeptLine {
    audio: Uint8Array;
    words?: unknown[];
    operationKey: string;
}
export declare const keptLine: (rt: Runtime, voiceId: string, text: string, speed: number) => Promise<KeptLine | undefined>;
/** Keeps a line just spoken. The record goes last: it names the audio's hash, so a half-written entry never matches. */
export declare const keepLine: (rt: Runtime, voiceId: string, text: string, speed: number, line: KeptLine) => Promise<void>;
