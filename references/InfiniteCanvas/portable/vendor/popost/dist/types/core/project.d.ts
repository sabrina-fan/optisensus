import type { Runtime } from '../runtime';
export declare const SCHEMA = "social-studio-project.v2";
export declare const MODES: readonly ["original", "strict"];
export type Mode = (typeof MODES)[number];
export declare const MANIFEST_NAME = "social-studio-project.json";
export declare const SAFE_ID: RegExp;
export declare const MAX_CANVAS = 16384;
/**
 * The heading under which design.md collects observations, and the prefix of the note `init` adds there. `build` reads
 * design.md by these two markers, so they are the same in every language.
 */
export declare const OBSERVATION_LOG = "## Observation log";
export declare const INIT_NOTE_PREFIX = "init:";
/** The first line `init` adds to design.md: the file is a starter until the design phase rewrites it. */
export declare const initDesignNote: () => string;
export declare class ProjectError extends Error {
    name: string;
}
export interface PageEntry {
    id: string;
    name: string;
    htmlPath: string;
    width: number;
    height: number;
    role?: string;
    [key: string]: unknown;
}
export interface AssetEntry {
    id: string;
    path: string;
    sha256: string;
    kind: string;
    [key: string]: unknown;
}
export interface Manifest {
    schema: string;
    version: number;
    mode: Mode;
    brief: string;
    designMd: string;
    pages: PageEntry[];
    assets: AssetEntry[];
    fonts: Record<string, unknown>[];
    sources: Record<string, unknown>[];
    concept: Record<string, unknown> & {
        status: string;
        prompt: string | null;
        fixture: string | null;
    };
    updatedAt: string | null;
    projectId: string;
    workflowVersion?: number;
    platform: string | null;
    language: string | null;
    provider: {
        channel: string;
        model: string | null;
        [key: string]: unknown;
    };
    reviews: Record<string, unknown>;
    revision: number;
    seriesReview?: unknown;
    [key: string]: unknown;
}
export declare class Project {
    readonly rt: Runtime;
    readonly root: string;
    readonly manifestPath: string;
    readonly pagesDir: string;
    readonly assetsDir: string;
    readonly exportsDir: string;
    readonly designMd: string;
    manifest: Manifest;
    private constructor();
    /** Absolute path of a project-relative path (manifest paths use forward slashes). */
    abs(rel: string): string;
    static create(rt: Runtime, root: string, brief: string, mode?: Mode, width?: number, height?: number): Promise<Project>;
    private writeDesignMd;
    static load(rt: Runtime, root: string): Promise<Project>;
    /** `font install` writes `fonts-manifest.json`; loading merges it into `manifest.fonts`. */
    private syncInstalledFonts;
    saveManifest(): Promise<void>;
    private skeletonHtml;
    addPage(pid: string, name: string, width?: number, height?: number): Promise<string>;
    page(pid: string): PageEntry;
    pageHtmlPath(pid: string): string;
    readPageHtml(pid: string): Promise<string>;
    /** Writing different HTML drops the page's visual review and the series review: they no longer match. */
    writePageHtml(pid: string, html: string): Promise<string>;
    addAssetBytes(data: Uint8Array, relName: string, kind?: string): Promise<AssetEntry>;
    /** The Skill's font library (assets/fonts/palette.json) and what this project has installed. */
    fonts(): Promise<Record<string, unknown>>;
    addSource(kind: string, note: string): Promise<void>;
    appendDesignNote(note: string): Promise<void>;
    setConcept(status: string, prompt?: string | null, fixture?: string | null): Promise<void>;
    /** A file the user named, relative to the working directory; a missing one is an `OsError` naming it. */
    private readReferenceFile;
    /** Copy a local reference image into `reference/`; the one composition contact sheet of a series is `concept`. */
    importReference(path: string, role?: string, pageId?: string | null, concept?: boolean): Promise<{
        kind: string;
        path: string;
        role: string;
        pageId: string | null;
        sha256: string;
    }>;
}
