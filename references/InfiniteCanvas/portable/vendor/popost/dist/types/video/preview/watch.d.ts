/**
 * Watches the files the preview shows (video.json, the materials, the measurements, the notes) for changes. The
 * runtime has no file watcher, so their size and modification time are read every POLL_MS: a few stats per round,
 * because only the files the preview reads are looked at, not the whole directory. Every file that changed between
 * two rounds is reported in one call, so an editor's save (a temporary file renamed over the old one) is one reload.
 */
import type { Runtime } from '../../runtime';
/**
 * Half a second: a save shows in the page about as fast as one can switch to it, and a round costs a stat per file
 * (a project names a few dozen at most).
 */
export declare const POLL_MS = 500;
export interface WatchOptions {
    /** The absolute paths to watch, asked again every round (the list follows video.json). */
    paths: () => Iterable<string>;
    /** The absolute paths that changed since the last call. */
    onChange: (changed: ReadonlySet<string>) => void;
    intervalMs?: number;
}
export interface Watcher {
    close(): void;
}
export declare const watchSources: (rt: Runtime, o: WatchOptions) => Watcher;
