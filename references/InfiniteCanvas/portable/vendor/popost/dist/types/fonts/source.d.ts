import type { Runtime } from '../runtime';
import { type FontLibrary } from './palette';
export declare const DEFAULT_FONT_BASE_URL = "https://static.popost.ai/fonts/popost";
/** The bytes of `relPath` (relative to the font library root, forward slashes); `hash` is checked when given. */
export declare const readFontAsset: (rt: Runtime, lib: FontLibrary, relPath: string, hash?: string) => Promise<Uint8Array>;
/** `fn` over `items` with at most `limit` running at once; results keep the order of `items`. */
export declare const mapLimit: <T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>) => Promise<R[]>;
