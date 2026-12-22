import { PopostClient } from '../providers/api';
import type { Runtime } from '../runtime';
export declare const platform: (rt: Runtime, timeoutSec?: number) => PopostClient;
/** A stable operation key (a version-4 UUID shape) for what `parts` describes: the same request sent again is the same operation. */
export declare const operationKeyOf: (parts: unknown) => string;
/** A word and its time in seconds; confidence (0..1) only when the platform gives one. */
export interface WordTime {
    text: string;
    start: number;
    end: number;
    confidence?: number;
}
/** The words of an answer that have a text and a time; anything else in the list is left out. */
export declare const wordTimesOf: (value: unknown) => WordTime[];
/** The account's credit balance (GET /me, free), or undefined when it cannot be read. */
export declare const accountBalance: (rt: Runtime) => Promise<number | undefined>;
/** A popost.ai account is connected (an API key, or the login of popost auth login). */
export declare const connected: (rt: Runtime) => boolean;
export interface SpeechAnswer {
    audioUrl: string;
    chargedCredits: number;
    words: WordTime[];
}
export declare const speechAnswerOf: (data: unknown) => SpeechAnswer;
export interface NewVoice {
    operationKey: string;
    name: string;
    language?: 'zh' | 'en';
    description?: string;
    sizeBytes: number;
}
/** Asks for a new personal voice. uploadUrl null: this operation key already made its voice. */
export declare const startVoice: (rt: Runtime, v: NewVoice) => Promise<{
    id: string;
    uploadUrl: string | null;
}>;
/**
 * Says the sample is uploaded; the answer is the voice as the catalog lists it. The empty JSON body is sent on purpose:
 * a server can refuse a POST that carries no body at all.
 */
