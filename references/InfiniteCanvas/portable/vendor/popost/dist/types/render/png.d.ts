import type { Project } from '../core/project';
/** Python-style error names are kept: they are part of the `{"ok": false, "error": "Name: message"}` text agents see. */
export declare class RenderError extends Error {
    name: string;
}
/** `exports/p1.png` -> `exports/p1.render.json`, like `Path.with_suffix`. */
export declare const receiptPath: (project: Project, png: string) => string;
/** The PNG at `outPath` (default `exports/<pid>.png`) when the receipt proves it is the current render, else `null`. */
export declare const cachedPng: (project: Project, pid: string, outPath?: string) => Promise<string | null>;
/** What a render did: the PNG of each page, the pages screenshotted now and the ones served from their receipt. */
export interface RenderReport {
    paths: Record<string, string>;
    rendered: string[];
    unchanged: string[];
}
/**
 * PNG paths for `pids`, rendering only what has no current receipt (or all with `force`), all in one browser session.
 * `outPaths` maps a page id to an output file (absolute); everything else goes to `exports/<pid>.png`.
 */
export declare const renderPages: (project: Project, pids: readonly string[], outPaths?: Readonly<Record<string, string>>, force?: boolean) => Promise<RenderReport>;
/** `renderPages`, as page id -> PNG path. */
export declare const renderPagesPng: (project: Project, pids: readonly string[], outPaths?: Readonly<Record<string, string>>, force?: boolean) => Promise<Record<string, string>>;
export declare const renderPagePng: (project: Project, pid: string, out?: string, force?: boolean) => Promise<string>;
/** Every page's PNG in one ZIP (`<pageId>.png`, manifest order); default `exports/all.zip`. */
export declare const exportAllReport: (project: Project, outZip?: string, force?: boolean) => Promise<{
    zip: string;
} & Omit<RenderReport, "paths">>;
export declare const exportAll: (project: Project, outZip?: string, force?: boolean) => Promise<string>;
