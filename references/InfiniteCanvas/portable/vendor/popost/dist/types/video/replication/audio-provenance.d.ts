/** Strict-only sound origins: authorized reference music or actual registered-voice speech. */
import { z } from 'zod';
import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
export declare const REFERENCE_SOUND_RECEIPT = ".replication-sound.json";
declare const receiptSchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    origin: z.ZodLiteral<"reference">;
    method: z.ZodLiteral<"ffmpeg-pcm-s16le-stereo-48000-v1">;
    referenceFile: z.ZodString;
    sourceFingerprint: z.ZodString;
    audioSha256: z.ZodString;
    pcmSha256: z.ZodString;
    given: z.ZodString;
    authorizationSha256: z.ZodString;
}, z.core.$strict>;
export type ReferenceSoundReceipt = z.infer<typeof receiptSchema>;
export type StrictSoundSource = 'reference' | 'registered-voice';
/** Hash actual decoded samples, not container metadata or an unverified extraction receipt. */
export declare const referenceSoundPcmHash: (rt: Runtime, file: string) => Promise<string>;
/** Create one full-length lossless source soundtrack, with its real authorization and verified source binding. */
export declare const preserveReferenceSound: (rt: Runtime, o: {
    dir: string;
    reference: string;
    out: string;
    given: string;
}) => Promise<ReferenceSoundReceipt>;
/** Verify strict origins at fill/build. No sidecar means no new legacy authorization route. */
export declare const checkReplicationSound: (rt: Runtime, dir: string, file: string) => Promise<{
    source?: StrictSoundSource;
    problems: Problem[];
}>;
export declare const replicationSoundSource: (rt: Runtime, dir: string, file: string) => Promise<StrictSoundSource | undefined>;
/** Copy the strict reference receipt and its independent source when a fill copies its audio asset. */
export declare const copyReplicationSoundEvidence: (rt: Runtime, from: string, to: string, file: string) => Promise<void>;
export {};
