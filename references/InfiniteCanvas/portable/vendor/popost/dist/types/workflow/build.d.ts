import { type Project } from '../core/project';
export interface BuildReport {
    structureReady: boolean;
    visualQa: 'pending' | 'reviewed-by-agent';
    readyToDeliver: boolean;
    mode: string;
    blockers: string[];
    reviewGaps: string[];
    warnings: string[];
    concept: Record<string, unknown>;
}
interface Canvas {
    found: boolean;
    layers: string[];
}
/** Does the page have a `post`/`page` root class, and which `data-layer-id`s does it declare. */
export declare const scanCanvas: (html: string) => Canvas;
/** Run every structural check, write `build-report.json` next to the manifest and return the report. */
export declare const buildProject: (project: Project, conceptOff?: boolean) => Promise<BuildReport>;
/**
 * Environment report. Python probed its modules (`playwright`, `PIL`); here nothing is imported dynamically, so only
 * what is knowable without launching a browser is reported: the renderer ships with the package, and whether this host
 * can start a local editor server or hands the project to its own editor.
 */
export declare const doctor: (project: Project) => Promise<{
    project: string;
    mode: "original" | "strict";
    pages: string[];
    assets: number;
    fonts: Record<string, unknown>;
    concept: Record<string, unknown> & {
        status: string;
        prompt: string | null;
        fixture: string | null;
    };
    deps: {
        playwright: boolean;
        localProcesses: boolean;
    };
    editorHost: string | null;
    planAttached: boolean;
}>;
export {};
