/** Actual native speech observations are independent of a generator's requested line slots. */
import { z } from 'zod';
import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
export declare const OBSERVED_SPEECH = ".speech-observed.json";
export declare const speechObservationReviewSchema: z.ZodObject<{
    words: z.ZodEnum<{
        unknown: "unknown";
        failed: "failed";
        passed: "passed";
    }>;
    articulation: z.ZodEnum<{
        unknown: "unknown";
        failed: "failed";
        passed: "passed";
    }>;
    evidence: z.ZodArray<z.ZodObject<{
        kind: z.ZodEnum<{
            unknown: "unknown";
            measured: "measured";
            user: "user";
            observed: "observed";
        }>;
        detail: z.ZodString;
        file: z.ZodOptional<z.ZodString>;
        sha256: z.ZodOptional<z.ZodString>;
        media: z.ZodOptional<z.ZodEnum<{
            video: "video";
            frame: "frame";
            data: "data";
            audio: "audio";
        }>>;
        frame: z.ZodOptional<z.ZodNumber>;
        at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
    }, z.core.$strict>>;
    note: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type SpeechObservationReview = z.infer<typeof speechObservationReviewSchema>;
declare const observedSchema: z.ZodObject<{
    format: z.ZodLiteral<"popost-native-speech-observation">;
    version: z.ZodLiteral<1>;
    videoSha256: z.ZodString;
    source: z.ZodObject<{
        fps: z.ZodNumber;
        frames: z.ZodNumber;
    }, z.core.$strict>;
    transcript: z.ZodObject<{
        file: z.ZodString;
        sha256: z.ZodString;
        media: z.ZodLiteral<"data">;
        fps: z.ZodNumber;
    }, z.core.$strict>;
    spansSeconds: z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
    review: z.ZodOptional<z.ZodObject<{
        words: z.ZodEnum<{
            unknown: "unknown";
            failed: "failed";
            passed: "passed";
        }>;
        articulation: z.ZodEnum<{
            unknown: "unknown";
            failed: "failed";
            passed: "passed";
        }>;
        evidence: z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                unknown: "unknown";
                measured: "measured";
                user: "user";
                observed: "observed";
            }>;
            detail: z.ZodString;
            file: z.ZodOptional<z.ZodString>;
            sha256: z.ZodOptional<z.ZodString>;
            media: z.ZodOptional<z.ZodEnum<{
                video: "video";
                frame: "frame";
                data: "data";
                audio: "audio";
            }>>;
            frame: z.ZodOptional<z.ZodNumber>;
            at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        }, z.core.$strict>>;
        note: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>>;
    reviewSource: z.ZodOptional<z.ZodObject<{
        file: z.ZodString;
        sha256: z.ZodString;
        media: z.ZodLiteral<"data">;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type NativeSpeechObservation = z.infer<typeof observedSchema>;
type Clock = {
    fps: number;
    frames: number;
};
/** ASR frames belong to the ASR clock, which can differ from the video's native FPS. */
export declare const observedSeconds: (raw: unknown, seconds: number) => {
    fps: number;
    spans: [number, number][];
};
/** Missing observations can render a first draft; a strict final check calls this with required:true. */
export declare const readObservedSpeech: (rt: Runtime, dir: string, file: string, options?: {
    required?: boolean;
    final?: boolean;
    clock?: Clock;
    played?: readonly (readonly [number, number])[];
}) => Promise<{
    observation?: NativeSpeechObservation;
    spans?: [number, number][];
    problems: Problem[];
}>;
/** The words of a clip's valid observation, in seconds of the clip; undefined without one. */
export declare const observedWords: (rt: Runtime, dir: string, file: string) => Promise<{
    text: string;
    start: number;
    end: number;
}[] | undefined>;
/** Portable --assets fills preserve the actual ASR/review evidence, not just a requested receipt. */
export declare const copyObservedSpeech: (rt: Runtime, from: string, to: string, file: string) => Promise<void>;
/**
 * What popost video speech-check heard in a clip, recorded as the clip's observation: its words become the bound ASR
 * file (in replication-speech-evidence/), so a strict project times the clip's speech by them instead of counting the
 * whole clip as speech. A valid observation of this very clip is kept as it is (an imported one keeps its review);
 * a stale one is replaced. Words that start past the clip's end are an ASR slip and are left out. Nothing is recorded
 * for a clip in which nothing was heard.
 */
export declare const recordHeardSpeech: (rt: Runtime, dir: string, file: string, heard: {
    language?: string;
    words: readonly {
        text: string;
        start: number;
        end: number;
    }[];
}) => Promise<"recorded" | "kept" | "none">;
/** Import real ASR and optional human review without changing the native clip or its requested receipt. */
export declare const observeNativeSpeech: (rt: Runtime, options: {
    dir: string;
    media: string;
    transcript: string;
    review?: string;
}) => Promise<NativeSpeechObservation>;
export {};
