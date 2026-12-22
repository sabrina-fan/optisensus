/**
 * Transitions between two segment layers: a pure function from progress to the state of the old and the new layer.
 * Shared by the page runtime and the tests. No randomness: glitch and shake derive their pattern from the frame index.
 * A one-sided transition (side 'after' or 'before') shows one layer under an effect of amount 0..1 (header of
 * types.ts); "strength" scales the amount of every kind that has one.
 */
import type { Ease, ResolvedTransition, TransitionKind, WipeDirection } from '../types';
/** [top, right, bottom, left] hidden fractions of the layer, or a centred circle (radius: fraction of the half diagonal). */
export type LayerClip = [number, number, number, number] | {
    radius: number;
};
export interface LayerState {
    opacity: number;
    /** Offset as fractions of the canvas width and height. */
    translate: [number, number];
    /** Around the centre of the canvas. */
    scale: number;
    /** Degrees, clockwise. */
    rotate: number;
    /** Gaussian blur radius as a fraction of the canvas' smaller side. */
    blur: number;
    /** Directional blur (standard deviation along x and y) as fractions of the smaller side; [0, 0] = none. */
    smear: [number, number];
    clip: LayerClip;
    /** Of the two layers, the one with the larger z is drawn on top. */
    z: number;
}
export interface TransitionState {
    old: LayerState;
    next: LayerState;
    /** A flat colour drawn over both layers (below the items). */
    overlay?: {
        color: string;
        opacity: number;
    };
}
export type TransitionName = Exclude<TransitionKind, 'cut'>;
export interface TransitionDefault {
    /** Length at 30 fps; transitionFrames() scales it to the project's frame rate. */
    frames: number;
    direction: WipeDirection;
    mode: 'push' | 'cover' | 'reveal';
    via: 'black' | 'white';
    ease: Ease;
}
/** Every default of every transition. Frames are at 30 fps. */
export declare const TRANSITION_DEFAULTS: Readonly<Record<TransitionName, TransitionDefault>>;
/** Kinds whose direction is a Direction (the way the pictures travel); wipe also takes center-out and edges-in. */
export declare const DIRECTED_TRANSITIONS: readonly TransitionName[];
/** Kinds that can be one-sided, and whose amount "strength" scales. The others mix two pictures and have no amount. */
export declare const ONE_SIDED_TRANSITIONS: readonly TransitionName[];
export declare const transitionFrames: (kind: TransitionName, fps: number) => number;
export declare const IDENTITY_LAYER: LayerState;
interface Canvas2 {
    width: number;
    height: number;
}
/** Smallest scale at which a copy of the canvas rotated by deg degrees still covers the canvas. */
export declare const coverScale: (deg: number, canvas: Canvas2) => number;
/**
 * State of both layers on a frame of the span. Both sides: p = (n - a + 1) / (F + 1), exclusive at both ends; the
 * transition's easing is applied to p first, and glitch and shake also use the frame index recovered from p. One side:
 * p is q of the header (frame.ts transitionProgress), and the layer that is not shown is hidden.
 */
export declare const transitionState: (tr: ResolvedTransition, p: number, canvas: Canvas2) => TransitionState;
export {};
