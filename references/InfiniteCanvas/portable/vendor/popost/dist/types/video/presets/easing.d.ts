/**
 * Easing curves shared by the page runtime, the timeline and the tests. Pure and DOM-free.
 */
import type { Ease } from '../types';
/** Clamps to 0..1; NaN becomes 0. */
export declare const clamp01: (v: number) => number;
export declare const lerp: (a: number, b: number, t: number) => number;
/** Cubic easing of a progress t (clamped to 0..1). 'in' starts slowly, 'out' ends slowly. */
export declare const ease: (kind: Ease, t: number) => number;
/** A deterministic pseudo-random value in 0..1 for an integer (used by glitch and shake; no randomness at run time). */
export declare const hash01: (i: number) => number;
