/** Strict replication preflights. No sidecar means the existing authoring API is unchanged. */
import { z } from 'zod';
import type { Runtime } from '../../runtime';
import type { Problem, Resolved } from '../types';
import type { MaterialRequest } from '../generate/index';
import { type ReplicationContract } from './contract';
export declare const AUDIO_FILE = "replication.audio.json";
export declare const PLAN_FILE = "replication.plan.json";
export declare const audioSchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    items: z.ZodArray<z.ZodObject<{
        file: z.ZodString;
        sha256: z.ZodString;
        kind: z.ZodEnum<{
            sound: "sound";
            bed: "bed";
            speak: "speak";
            native: "native";
        }>;
        role: z.ZodEnum<{
            music: "music";
            unknown: "unknown";
            dialogue: "dialogue";
            narration: "narration";
            effects: "effects";
            ambient: "ambient";
        }>;
        speech: z.ZodEnum<{
            unknown: "unknown";
            absent: "absent";
            present: "present";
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
    }, z.core.$strip>>;
}, z.core.$strip>;
export type ReplicationAudio = z.infer<typeof audioSchema>;
export declare const readAudio: (rt: Runtime, root: string) => Promise<{
    audio?: ReplicationAudio;
    problems: Problem[];
}>;
/** Paid TTS and imported full-length sound use the same source speech intent. */
export declare const fillReplicationProblems: (rt: Runtime, referenceDir: string | undefined, assetsDir: string, o: {
    speak?: boolean;
    sound?: string;
    beds?: readonly {
        footage: string;
    }[];
    projectDir?: string;
}) => Promise<Problem[]>;
/** Native visible speech cannot bypass the same preflight. Silence remains different from instrumental sound. */
export declare const materialReplicationProblems: (rt: Runtime, dir: string, requests: readonly MaterialRequest[]) => Promise<{
    problems: Problem[];
    forbidNewSpeech: boolean;
    forbidNewNarration: boolean;
}>;
/** A shared voice may supply visible dialogue or narration; its transport does not choose the audible role. */
export declare const speechReplicationProblems: (rt: Runtime, dir: string) => Promise<Problem[]>;
/** Check the resolved audio routes, including implicit native footage sound, against actual files. */
export declare const outputAudioProblems: (rt: Runtime, dir: string, c: ReplicationContract, resolved: Resolved) => Promise<Problem[]>;
export declare const planSchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    visual: z.ZodObject<{
        medium: z.ZodString;
        style: z.ZodArray<z.ZodString>;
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
        userOverride: z.ZodOptional<z.ZodObject<{
            instruction: z.ZodString;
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
        }, z.core.$strip>>;
    }, z.core.$strip>;
    events: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        segment: z.ZodOptional<z.ZodString>;
        scene: z.ZodOptional<z.ZodString>;
        span: z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>;
        method: z.ZodString;
        mechanism: z.ZodOptional<z.ZodString>;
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
    }, z.core.$strip>>;
}, z.core.$strip>;
export type ReplicationPlan = z.infer<typeof planSchema>;
/** Actual compiled starts/offsets own the clock; an old author's cumulative offsets are not authoritative. */
export declare const outputPlanProblems: (rt: Runtime, dir: string, c: ReplicationContract, r: Resolved) => Promise<Problem[]>;
export declare const artifactFacts: (rt: Runtime, file: string, clock: {
    fps: number;
    frames: number;
}) => Promise<{
    fingerprint: string;
    fps: number;
    frames: number;
}>;
/**
 * What replication check --artifact finds before there is a video to review (preflight): the contract's evidence and
 * readiness, the plan against the compiled timeline and the audio inventory. Nothing for a project without a contract.
 */
export declare const preRenderProblems: (rt: Runtime, dir: string, r: Resolved | undefined) => Promise<Problem[]>;
