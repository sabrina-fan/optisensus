/**
 * Local disk state of the shared project canvas (port of `canvas_bridge.py`): the project as the editor sees it (manifest
 * with every page's HTML), its revision, the first-open snapshot, a short history, feedback notes, and the editor's HTML
 * page with the deployment settings injected. State lives in the project, never only in the browser.
 */
import type { Manifest, Project } from '../core/project';
export type ProjectPayload = Manifest & {
    pages: (Manifest['pages'][number] & {
        html: string;
    })[];
};
export declare const STATE_DIR = ".popost-editor";
/** Python `json.dumps(sort_keys=True)`: the same value always gives the same text, whatever the key order. */
export declare const stableJson: (value: unknown) => string;
export declare const canvasPayload: (project: Project) => Promise<ProjectPayload>;
/** Changes whenever any page file, font entry or manifest field changes: the editor echoes it back on save. */
export declare const payloadRevision: (payload: ProjectPayload) => string;
export declare const canvasRevision: (project: Project) => Promise<string>;
/** The project as it was when the editor first opened it (kept even after pages are deleted). */
export declare const canvasInitial: (project: Project) => Promise<{
    manifest: ProjectPayload;
    createdAt: string;
}>;
/** Keep the project as it was before a save; only the newest few are retained. */
export declare const canvasBackup: (project: Project) => Promise<void>;
export declare class NoteError extends Error {
    name: string;
}
type Note = Record<string, unknown>;
export interface NoteOperation {
    op: string;
    note?: Note;
    id?: unknown;
    patch?: Note;
}
/** Feedback notes of the project; `operations` (add / update / delete) are applied and saved first. */
export declare const canvasNotes: (project: Project, operations?: readonly NoteOperation[]) => Promise<{
    notes: Note[];
    command: string;
}>;
/** The editor's `index.html` with this project's settings injected; the editor's own HTML/CSS/JS stays shared. */
export declare const editorHtml: (project: Project, source: string, query?: string, cloud?: "keyed" | "paused" | "anonymous" | "off") => string;
export {};
