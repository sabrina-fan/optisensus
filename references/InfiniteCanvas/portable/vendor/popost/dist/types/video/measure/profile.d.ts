/**
 * How one element changes inside one region, from rgb crops of the frames in time order (the first crop before the
 * change, the last after it). Shared by the motion events and by measureCurve. The element is what differs between
 * the first and the last crop; its mask, extent, centre and blend weight are followed frame by frame.
 */
import type { Direction, Ease, MotionEvent } from '../types';
export interface Crop {
    w: number;
    h: number;
    frames: readonly Uint8Array[];
}
export interface Profile {
    kind: MotionEvent['kind'];
    /** Index of the first crop that differs from the first one, and one past the first crop equal to the last one. */
    start: number;
    end: number;
    how: NonNullable<MotionEvent['how']>;
    direction?: Direction;
    ease: Ease | 'instant';
    overshoot?: number;
    colour?: string;
    /** Element at rest, as fractions of the crop: [x, y, w, h]. */
    box: [number, number, number, number];
    /** Progress 0..1 of each crop from start - 1 to end - 1. */
    progress: number[];
    /** Mean change of the element's pixels between rest states, levels. */
    contrast: number;
}
declare const meanDiff: (a: Uint8Array, b: Uint8Array) => number;
interface Shape {
    mass: number;
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    cx: number;
    cy: number;
    alpha: number;
}
/** Mask of pixels changed by more than half the contrast against ref; its extent, centre and blend weight onto target. */
declare const shapeOf: (f: Uint8Array, ref: Uint8Array, target: Uint8Array, w: number, h: number, thr: number) => Shape;
/** Ease class from a progress curve sampled on every frame of the change (first 0, last 1). */
export declare const easeOf: (q: number[]) => Ease | "instant";
/**
 * Appear, disappear or change: the element is where the rest states differ. Where it is present its outline stands
 * out against what is around it; where it is absent the same outline runs through the ground and shows no more than
 * any other line through it. An appear has the outline only after, a disappear only before, a change both times.
 */
declare const kindOf: (first: Uint8Array, last: Uint8Array, w: number, h: number, thr: number) => MotionEvent["kind"];
declare const colourIn: (img: Uint8Array, other: Uint8Array, thr: number) => string | undefined;
export { meanDiff, shapeOf, kindOf, colourIn };
/** Profiles the change between the first and the last crop. */
export declare const profileCrop: (c: Crop) => Profile | undefined;
