/**
 * The motion amount: how much the picture changes between frames about 1/15 s apart, as the mean absolute difference
 * of the gray thumbnails in levels of 255, scaled to exactly 1/15 s. 0 is a still picture. It rises with everything
 * that moves the picture: the camera, the subject, footage played faster. It is a measurement of the picture, never a
 * verdict on how the footage was made, and it is only compared between videos measured the same way (two measurements
 * of this program: the thumbnails have the same area whatever the source's size).
 *
 * The curve holds one value every 'step' frames. A value whose two frames lie on either side of a change of shot, or
 * inside a transition, measures the change and not the motion: amountIn leaves it out.
 */
import type { Measure } from '../types';
/** The rate the amount is stated at; the frames compared are the nearest whole number of source frames apart. */
export declare const AMOUNT_FPS = 15;
export type MotionCurve = NonNullable<Measure['motion']>;
export declare const amountStep: (fps: number) => number;
export declare const measureAmount: (gray: readonly Uint8Array[], fps: number) => MotionCurve;
/**
 * The mean amount on frames from .. to (to excluded) of a measurement, over the values that lie wholly inside and do
 * not touch a change of shot; undefined when the measurement has no curve or the span holds no such value.
 */
export declare const amountIn: (m: Pick<Measure, "motion" | "boundaries">, from: number, to: number) => number | undefined;
/** The amount of shot i (from 0): its frames clear of the changes into and out of it. */
export declare const shotAmount: (m: Pick<Measure, "motion" | "boundaries" | "shots">, i: number) => number | undefined;
/** The amount of the whole video, the changes of shot left out. */
export declare const videoAmount: (m: Pick<Measure, "motion" | "boundaries" | "source">) => number | undefined;
/**
 * A pair of frames whose amount is at or above this moves; below it the picture reads as still (an encoder alone
 * moves a still picture by a few tenths of a level).
 */
export declare const MOVING_FLOOR = 0.4;
/** A shot moves throughout when this share of its frame pairs moves. */
export declare const THROUGHOUT_SHARE = 0.6;
/** Under this share a shot is still. */
export declare const STILL_SHARE = 0.1;
export type ActivityKind = 'moves throughout' | 'enters then holds' | 'moves in parts' | 'still';
/**
 * When a stretch of a video moves: the share of its frame pairs above MOVING_FLOOR, and how that is spread.
 * - moves throughout: THROUGHOUT_SHARE of the pairs or more move;
 * - enters then holds: three quarters or more of the moving pairs lie in the first 40% of the stretch (things come in,
 *   then the picture stands);
 * - still: under STILL_SHARE; moves in parts: all else.
 * stillFrom: seconds from the start of the stretch after which no pair moves (absent when the last pair moves).
 */
export interface Activity {
    kind: ActivityKind;
    moving: number;
    pairs: number;
    stillFrom?: number;
}
export declare const activityIn: (m: Pick<Measure, "motion" | "boundaries" | "source">, from: number, to: number) => Activity | undefined;
/** The activity of shot i (from 0), clear of the changes into and out of it. */
export declare const shotActivity: (m: Pick<Measure, "motion" | "boundaries" | "shots" | "source">, i: number) => Activity | undefined;
