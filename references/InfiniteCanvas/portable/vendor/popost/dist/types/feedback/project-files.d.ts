import type { Runtime } from '../runtime';
import type { Cleaner } from './clean';
export declare const MAX_DEPTH = 6;
export declare const MAX_LISTED = 2000;
export declare const DOCUMENT_MAX_BYTES: number;
export declare const DOCUMENTS_MAX_BYTES: number;
export interface ListedFile {
    readonly path: string;
    readonly bytes: number;
}
export interface ProjectFiles {
    /** Every file found, POSIX paths relative to the project. */
    readonly files: readonly ListedFile[];
    /** The text that goes, by relative path. */
    readonly documents: Readonly<Record<string, string>>;
    /** More files than MAX_LISTED: the list stops there. */
    readonly listTruncated: boolean;
}
export declare const collectProjectFiles: (rt: Runtime, root: string, cleaner: Cleaner) => Promise<ProjectFiles>;
