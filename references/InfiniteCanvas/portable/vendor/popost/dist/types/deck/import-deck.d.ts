import type { Runtime } from '../runtime';
import type { DeckSession } from './types';
export interface ImportDeckOptions {
    /** Replaces the Chromium-backed converter (tests). */
    readonly session?: DeckSession;
}
export interface ImportDeckResult {
    /** Pages in the project now. */
    readonly pages: number;
    /** Existing pages whose content changed (files rewritten, reviews and renders dropped). */
    readonly changed: string[];
    readonly added: string[];
    readonly removed: string[];
}
/**
 * Bring the project at `dir` (relative to `rt.cwd`) in line with an editor document. Throws `ValueError` for a document
 * without a slide or with a bad page size, `ProjectError` for a directory that is not a project. A document that matches
 * the project writes nothing.
 */
export declare const importDeck: (rt: Runtime, dir: string, html: string, options?: ImportDeckOptions) => Promise<ImportDeckResult>;
