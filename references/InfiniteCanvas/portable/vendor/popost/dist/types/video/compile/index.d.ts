/**
 * Project directory -> page: read video.json, parse, read the video materials (probe) and the words files, check,
 * resolve, extract the video frames the timeline shows (compile/footage.ts), compile. Errors among the problems mean
 * no page.
 */
import type { Runtime } from '../../runtime';
import type { FootageInfo, Problem, Project, Resolved } from '../types';
import { type FootageStats } from './footage';
import type { FootageHold } from '../cache/holds';
export { compilePage } from './page';
export { loadWords } from './words';
export interface BuiltPage {
    html?: string;
    /** The timeline the page plays, with the frame directory of every video material set. */
    resolved?: Resolved;
    /** The parsed project (absent when video.json could not be read or parsed). */
    project?: Project;
    problems: Problem[];
    /** What the build did with video frames (absent when the project shows no video). */
    footage?: FootageStats;
    /** What the build read from each video material's file (probe), by material id. */
    facts?: Record<string, FootageInfo>;
}
export interface BuildOptions {
    /** Interactive Studio decodes source video directly; exports still extract deterministic frame pictures. */
    nativeFootage?: boolean;
    /** Render scale: the page's size, and the size video frames are extracted at. Default 1. */
    scale?: number;
    /** An immutable JSON snapshot, supplied by Studio exports. Assets still resolve against projectDir. */
    source?: unknown;
    /** Fetch the effects of the catalogue the project names and does not have yet (render, preview, draft export). */
    fetchEffects?: boolean;
    /** The caller shows the page for longer than the build: the frame directories it shows are named in this hold (cache/holds.ts). */
    hold?: FootageHold;
    /** Only the checked timeline (resolved, project, facts): no video frames are extracted and no page is compiled. */
    timelineOnly?: boolean;
}
/** projectDir: as the user typed it (the problems name it so), against rt.cwd. */
export declare const buildPage: (rt: Runtime, projectDir: string, opts?: BuildOptions) => Promise<BuiltPage>;
