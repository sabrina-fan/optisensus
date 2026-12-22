/**
 * The tables the scorer is tuned by: dimension weights (equal by default) and how much a confusion of two transition
 * kinds counts. Changing either is a change to the scorer: review it like one (design section 13.6).
 */
import type { Dimension, TransitionKind } from '../types';
export declare const DEFAULT_WEIGHTS: Readonly<Record<Dimension, number>>;
/** 1 for the same kind, 0.5 for a confusion listed above, 0 otherwise. */
export declare const kindCredit: (a: TransitionKind, b: TransitionKind) => number;
/** Ease classes that are close: one step apart counts half. */
export declare const easeCredit: (a: string | undefined, b: string | undefined) => number;
/** Scales of the per-item scores: a difference of this size scores about 1/e. */
export declare const SCALES: {
    /** Camera: zoom and pan per second (CameraSpec units). */
    readonly camera: 0.03;
    /** Colour: CIE76 ΔE. */
    readonly colour: 20;
    /** Motion: start time difference, seconds. */
    readonly motionTime: 0.2;
};