export declare const finishVoice: (rt: Runtime, id: string) => Promise<Record<string, unknown> & {
    id: string;
}>;
export interface TranscriptionJob {
    id: string;
    uploadUrl: string | null;
    state: string;
}
export declare const startTranscription: (rt: Runtime, o: {
    operationKey: string;
    sizeBytes: number;
    language?: string;
}) => Promise<TranscriptionJob>;
/** Credits a transcription of this many seconds of sound costs. Free. */
export declare const quoteTranscription: (rt: Runtime, seconds: number) => Promise<number>;
export interface Transcription {
    id: string;
    state: string;
    language: string;
    seconds: number;
    chargedCredits: number;
    words: WordTime[];
}
/** Runs an uploaded transcription, charging at most maxCredits (once per job). An unknown outcome is asked again (paidPost), then throws AmbiguousSubmitError. */
export declare const runTranscription: (rt: Runtime, id: string, maxCredits: number, hint: string) => Promise<Transcription>;
/** A transcription as it is now; reading it never charges. */
export declare const readTranscription: (rt: Runtime, id: string) => Promise<Transcription>;
/** Uploads a WAV to the signed address of a new voice or a transcription. */
export declare const uploadWav: (rt: Runtime, url: string, bytes: Uint8Array, what: string) => Promise<void>;
/** What a generated track of a length costs, and what makes it: the tier (when the generator returns a whole track) and its longest track. */
export interface MusicQuote {
    credits: number;
    model: string | null;
    maxTrackSeconds: number | null;
}
/** The price of a generated track of this many seconds, with its tier. Free. */
export declare const quoteMusicTrack: (rt: Runtime, seconds: number) => Promise<MusicQuote>;
/** Credits a generated track of this many seconds costs. Free. */
export declare const quoteMusic: (rt: Runtime, seconds: number) => Promise<number>;
export interface Music {
    id: string;
    state: string;
    seconds: number;
    chargedCredits: number;
    audioUrl: string | null;
    /** Of a failed job: 'rejected' (the prompt was refused) or 'unavailable' (the generator failed). */
    failure: string | null;
    /** With 'rejected': the prompt rewritten so that it passes, when the platform has one. */
    suggestion: string | null;
    /** The tier that made the track when the generator returns a whole track (longer than asked: it is cut here); null otherwise. */
    model: string | null;
    /** The longest track that tier makes, in seconds. */
    maxTrackSeconds: number | null;
}
export interface MusicRequest {
    operationKey: string;
    prompt: string;
    seconds: number;
    instrumental: boolean;
    maxCredits: number;
}
/** Asks for a track, charging at most maxCredits (once per operation key). An unknown outcome is asked again (paidPost), then throws AmbiguousSubmitError. */
export declare const startMusic: (rt: Runtime, o: MusicRequest, hint: string) => Promise<Music>;
/** A music job as it is now; reading it never charges. */
export declare const readMusic: (rt: Runtime, id: string) => Promise<Music>;
/** What a listener says of a sound: its music, its ambience, its one-shot effects and the kind of its speech. */
export interface SoundAnalysisResult {
    music: {
        present: boolean;
        description: string;
        genre: string;
        mood: string;
        tempo: 'slow' | 'medium' | 'fast' | null;
        bpm: number | null;
        instruments: string[];
        vocals: 'none' | 'sung' | 'spoken-sample' | 'rap';
        energy: string;
        sections: {
            from: number;
            to: number;
            what: string;
        }[];
    };
    ambience: {
        present: boolean;
        description: string;
    };
    effects: {
        at: number;
        what: string;
        kind: string;
    }[];
    speech: {
        present: boolean;
        kind: 'none' | 'narration' | 'on-camera-or-dialogue' | 'sung' | 'fragments';
        languages: string[];
    };
    summary: string;
}
export interface SoundAnalysis {
    id: string;
    state: string;
    seconds: number;
    chargedCredits: number;
    failure: string | null;
    result: SoundAnalysisResult | null;
}
/** The result of an analysis with every field in its place; a field the platform left out is empty, never invented. */
export declare const soundResultOf: (data: unknown) => SoundAnalysisResult | null;
export declare const startSoundAnalysis: (rt: Runtime, o: {
    operationKey: string;
    sizeBytes: number;
    language?: "en" | "zh";
}) => Promise<{
    id: string;
    uploadUrl: string | null;
    state: string;
}>;
/** Credits an analysis of this many seconds of sound costs. Free. */
export declare const quoteSoundAnalysis: (rt: Runtime, seconds: number) => Promise<number>;
/** Runs an uploaded analysis, charging at most maxCredits (once per job); it answers when the analysis is done. An unknown outcome is asked again (paidPost), then throws AmbiguousSubmitError. */
export declare const runSoundAnalysis: (rt: Runtime, id: string, maxCredits: number, hint: string) => Promise<SoundAnalysis>;
/** An analysis as it is now; reading it never charges. */
export declare const readSoundAnalysis: (rt: Runtime, id: string) => Promise<SoundAnalysis>;
export type UpscaleResolution = '720p' | '1080p' | '2k';
export interface VideoEnhancement {
    id: string;
    state: string;
    resolution: string;
    seconds: number;
    chargedCredits: number;
    videoUrl: string | null;
    /** The size of the result as shown, when the platform could read it. */
    width: number | null;
    height: number | null;
    failure: string | null;
}
/** Reserves a super-resolution job for a video of sizeBytes. uploadUrl null: the job of this operation key has run already. */
export declare const startVideoEnhancement: (rt: Runtime, o: {
    operationKey: string;
    sizeBytes: number;
    resolution: UpscaleResolution;
}) => Promise<{
    id: string;
    uploadUrl: string | null;
    state: string;
}>;
/** Credits the super-resolution of this many seconds of video to a resolution costs. Free. */
export declare const quoteVideoEnhancement: (rt: Runtime, seconds: number, resolution: UpscaleResolution) => Promise<number>;
/** Runs an uploaded job, charging at most maxCredits (once per job); it answers `running`. An unknown outcome is asked again (paidPost), then throws AmbiguousSubmitError. */
export declare const runVideoEnhancement: (rt: Runtime, id: string, maxCredits: number, hint: string) => Promise<VideoEnhancement>;
/** A super-resolution job as it is now; reading it never charges. */
export declare const readVideoEnhancement: (rt: Runtime, id: string) => Promise<VideoEnhancement>;
/** Uploads an MP4 to the signed address of a super-resolution job. */
export declare const uploadMp4: (rt: Runtime, url: string, bytes: Uint8Array, what: string) => Promise<void>;
