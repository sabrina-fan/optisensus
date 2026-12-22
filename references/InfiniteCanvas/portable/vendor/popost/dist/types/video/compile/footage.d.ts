import type { Runtime } from '../../runtime';
import type { FootageFacts, FootageInfo, Project, Resolved } from '../types';
import { type FootageColour } from '../media/footage';
import type { FootageHold } from '../cache/holds';
export { FOOTAGE_CACHE } from '../cache/frames';
export interface FootageProbe {
    /** Codecs that common browsers decode directly; other sources keep extracted frame pictures. */
    native?: Record<string, boolean>;
    /** For check and resolve. */
    info: Record<string, FootageInfo>;
    colour: Record<string, FootageColour>;
}
export interface FootageStats {
    /** Pictures written by this build, and pictures found in the cache. */
    extracted: number;
    reused: number;
    ms: number;
    /** The size of the frame cache after the build, and what the build removed from it. */
    cacheBytes?: number;
    freedBytes?: number;
    /** Set when the frames this timeline shows are alone larger than the cache's size cap: they stay. */
    overCap?: {
        neededBytes: number;
        capBytes: number;
    };
}
export interface ExtractOptions {
    /** The render scale, so a half-size render extracts half-size pictures. */
    scale?: number;
    /** The caller shows the pictures for longer than the build (a render page, the preview): the directories are named in it before anything is removed. */
    hold?: FootageHold;
}
/** Reads every video material whose file lies inside the project and exists (check reports the others). */
export declare const probeFootage: (rt: Runtime, project: Project, projectDir: string) => Promise<FootageProbe>;
/**
 * The size to extract a material's frames at: as large as its largest use needs on the canvas times the render scale
 * (a base fills the canvas, grown by its camera; an item fills its box), never larger than the source.
 */
export declare const extractSize: (r: Resolved, id: string, src: Pick<FootageFacts, "width" | "height">, scale?: number) => {
    width: number;
    height: number;
};
/**
 * Extracts the frames the timeline shows (missing ones only) and returns the timeline with each footage's dir set,
 * then removes from the cache what this state of the project no longer needs (never a failure of the build).
 */
export declare const extractFootage: (rt: Runtime, r: Resolved, projectDir: string, probed: FootageProbe, opts?: ExtractOptions) => Promise<{
    resolved: Resolved;
    stats: FootageStats;
}>;
/**
 * A build that shows no extracted frames (no video, or the Studio playing the clips themselves): the caller's hold
 * names nothing, and the cache loses the directories of clips the project no longer has.
 */
export declare const releaseFootage: (rt: Runtime, r: Resolved, projectDir: string, opts?: ExtractOptions) => Promise<void>;
