/**
 * Reads everything the preview shows from disk: the checked and resolved project (buildPage), the page with its
 * picture URLs moved under /project/, the two measurements, the draft notes and the score. Read-only: nothing here
 * writes a file. Results are cached until the watcher reports a change (bump).
 */
import type { Runtime } from '../../runtime';
import type { FootageHold } from '../cache/holds';
import type { Resolved } from '../types';
import type { PreviewState } from './protocol';
export interface SourceOptions {
    /** The project directory and the files below, as the user typed them (against rt.cwd). */
    projectDir: string;
    reference?: string;
    /** Measurement of our render and of the reference; when absent, the default names below are looked up in the project. */
    measure?: string;
    referenceMeasure?: string;
    /** Edit mode: the state carries video.json as written ("source"), which the page's form edits. */
    edit?: boolean;
    /** The server's hold on the frame directories its page shows (cache/holds.ts), kept current by every load. */
    hold?: FootageHold;
}
/** File names looked up in the project directory, in this order. The round trip writes measure.json and truth.json. */
export declare const RENDER_MEASURE_NAMES: readonly ["measure.json", "render.measure.json", "replica.measure.json"];
export declare const REFERENCE_MEASURE_NAMES: readonly ["reference.measure.json", "reference-measure.json", "truth.json"];
export declare const NOTES_FILE = "draft-notes.json";
export declare const PROJECT_FILE = "video.json";
/** Where the page loads project files from: /page sits at the root, so "project/x.png" is /project/x.png. */
export declare const PROJECT_URL_PREFIX = "project/";
export interface Loaded {
    state: PreviewState;
    page: {
        status: number;
        html: string;
    };
    /** Absolute paths whose change should reload the preview. */
    sources: string[];
}
/** The same timeline with every picture URL under /project/, so the page finds the files the server serves. */
export declare const withProjectUrls: (r: Resolved) => Resolved;
/** Reads everything once. generation is passed through to the state. */
export declare const loadAll: (rt: Runtime, o: SourceOptions, generation: number) => Promise<Loaded>;
export interface Loader {
    load(): Promise<Loaded>;
    /** Marks the cache stale; the next load reads everything again. Returns the new generation. */
    bump(): number;
    /** True when a change of this absolute path should reload the preview. */
    isSource(file: string): boolean;
    /** The absolute paths whose change should reload the preview, as of the last load. */
    sources(): string[];
}
export declare const createLoader: (rt: Runtime, o: SourceOptions) => Loader;
