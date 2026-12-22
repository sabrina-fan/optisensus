import type { Runtime } from '../../runtime';
import type { SfxSound } from './catalogue';
export declare const sfxCacheDir: (rt: Runtime) => string;
/** An effect that could not be had: a failed download, or bytes that are not the catalogue's. */
export declare class SfxUnavailable extends Error {
    name: string;
}
/**
 * The bytes of a sound of the catalogue: from the cache when the file there is the catalogue's, else downloaded,
 * checked and kept. from: where they came from.
 */
export declare const cachedSound: (rt: Runtime, s: SfxSound) => Promise<{
    bytes: Uint8Array;
    file: string;
    from: "cache" | "download";
}>;
