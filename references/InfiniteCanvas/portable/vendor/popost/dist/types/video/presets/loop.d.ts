/**
 * Loops of track items: a pure function from j (the frames since the entrance ended, held during the exit; header of
 * types.ts) to a change of the element's state, composed with its entrance and exit by the timeline.
 */
import type { LoopPreset, ResolvedLoop } from '../types';
export interface LoopState {
    /** Multiplies the element's opacity and scale. */
    opacity: number;
    scale: number;
    /** Added to its offset (fractions of the canvas' smaller side) and its rotation (degrees). */
    translate: [number, number];
    rotate: number;
}
export declare const IDENTITY_LOOP: LoopState;
/** Default amount of each loop (units in types.ts LoopSpec). */
export declare const LOOP_DEFAULTS: Readonly<Record<LoopPreset, number>>;
/** Allowed amounts: a pulse that shrinks to nothing, a float off the canvas or a blink brighter than full are refused. */
export declare const LOOP_AMOUNT_RANGE: Readonly<Record<LoopPreset, [number, number]>>;
/** Every loop is the identity at j = 0, so it starts where the entrance ends without a jump. */
export declare const loopState: (loop: ResolvedLoop, j: number) => LoopState;
