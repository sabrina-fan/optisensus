import type { Runtime } from '../../runtime';
import type { FootageInfo, Problem, Project, Resolved } from '../types';
import type { LayoutFact, SceneFact } from '../page/contract';
export type { SceneFact } from '../page/contract';
export declare const ORIGIN = "http://video.popost.invalid";
/**
 * What a scene's page may do, sent with every HTML file of the project: its own inline styles and scripts and the
 * project's files, and no connection of any kind (no fetch, no socket, no form). The same header is sent by the
 * preview (preview/files.ts).
 */
export declare const SCENE_POLICY = "default-src 'self' data: blob: 'unsafe-inline'; connect-src 'none'; form-action 'none'; frame-src 'none'; object-src 'none'";
export type ImageFormat = 'png' | 'jpeg';
export interface Session {
    resolved: Resolved;
    project: Project;
    /** What the build read of each video material (size, sound, speech), by material id. */
    facts?: Readonly<Record<string, FootageInfo>>;
    /** What the build said besides errors (warnings), for the command that reports them. */
    problems: Problem[];
    /** The directories of the frame cache this page shows (their names in .cache/video). */
    footageDirs: string[];
    /** Viewport (and so picture) size in pixels: the scaled canvas, rounded down to even numbers for H.264. */
    width: number;
    height: number;
    /**
     * Applies frame n and takes a screenshot. Calls are queued, so concurrent calls never mix frames. When the page says
     * the picture is the one of the previous call (changed() of the runtime), that call's screenshot is returned again.
     */
    frame(n: number, format?: ImageFormat, quality?: number): Promise<Buffer>;
    /** Screenshots taken and screenshots returned again, so far. */
    counts(): {
        taken: number;
        reused: number;
    };
    /** The page's layout(): every text item's lines and ink (runtime/contract.ts). */
    layout(): Promise<LayoutFact[]>;
    /**
     * What every scene base looks like right now: its size, the marked places whose text is not drawn whole and its
     * texts (page/fit.ts). at.frame: applies that frame first, without a screenshot (the next frame() still compares
     * with the last screenshot); at.segment: only the scene of that segment.
     */
    scenes(at?: {
        frame?: number;
        segment?: number;
    }): Promise<SceneFact[]>;
    /** Errors the page and its scenes have thrown so far (a script error, a file that did not load). */
    errors(): string[];
    /**
     * Applies frame n without a screenshot and returns the page's state() (page/contract.ts): what a render keeps the
     * pictures it drew by (chunks.ts). The next frame() takes a screenshot of its own.
     */
    state(n: number): Promise<{
        markup: string;
        scenes: {
            segment: number;
            seconds: number;
        }[];
    }>;
    /**
     * Frame n drawn once per colour of grounds (PNGs), with the picture or footage of segment `segment` (its id) taken
     * away and its layer painted that colour, and every item hidden: where the pictures differ, the base shows through
     * what lies over it (its overlay; render/openings.ts). The next frame() takes a screenshot of its own.
     */
    seeThrough(n: number, segment: string, grounds: readonly string[]): Promise<Buffer[]>;
    /** The browser that draws, name and version: another one may draw the same page otherwise. */
    browser: string;
    /** The files of the project the page and its scenes have asked for so far, relative to the project directory. */
    served(): string[];
    close(): Promise<void>;
}
/** The project has errors, so nothing was opened. problems: all of them, warnings too, for whoever reports them. */
export declare class ProjectError extends Error {
    name: string;
    readonly problems: Problem[];
    constructor(message: string, problems: Problem[]);
}
/**
 * Scenes of the project did not load (their page, or a picture in them). problems: one per failure, at the segment
 * whose scene it is, naming the path as written and where it led.
 */
export declare class SceneLoadError extends ProjectError {
    name: string;
}
export interface SessionOptions {
    source?: unknown;
    scale?: number;
    /** false: take a screenshot of every frame, also when the page says the picture did not change. */
    reuse?: boolean;
    /** Interactive thumbnails prepare only their requested scene; exports still validate and prepare every scene. */
    lazyScenes?: boolean;
    /**
     * false: the footage's frames are not extracted when the browser can play its files (a page whose pictures are
     * taken away, seeThrough); a frame then shows no footage.
     */
    pictures?: boolean;
}
/** projectDir: as the user typed it, against rt.cwd. The caller closes the session. */
export declare const openSession: (rt: Runtime, projectDir: string, opts?: SessionOptions) => Promise<Session>;
