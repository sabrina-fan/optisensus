/**
 * `.popost-editor/cloud.json`: what the last cloud sync of a project left behind. It holds the web deck's address, the
 * project's fingerprint at that moment (so "unsynced local changes" is a cheap comparison) and the uploaded pictures by
 * content hash (so an unchanged picture is never uploaded twice). It never holds a credential. The directory is already
 * left out of project ZIPs.
 */
import type { Project } from '../core/project';
export interface CloudRecord {
    readonly projectId: string;
    /** Identifies the authenticated account and API that own this link. */
    readonly accountScope?: string;
    readonly deckId?: string;
    readonly webUrl?: string;
    readonly assetsUrl?: string;
    readonly version?: number;
    /** The project's `canvasRevision` taken just before the last successful sync's export. */
    readonly fingerprint?: string;
    /** Exported content and the bytes of every referenced picture at the last sync. */
    readonly contentHash?: string;
    /** SHA-256 of a picture's bytes -> the upload id the platform gave it. */
    readonly assets: Readonly<Record<string, string>>;
    readonly syncedAt?: string;
}
export declare const cloudFile: (project: Project) => string;
/** The record of this project, or `null` when there is none, it is unreadable, or it belongs to another project id. */
export declare const readCloudRecord: (project: Project) => Promise<CloudRecord | null>;
export declare const writeCloudRecord: (project: Project, record: CloudRecord) => Promise<void>;
/** Whether the record describes a finished sync (a deck exists on the web). */
export declare const isSynced: (record: CloudRecord | null) => record is CloudRecord & {
    deckId: string;
    webUrl: string;
};
