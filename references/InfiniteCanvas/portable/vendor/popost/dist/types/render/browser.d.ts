import { type Browser, type BrowserServer } from 'playwright-core';
import type { BrowserProfile } from '../runtime';
export declare class BrowserUnavailableError extends Error {
    name: string;
}
/** Existing browser candidates, preserving an explicit executable selection. */
export declare const chromiumCandidates: (env: Readonly<Record<string, string | undefined>>) => string[];
/** The first discovered executable; launch also verifies it and can try another installed browser. */
export declare const findChromium: (env: Readonly<Record<string, string | undefined>>) => string | null;
/**
 * The arguments of a launch. rasterThreads: for video frames, Chrome's raster threads from the CPU budget (1 to 4).
 * Chrome sizes its pools by the machine's processor count; under a CPU quota of one processor on 8, the render of the
 * showcase cost 33 s of Chrome's CPU and took 75 to 78 s with Chrome's own count, and 28.6 s and 61 s with one raster
 * thread. Pinned to one processor it makes no difference (51 s either way).
 */
export declare const chromiumArgs: (profile: BrowserProfile, o?: {
    rasterThreads?: number;
}) => string[];
/** Video jobs own an ephemeral browser process; a stalled graceful shutdown must not leave it behind. */
export declare const closeOwnedBrowser: (server: Pick<BrowserServer, "close" | "kill">, graceMs?: number) => Promise<void>;
export declare const launchChromium: (env: Readonly<Record<string, string | undefined>>, profile?: BrowserProfile, o?: {
    rasterThreads?: number;
}) => Promise<Browser>;
