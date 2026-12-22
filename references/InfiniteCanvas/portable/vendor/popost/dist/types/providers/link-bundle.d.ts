import type { Runtime } from '../runtime';
import { type JsonRecord } from './base';
import { PopostApiError } from './errors';
import type { SavedVideo } from './link-video';
export interface RemoteImage {
    readonly url: string;
    readonly mimeType?: string;
    readonly width?: number;
    readonly height?: number;
    readonly alt?: string;
}
export interface PostPlan {
    readonly platform: string;
    /** `video`: the pictures are the cover only, the file is fetched separately (link-video.ts); null when the server did not say */
    readonly kind: 'images' | 'video' | null;
    readonly sourceUrl: string;
    readonly title: string;
    readonly text: string;
    readonly tags: string[];
    readonly author: JsonRecord;
    readonly stats: JsonRecord;
    readonly publishedAt: string | null;
    readonly note: string | null;
    readonly inspirationId: string | null;
    readonly images: RemoteImage[];
}
export interface SavedImage {
    readonly index: number;
    readonly file: string;
    readonly path: string;
    readonly mimeType: string;
    readonly sha256: string;
    readonly bytes: number;
    readonly width?: number;
    readonly height?: number;
    readonly alt?: string;
}
/** An answer that cannot be used (nothing is guessed from it). */
export declare const badResponse: (message: string) => PopostApiError;
/** The post of a succeeded task. `fallbackUrl` (the link the user gave) stands in for a missing `sourceUrl`. */
export declare const planPost: (post: JsonRecord, fallbackUrl: string | undefined, note: string | undefined) => PostPlan;
/** The post with its pictures' remote URLs, for `--no-download` (the URLs are short-lived). */
export declare const remoteView: (plan: PostPlan) => JsonRecord;
export interface Downloaded {
    readonly saved: SavedImage[];
    /** Why the download stopped before the last picture, or `null`. */
    readonly failure: string | null;
}
/**
 * Downloads the pictures in order into `outDir` (no Authorization; each at most `MAX_DOWNLOAD_BYTES`; the type comes
 * from the file header, never from the URL or the server's word). Stops at the first picture that fails and keeps the
 * ones before it. `retry` is what the user is told to do about a failure.
 */
export declare const downloadPictures: (rt: Runtime, images: readonly RemoteImage[], outDir: string, retry: string) => Promise<Downloaded>;
/**
 * The PostBundle for a downloaded post; its resources are the files in `saved` and the post's `video`, as paths relative
 * to the bundle file. Pages (`pageOrder`) are the pictures only: a video post's one picture is its cover.
 */
export declare const buildBundle: (rt: Runtime, plan: PostPlan, saved: readonly SavedImage[], video?: SavedVideo) => JsonRecord;
