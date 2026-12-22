/**
 * Keyframed camera moves inside one shot: the camera holds, zooms between two scales around a focus point over some
 * frames (eased), then holds (CameraMove in types.ts). The global similarity between consecutive samples (align.ts) is
 * chained into the scale of every sample relative to the first; a hold, an eased ramp and a hold are fitted to the log
 * of that scale, frame by frame, with the easings the format knows. A move is reported only when that fits clearly
 * better than one rate over the shot (CameraRate): a linear ramp over the whole shot is a rate.
 */
import type { CameraMeasure, Ease } from '../types';
export interface MoveInput {
    width: number;
    height: number;
    gray: readonly Uint8Array[];
    /** Native frame of each sample, in order. */
    frames: readonly number[];
    /** Frames per second of the native frames: a move lasts at least MIN_SECONDS. */
    fps: number;
}
export type MeasuredMove = NonNullable<CameraMeasure['moves']>[number] & {
    ease: Ease;
};
/** The keyframed move of a shot, or undefined when the camera holds or runs at one rate. */
export declare const measureMove: (c: MoveInput) => MeasuredMove | undefined;
