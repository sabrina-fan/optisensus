/**
 * measureVideo: any video file to a Measure (types.ts). Two decodes run side by side: every frame as a small rgb
 * thumbnail (boundaries, rhythm, signature, colour, event timing) and up to 15 frames per second at four times the
 * area (camera, motion events). The same file always gives the same Measure, byte for byte as JSON.
 */
import type { Runtime } from '../../runtime';
import type { OnStage } from '../progress';
import type { Measure } from '../types';
import { detectBoundaries } from './boundaries';
/** Pixels of the every-frame thumbnail (72 x 128 for a portrait 9:16 video) and of the detail pass (144 x 256). */
export declare const THUMB_AREA = 9216;
export declare const DETAIL_AREA = 36864;
/** The detail pass keeps every k-th frame, k = ceil(fps / 15). */
export declare const DETAIL_FPS = 15;
export interface MeasureOptions {
    /** Measure only the first this many seconds; source then describes the measured part. */
    maxSeconds?: number;
    /** Told what is being done (decoding, the cuts, shot k of n), for a progress line. */
    onStage?: OnStage;
}
export declare const thumbWidth: (w: number, h: number, area: number) => number;
export declare const measureVideo: (rt: Runtime, file: string, opts?: MeasureOptions) => Promise<Measure>;
/**
 * The motion amount of a whole clip (amount.ts), from its every-frame thumbnails alone: what a clip that was just made
 * is held against, the amount of the reference shot it is for. No cuts are looked for: a clip is one shot.
 */
export declare const clipAmount: (rt: Runtime, file: string) => Promise<number | undefined>;
export { detectBoundaries };
