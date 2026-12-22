import type { Runtime } from '../../runtime';
import { type ReplicationEvidence } from './contract';
type Media = NonNullable<ReplicationEvidence['media']>;
type Kind = ReplicationEvidence['kind'];
/** A mistake in what was asked (a file, a place), said to the user as it is. */
export declare class BooksError extends Error {
    name: string;
}
/** The media kind of a file by its extension: a video, a picture (frame), a sound, or data (JSON, HTML, text …). */
export declare const mediaOf: (rt: Runtime, file: string) => Media;
export interface BoundEvidence {
    evidence: ReplicationEvidence;
    copied?: string;
}
/**
 * The evidence entry of a file for dir (a reference, template or project directory): its path in dir, or a copy at
 * replication-evidence/<sha256><ext> when it is outside (as template copies keep theirs); its SHA-256; its media kind.
 * frame: a frame of a video; at: seconds of a video or a sound.
 */
export declare const bindEvidence: (rt: Runtime, dir: string, file: string, o: {
    detail: string;
    kind?: Kind;
    frame?: number;
    at?: [number, number];
}) => Promise<BoundEvidence>;
/**
 * A list of evidence with e in it: an entry of the same file with other bytes (a stale hash) goes, and so does one of
 * the same file, frame and seconds (e replaces it).
 */
export declare const withEvidence: (list: readonly ReplicationEvidence[], e: ReplicationEvidence) => ReplicationEvidence[];
/** The places --add knows, for messages. */
export declare const PLACES = "audio, visual, inventory, music, scope, event:<id> (replication.json); plan:visual, plan:event:<id> (replication.plan.json); review:audio, review:visual, review:join-<frame>, review:event:<id> (replication.review.json)";
export interface BoundReference {
    file: string;
    sha256: string;
    fps: number;
    frames: number;
}
/**
 * The copy of the bound reference that replication init keeps in the directory (replication-evidence/source-<sha>…),
 * found by the contract's fingerprint among its evidence and that folder and checked against its bytes, with the
 * contract's clock.
 */
export declare const boundReference: (rt: Runtime, dir: string) => Promise<BoundReference>;
/**
 * Binds every event of the contract that has a span and no evidence to the bound reference at those frames: the
 * agent wrote the event after watching it; the CLI writes the entry (file, SHA-256, seconds). Events without a span
 * are named with what to do.
 */
export declare const bindEventSpans: (rt: Runtime, dir: string) => Promise<{
    bound: string[];
    skipped: {
        id: string;
        why: string;
    }[];
}>;
/** The file of a place, relative to the directory. */
export declare const fileOfPlace: (where: string) => string;
/**
 * Puts e at a place of one of the directory's files (PLACES) and writes the file; a stale entry of the same file goes
 * (withEvidence). The file must exist: replication init, the plan the agent wrote, or replication review make them.
 */
export declare const addEvidence: (rt: Runtime, dir: string, where: string, e: ReplicationEvidence) => Promise<string>;
export {};
