import type { Runtime } from '../runtime';
import type { DeckSession } from './types';
export interface ExportDeckOptions {
    /** Where to write the document, relative to the working directory. Default `<project>/exports/deck.html`. */
    readonly out?: string;
    /** Replaces the Chromium-backed converter (tests). */
    readonly session?: DeckSession;
}
export interface ExportDeckResult {
    /** Absolute path of the written document. */
    readonly file: string;
    readonly pages: number;
    /** The document itself, so a host need not read the file back. */
    readonly html: string;
}
/**
 * Write the editor document of the project at `dir` (relative to `rt.cwd`). Throws `ValueError` for a page the editor
 * cannot compile (no canvas root, an external resource, a stylesheet that is not in the project) and `ProjectError` for a
 * directory that is not a project.
 */
export declare const exportDeck: (rt: Runtime, dir: string, options?: ExportDeckOptions) => Promise<ExportDeckResult>;
