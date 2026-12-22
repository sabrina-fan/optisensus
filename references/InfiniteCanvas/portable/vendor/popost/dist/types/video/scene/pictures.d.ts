/**
 * Pictures for a model that reads them: one frame of a video, or a PNG the renderer drew, as a small JPEG data URL.
 * Frames go to the model inside the request; nothing is uploaded anywhere else. The scene writer and the plan step
 * (plan/see.ts, which re-exports them) both use these.
 */
import type { Runtime } from '../../runtime';
/** Times inside a shot to look at: spread evenly, away from its two ends (where a transition may still show). */
export declare const lookTimes: (start: number, end: number, n: number) => number[];
/** One frame of a video, or a picture file (seconds undefined), as a JPEG data URL whose longer side is maxSide. */
export declare const pictureUrl: (rt: Runtime, file: string, maxSide: number, seconds?: number) => Promise<string>;
/** A PNG in memory (a frame the renderer drew) as a small JPEG data URL. */
export declare const pngUrl: (rt: Runtime, png: Uint8Array, maxSide: number) => Promise<string>;
