/**
 * The lifetime of the frame cache (<project>/.cache/video/<key>/, written by compile/footage.ts). Everything in it can
 * be extracted again from the project's clips, so it is kept only while it saves work:
 *   - a build removes the directories of clips the project no longer has (another file, size or date), the ones no
 *     build used for a day, and, above the size cap, the least recently used ones this build does not show;
 *   - a whole render removes what it extracted once the MP4 is written;
 *   - nothing is removed that a running preview or render shows (holds.ts), that another run wrote after this one
 *     started, that lies behind a link, or that holds anything but frame pictures.
 * Each directory carries a mark (.used): the clip it was extracted from and when a build last used it. The time is
 * the mark's content, not the file's date, so it reads the same on every file system.
 */
import type { Runtime } from '../../runtime';
export { isPlainInside } from './holds';
/** Where frame pictures go, relative to the project directory. */
export declare const FOOTAGE_CACHE = ".cache/video";
export declare const USED_MARK = ".used";
/** The size cap of one project's frame cache, in MB; POPOST_VIDEO_CACHE_MAX_MB overrides it. */
export declare const CACHE_MAX_MB = 2048;
/** A directory no build used for this long is removed by any command that works in the project. */
export declare const CACHE_MAX_AGE_MS: number;
export declare const capBytes: (rt: Runtime) => number;
/** One directory of the cache that is ours to remove. */
export interface FrameDir {
    key: string;
    /** The size of its pictures; 0 when it was not measured. */
    bytes: number;
    /** When a build last used it (ms): the mark's time, or the directory's date for one written before marks. */
    used: number;
    /** The clip it holds frames of (sourceId); absent for a directory without a mark. */
    source?: string;
}
/** Records that a build uses the directory now. source: the clip (sourceId). */
export declare const markUsed: (rt: Runtime, dir: string, source: string, now: number) => Promise<void>;
/** The directories of the project's frame cache that are ours. measure: also read every picture's size. */
export declare const listFrameDirs: (rt: Runtime, root: string, measure?: boolean) => Promise<FrameDir[]>;
export interface SweepRules {
    /** The directories this run shows. */
    needed: ReadonlySet<string>;
    /** The clips the project has now (sourceId); absent when the run did not read them, then no directory counts as stale. */
    sources?: ReadonlySet<string>;
    /** The directories a running preview or render shows. */
    held: ReadonlySet<string>;
    /** When this run started: what was used since by another run stays. */
    started: number;
    now: number;
    /** Infinity: no size cap (a run that does not know what the timeline shows). */
    capBytes: number;
    /** The final video is written: what this run showed goes too. */
    drop?: boolean;
}
export interface SweepPlan {
    remove: FrameDir[];
    /** Set when what this run shows is alone larger than the cap: it stays, and the command says so. */
    over?: {
        neededBytes: number;
        capBytes: number;
    };
}
/** Which directories go. A function of its arguments, so that every rule can be tested without a disk. */
export declare const planSweep: (dirs: readonly FrameDir[], rules: SweepRules) => SweepPlan;
export interface SweepOptions {
    needed?: readonly string[];
    sources?: readonly string[];
    /** When the run started (ms). */
    started: number;
    /** Infinity leaves the size out, and the pictures unmeasured. Default: capBytes(rt). */
    capBytes?: number;
    drop?: boolean;
    /** The hold of this run itself, which does not protect anything from it. */
    ownHold?: string;
    /** Say what would go, remove nothing. */
    dryRun?: boolean;
}
export interface SweepResult {
    removed: FrameDir[];
    freedBytes: number;
    /** What is left, measured (0 when the pictures were not measured). */
    bytes: number;
    over?: {
        neededBytes: number;
        capBytes: number;
    };
}
/** Applies planSweep to the project's frame cache. root: the project directory, absolute. */
export declare const sweepFrames: (rt: Runtime, root: string, o: SweepOptions) => Promise<SweepResult>;
