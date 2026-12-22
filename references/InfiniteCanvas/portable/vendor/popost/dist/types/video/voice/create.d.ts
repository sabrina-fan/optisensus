import type { Runtime } from '../../runtime';
/** `minSeconds` is the least a voice can be made from; `goodSeconds` to `bestSeconds` is the length that gives the closest voice. */
export declare const SAMPLE: {
    readonly minSeconds: 3;
    readonly goodSeconds: 10;
    readonly bestSeconds: 20;
    readonly maxSeconds: 60;
    readonly maxBytes: number;
    readonly rate: 24000;
};
export declare const CONSENT = "the user owns this voice or has the speaker's permission to make a voice of it";
export interface VoiceSample {
    bytes: Uint8Array;
    seconds: number;
    start: number;
    trimmed: boolean;
}
/** The sample of a recording: its first sound track from `start`, at most SAMPLE.maxSeconds, as mono 16-bit PCM WAV. */
export declare const voiceSample: (rt: Runtime, file: string, start?: number) => Promise<VoiceSample>;
export interface NewVoiceOptions {
    file: string;
    name: string;
    language?: 'zh' | 'en';
    description?: string;
    /** Seconds into the recording where the sample starts. */
    start?: number;
    /** The user's statement: CONSENT. */
    consent: boolean;
}
/** What the platform is asked for, checked before anything is read or sent. */
export declare const checkNewVoice: (o: NewVoiceOptions) => {
    name: string;
    description?: string;
};
/**
 * Makes the voice: the sample, then create, upload and complete. The operation key comes from the sample and what the
 * voice is called, so running the same command again after a failure continues the same voice; when the platform says
 * that voice is already made, it is read from the catalog. Returns the voice as the catalog lists it.
 */
export declare const createHostedVoice: (rt: Runtime, o: NewVoiceOptions) => Promise<{
    voice: Record<string, unknown>;
    sample: Omit<VoiceSample, "bytes"> & {
        bytes: number;
    };
    again: boolean;
}>;
