/**
 * The curve of one moving thing: inside a region and a span of frames, the thing that differs from the ground is
 * followed frame by frame (its box: centre, width, height; and how much of the region it inks), and its main move is
 * described in numbers a scene can be written from: where it starts and ends, how long it takes, how far it goes, its
 * peak speed, how far it overshoots, how often it turns back before it rests and when it rests, how much it is
 * squashed and stretched on the way, and the closest named easing (easing.ts) with the error of the fit.
 *
 * Ported from the `measure curve` command of HyperFrames (https://github.com/heygen-com/hyperframes,
 * packages/cli/src/measure/curve.ts, Copyright HeyGen, licensed under the Apache License 2.0): the tracking of a box
 * against a flat ground taken from the region's border, the split of a property into moves separated by holds, the
 * pulse (a stretch that returns to where it began) and the fit of normalised progress are theirs. Changed here: it
 * runs on this engine's decoded frames and Runtime instead of OpenCV-free ffmpeg calls of their CLI; a ground that is
 * not flat is taken per pixel as the median over the span; the move along the path (not one axis at a time) is
 * fitted; turns, settle time, peak speed and squash / stretch are added; the eases carry the Skill's names.
 */
import type { MeasuredMove } from '../types';
export interface Frames {
    width: number;
    height: number;
    fps: number;
    frames: readonly Uint8Array[];
}
/** A region in pixels of the decoded frames. */
export interface Roi {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** One frame of the thing: its box's centre and size in pixels of the decoded frame (undefined when it is not there) and its ink. */
export interface Row {
    x?: number;
    y?: number;
    w: number;
    h: number;
    ink: number;
}
export type Prop = 'path' | 'x' | 'y' | 'w' | 'h' | 'ink';
/** A pixel differs from the ground by this much (the largest of its three channel differences) or it is ground. */
export declare const INK_THRESHOLD = 24;
/** The thing's box and ink on every frame. */
export declare const trackRows: (f: Frames, roi: Roi, threshold?: number) => Row[];
interface Stretch {
    a: number;
    b: number;
    pulse: boolean;
    peak: number;
}
/**
 * The stretches of change of one series, separated by holds of 0.15 s or more (a shorter still is the turn at an
 * overshoot's peak). A stretch that ends where it began is a pulse. quant: a step this small is no change.
 */
export declare const stretchesOf: (v: readonly number[], fps: number, minChange: number, quant: number) => Stretch[];
/** One move in numbers (types.ts, MeasuredMove). */
export type MoveCurve = MeasuredMove;
/** A stretch that returns to where it began: its peak and length, no ease. */
export interface Pulse {
    prop: Prop;
    pulse: true;
    start: number;
    duration: number;
    frames: number;
    peak: number;
}
/** rows: the frames the thing was seen on; box: the median share of the region its box covers. */
export interface Curves {
    fps: number;
    roi: [number, number, number, number];
    rows: number;
    box: number;
    moves: MoveCurve[];
    pulses: Pulse[];
}
/**
 * Every move of the thing in the region, the largest first. The position is fitted along the straight line from
 * where the thing starts to where it rests (so a diagonal move is one move, and a bounce shows as turns on it); width,
 * height and ink are fitted when the position does not move.
 */
export declare const curvesOf: (f: Frames, roi: Roi, o?: {
    startFrame?: number;
    threshold?: number;
}) => Curves;
/** One sentence a person can read, for a move. */
export declare const moveSentence: (m: MoveCurve) => string;
/** What to paste: the Skill's motion helper and GSAP. */
export declare const movePaste: (m: MoveCurve) => {
    helper: string;
    gsap: string;
};
export {};
