import type { Runtime } from '../../runtime';
import { type Renderer } from '../render/index';
import type { Resolved } from '../types';
/**
 * The pictures a saved project is shown by where nothing can draw it: a cover, and one still for every shot. They are
 * drawn here, on the machine that has the browser, when the project is saved to the cloud, and travel with its files;
 * the web page that lists projects and the hosted Studio's timeline show them as they are.
 *
 * `.studio/stills/cover.jpg` is the frame a few seconds in (the first frame is often black or a title card still
 * fading in). `.studio/stills/f000045.jpg` is the middle frame of a shot, named as `popost video frame` names frames:
 * the very frame the Studio asks `/api/thumbnail?frame=45` for, so a host finds a shot's still by its frame number.
 */
export declare const STILLS_DIR = ".studio/stills";
export declare const COVER_FILE = "cover.jpg";
/** The long edge of the cover and of a shot's still, in pixels; a smaller canvas is drawn as it is. */
export declare const COVER_EDGE = 1280;
export declare const SHOT_EDGE = 320;
/** A project with more shots than this gets stills for the first ones only: a save must stay a matter of seconds. */
export declare const MAX_SHOT_STILLS = 200;
export interface StillFile {
    path: string;
    hash: string;
    bytes: number;
    absolute: string;
}
type Open = (rt: Runtime, dir: string, opts: {
    scale?: number;
    lazyScenes?: boolean;
}) => Promise<Renderer>;
/** The cover's frame: three seconds in, or a tenth of the way for a video shorter than half a minute. */
export declare const coverFrame: (resolved: Pick<Resolved, "frames" | "canvas">) => number;
/** The middle frame of every shot, each once, in order: what the Studio's timeline and shot list ask for. */
export declare const shotFrames: (resolved: Pick<Resolved, "frames" | "segments">) => number[];
/**
 * The project's cover and shot stills as files to save with it, drawn only when the project changed since they were
 * last drawn (`fingerprint`: the source and the content of its files). Never throws: a machine without a browser, or a
 * project that cannot be drawn, saves without stills, and `problem` says why.
 */
export declare const projectStills: (rt: Runtime, dir: string, resolved: Resolved, fingerprint: string, open?: Open) => Promise<{
    files: StillFile[];
    problem?: string;
}>;
export {};
