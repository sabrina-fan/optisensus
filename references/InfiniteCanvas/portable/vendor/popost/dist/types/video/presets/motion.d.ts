/**
 * Entrance and exit presets of track items: a pure function from progress to the visual state of an element.
 * Shared by the page runtime (which turns the state into CSS) and by tests that compute the expected picture.
 */
import type { Direction, Ease, MotionPreset, ResolvedMotion } from '../types';
export interface ElementState {
    opacity: number;
    /** Offset from the item's box, as fractions of the canvas' smaller side. */
    translate: [number, number];
    /** Around the centre of the item's box. */
    scale: number;
    /** Degrees, clockwise, around the centre of the item's box (the item's own rotation and its loop). */
    rotate: number;
    /** Gaussian blur radius as a fraction of the canvas' smaller side. */
    blur: number;
    /** Fractions of the element's own box that are hidden: top, right, bottom, left. */
    clip: [number, number, number, number];
    /** Fraction of the text's characters shown, 0..1. */
    chars: number;
}
export declare const IDENTITY_ELEMENT: ElementState;
export interface MotionDefault {
    /** Length at 30 fps; motionFrames() scales it to the project's frame rate. */
    frames: number;
    /** Exit easing is applied to the exit's own progress: 'in' leaves slowly at first and then accelerates away. */
    ease: {
        enter: Ease;
        exit: Ease;
    };
    overshoot: number;
    direction: Direction;
    distance: number;
}
/** Every default of every preset. Frames are at 30 fps. */
export declare const MOTION_DEFAULTS: Readonly<Record<MotionPreset, MotionDefault>>;
/** Default length of a preset at a frame rate: the 30 fps value scaled, at least 1 frame (0 for 'none'). */
export declare const motionFrames: (preset: MotionPreset, fps: number) => number;
/** Unit vector of a direction in screen coordinates (y grows downwards). */
export declare const DIRECTION_VECTOR: Readonly<Record<Direction, [number, number]>>;
/** Index into a [top, right, bottom, left] clip of the side a direction points to. */
export declare const CLIP_SIDE: Readonly<Record<Direction, number>>;
/**
 * State of an element during its entrance or exit. t is the progress 0..1 of that phase. An exit is the entrance
 * reversed: it ends where an entrance starts, and its direction is the way the element travels while leaving.
 * 'type' is always linear in t, whatever the easing says.
 */
export declare const motionState: (spec: ResolvedMotion, phase: "enter" | "exit", t: number) => ElementState;
