/**
 * What is on screen at frame n, as pure data: which segment layers are shown and in which state, the camera of each,
 * the overlay, and the state of every item. The page runtime only turns this into CSS, so frame n depends on n alone.
 * DOM-free: shared by the browser page and the tests.
 */
import type { Boundary, Resolved, ResolvedItem, ResolvedTransition } from '../types';
import { type LayerState } from '../presets/transition';
import { type ElementState } from '../presets/motion';
import { type CameraState } from '../presets/camera';
export type { CameraState } from '../presets/camera';
export interface LayerView {
    index: number;
    state: LayerState;
    camera: CameraState;
}
export interface FrameView {
    layers: LayerView[];
    overlay?: {
        color: string;
        opacity: number;
    };
}
export declare const clampFrame: (r: Resolved, n: number) => number;
/** True on the F mixed frames a .. a+F-1. */
export declare const inTransition: (tr: ResolvedTransition, n: number) => boolean;
/**
 * Both sides: p = (n - a + 1) / (F + 1), never exactly 0 or 1 on a frame of the span. One side: q of the header,
 * (n - a) / F after the boundary (0 on frame S_k) and (n - a + 1) / F before it (1 on frame S_k - 1).
 */
export declare const transitionProgress: (tr: ResolvedTransition, n: number) => number;
/** First and last frame on which segment k is visible, its transitions included (a one-sided one shows only one side). */
export declare const visibleRange: (r: Resolved, k: number) => [number, number];
/**
 * Camera of a picture or video base, a linear function of the frame over the whole visible range (transitions included).
 * zoom >= 0: scale 1 at the first visible frame, growing by zoom per second. zoom < 0: shrinking to 1 at the last.
 * pan: the travel is centred on the middle of the range, and the scale is raised by the largest offset on either
 * axis (times two), so no edge of a covering picture shows. The raise is added, so the zoom rate stays as written.
 */
export declare const cameraAt: (r: Resolved, k: number, n: number) => CameraState;
/** The largest scale a base's camera reaches over its visible range (how large to extract its footage). */
export declare const cameraPeak: (r: Resolved, k: number) => number;
/** The segment layers shown at frame n (clamped to the video): one, or two during a transition. */
export declare const segmentsAt: (r: Resolved, frame: number) => FrameView;
/** j of the header: frames since the entrance ended, 0 before, held from the exit's first frame on. */
export declare const loopFrame: (item: ResolvedItem, n: number) => number;
/**
 * State of an item at frame n, or undefined when it is not on screen (outside start .. end-1). The entrance's
 * progress on its i-th frame (0-based) is (i + 1) / enter.frames, so it is complete on its last frame; the exit's on
 * its j-th frame is j / exit.frames, so the exit mirrors the entrance and the item is gone from frame end on. The
 * item's own opacity and rotation and its loop are composed with that state: opacities and scales multiply, offsets
 * and rotations add.
 */
export declare const itemStateAt: (item: ResolvedItem, n: number) => ElementState | undefined;
/** The boundaries a measurement of this video should find (types.ts Boundary), one per segment after the first. */
export declare const expectedBoundaries: (r: Resolved) => Boundary[];
