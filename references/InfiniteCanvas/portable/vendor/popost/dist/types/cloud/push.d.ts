import type { DeckSession } from '../deck/types';
import { type PopostClient } from '../providers/api';
import type { Runtime } from '../runtime';
import { type CloudRecord } from './state';
export declare const MAX_HTML_CHARS = 2000000;
export declare const MAX_ASSETS = 100;
export declare const TITLE_CHARS = 120;
/** The `../assets/<file>` URLs of an exported document, as written, each once, in order of appearance. */
export declare const assetUrlsOf: (html: string) => string[];
export interface PushOptions {
    readonly dir: string;
    readonly client: PopostClient;
    readonly force?: boolean;
    /** When presenting, scope the saved link to the authenticated account so unchanged local content can reopen it. */
    readonly accountScope?: string;
    readonly locale?: 'en' | 'zh';
    /** Replaces the Chromium-backed converter (tests). */
    readonly session?: DeckSession;
}
export interface PushResult {
    readonly deckId: string;
    readonly webUrl: string;
    readonly version: number;
    readonly changed: boolean;
    readonly created: boolean;
    readonly pages: number;
    readonly assets: {
        readonly uploaded: number;
        readonly reused: number;
    };
    readonly record: CloudRecord;
}
/** The positions the platform named as stale in a list of the request: `INVALID_REQUEST` with `issues[].path = <list>.<i>.uploadId`. */
export declare const staleIndexes: (error: unknown, list: string) => number[];
/** The asset positions the platform named as stale: `assets.<i>.uploadId`. */
export declare const staleAssetIndexes: (error: unknown) => number[];
/** The file positions of a video project the platform named as stale: `video.files.<i>.uploadId`. */
export declare const staleFileIndexes: (error: unknown) => number[];
/** Export, upload, sync. Throws `PopostApiError` for a platform refusal (`DECK_CONFLICT` among them) and `CloudError` otherwise. */
export declare const pushProject: (rt: Runtime, options: PushOptions) => Promise<PushResult>;
