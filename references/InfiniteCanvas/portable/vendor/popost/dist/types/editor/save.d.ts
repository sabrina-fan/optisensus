import { type Project } from '../core/project';
/** A request the caller got wrong (HTTP 400); named like the Python `ValueError` it replaces. */
export declare class SaveError extends Error {
    name: string;
}
export interface SavedPage {
    id: string;
    sha256: string;
}
/** Validate and write all pages of `data` (`{pages: [{id, name?, width?, height?, role?, html}]}`). */
export declare const savePayload: (project: Project, data: unknown) => Promise<SavedPage[]>;
