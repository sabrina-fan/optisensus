/**
 * Motion events of a shot: elements that appear, disappear or change while the background holds. Frames sampled at
 * up to 15 per second are divided into 4 x 4 pixel cells; each cell's bursts of change are stamped with when they
 * start and stop, grouped by start time and then by place. Each group is then followed on every native frame of the
 * small thumbnails (profile.ts) for its exact start and end, how it enters, its direction, ease and colour.
 * Whole-frame changes (a camera move, a transition, a flash) are steps where more than half of the cells change,
 * and are skipped; cells that change through most of the shot are a moving layer, not events.
 */
import type { MotionEvent } from '../types';
export interface MotionInput {
    /** Samples of the shot's clean interior at up to 15 fps: rgb, w x h, and the native frame of each. */
    w: number;
    h: number;
    rgb: readonly Uint8Array[];
    frames: readonly number[];
    /** Every native frame of the video as small rgb thumbnails (for timing and the profile of each event). */
    tw: number;
    th: number;
    thumbs: readonly Uint8Array[];
    fps: number;
    /** The camera moves: compare each sample with the next one carried back by the global motion between them. */
    moving?: boolean;
}
export declare const MAX_EVENTS = 24;
/** Motion events of one shot, the largest MAX_EVENTS kept, in order of start. */
export declare const measureEvents: (m: MotionInput) => MotionEvent[];
