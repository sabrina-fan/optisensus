import type { Runtime } from '../runtime';
export declare const MAX_PICTURES = 8;
export declare const MAX_PICTURE_BYTES: number;
export declare const MAX_VIDEO_BYTES: number;
export type MediaRole = 'input' | 'result';
/** Where the project records the file. */
export type MediaFrom = 'product' | 'cast' | 'anchor' | 'character' | 'reference' | 'upload' | 'render' | 'studio-export';
export type SkipReason = 'too-large' | 'over-limit' | 'unsupported-type' | 'unreadable';
interface Candidate {
    readonly role: MediaRole;
    readonly from: MediaFrom;
    /** Absolute. */
    readonly file: string;
}
export interface MediaFile extends Candidate {
    readonly name: string;
    readonly contentType: string;
    readonly bytes: number;
    readonly sha256: string;
    readonly data: Uint8Array;
}
export interface SkippedMedia extends Candidate {
    readonly reason: SkipReason;
    readonly bytes?: number;
}
export interface ProjectMedia {
    readonly files: readonly MediaFile[];
    readonly skipped: readonly SkippedMedia[];
}
/** The video's type by its first box: `ftyp` (MP4; QuickTime when its brand is `qt  `), or an older QuickTime atom. */
export declare const sniffVideoMime: (head: Uint8Array) => string | null;
/** The media of the project in `root`, read and capped; the same in the dry run and the upload. */
export declare const collectMedia: (rt: Runtime, root: string) => Promise<ProjectMedia>;
export {};
