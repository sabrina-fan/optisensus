/**
 * Everything a video project keeps that can be made again, and how it is bounded:
 *   .cache/video/<key>/            frames of the clips (cache/frames.ts): pruned by every build, dropped after a render
 *   .cache/render-chunks/<set>/    the shots of the last render with each setting (render/chunked.ts prunes inside a
 *                                  set); a set no render used for a day is removed here
 *   .studio/drafts/<hash>/         the media of a draft made for a desktop editor: removed by `popost video clean`
 *   .cache/peaks/<hash>.json       the Studio's waveform of a sound file (preview/peaks.ts): a few kB each, kept
 * ageProjectCaches is what every command that works in a project runs; cleanProject is `popost video clean`.
 */
import type { Runtime } from '../../runtime';
/** Records that a render used the chunk set now. */
export declare const markSetUsed: (rt: Runtime, dir: string) => Promise<void>;
export interface Kept {
    dirs: number;
    bytes: number;
}
export interface CacheSizes {
    bytes: number;
    frames: Kept;
    chunks: Kept;
    drafts: Kept;
}
/** What the project's caches take on the disk. root: the project directory, absolute. */
export declare const cacheSizes: (rt: Runtime, root: string) => Promise<CacheSizes>;
/**
 * What every command that works in a project does on its way out: the frame directories no build used for a day and
 * the chunk sets no render used for a day are removed. Cheap (a few directory listings, no picture is measured) and
 * never a failure of the command. root: the project directory, absolute.
 */
export declare const ageProjectCaches: (rt: Runtime, root: string) => Promise<void>;
export interface Cleaned {
    project: string;
    freedBytes: number;
    frames: Kept;
    chunks: Kept;
    drafts: Kept;
    /** What was left in place, and why. */
    kept?: string[];
}
/**
 * Removes the project's caches: the frame directories, the chunk sets and the draft folders, each only where it is
 * ours by name and content and no link leads to it. What a running preview or render shows stays, and so does anything
 * written in the last two minutes (a run in progress). Nothing else of the project is touched.
 */
export declare const cleanProject: (rt: Runtime, root: string, o?: {
    dryRun?: boolean;
}) => Promise<Cleaned>;
/** How deep `clean --all` looks below the directory it is given, and how many directories it opens at most. */
export declare const WALK_DEPTH = 6;
export declare const WALK_LIMIT = 20000;
/**
 * The video projects (directories with a video.json) at and below dir. A project is not looked into, links are not
 * followed, node_modules and .git are passed over. truncated: the walk stopped at WALK_LIMIT directories.
 */
export declare const findProjects: (rt: Runtime, dir: string) => Promise<{
    projects: string[];
    truncated: boolean;
}>;
